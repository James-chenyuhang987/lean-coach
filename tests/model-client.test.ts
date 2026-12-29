import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { normalizeModelEndpoint, requestEverydayStory, requestModelGuidance, requestModelSuggestion } from '../src/model/client';
import { matchesProblem } from '../src/model/relevance';
import type { EverydayStory } from '../src/core/types';

const servers: ReturnType<typeof createServer>[] = [];
async function endpoint(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  })));
});

describe('model suggestion HTTP client', () => {
  const story: EverydayStory = {
    setup: '如果下过雨，地面就湿。', question: '地面湿了，一定下过雨吗？', right: '不一定', wrong: '一定',
    nudge: '有人洒水呢？', explanation: '洒水也能让地面变湿。', words: ['如果','下过雨','那么','地面就湿'],
  };
  const spellingLayers = ['选中 Nat.add_zer。', '对照定义的末尾。', '用补全核对这个名字。'].map(nextStep => ({
    title: '核对名字', question: 'Lean 找不到哪个名字？', nextStep, text: '找不到这个名字。',
    why: '名称要写完整。', verification: '看名称报错是否消失。',
  }));
  const missingBracket = { code: '#check (Nat.add 1 2', diagnostic: "unexpected end of input; expected ')', ',' or ':'" };
  it('separates the original theorem from the remaining goal even when both occur in the input', () => {
    const context = {code:'example (P : Prop) : P → P := by\n  intro hp', diagnostic:'unsolved goals', goal:'hp : P\n⊢ P'};
    expect(matchesProblem(context, ['当前目标是「P → P」。先引入前提。'])).toBe(false);
    expect(matchesProblem(context, ['原题是「P → P」，当前目标是「P」。看已知里有没有它。'])).toBe(true);
  });
  it('rejects well-formed spelling lessons on syntax errors and remaining goals', async () => {
    const base = await endpoint((_req, res) => res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({layers:spellingLayers})}}]})));
    const config = {endpoint:base, model:'local'};
    for (const context of [missingBracket, { code: 'intro hp', diagnostic: 'unsolved goals', goal: 'hp : P\n⊢ P' }]) {
      await expect(requestModelGuidance(config, context)).rejects.toThrow('没有对上当前报错');
    }
    const spelling = {code: 'exact Nat.add_zer n', diagnostic: 'Unknown constant `Nat.add_zer`'};
    expect((await requestModelGuidance(config, spelling)).layers).toEqual(spellingLayers);
  });
  it('discards even complete model exercises mentioning the current error', async () => {
    const layers = ['圈出左括号。', '看看它在哪结束。', '在表达式末尾试着补一个 )。'].map(nextStep => ({
      title: '括号配对', question: '左括号有另一半吗？', nextStep, text: 'Lean 还在等右括号。',
      why: '括号需要配对。', verification: '检查语法报错是否消失。',
    }));
    const base = await endpoint((_req, res) => res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({
      layers, exercise:{story, transfer:{...story,setup:'还缺一个右括号 )。'}},
    })}}]})));
    const result = await requestModelGuidance({endpoint:base,model:'m'}, missingBracket);
    expect(result.layers).toEqual(layers);
    expect(result).not.toHaveProperty('exercise');
  });
  it('also filters clearly unrelated on-demand suggestions', async () => {
    const base = await endpoint((_req, res) => res.end(JSON.stringify({choices:[{message:{content:'请修改 Nat.add_zer 的拼写。'}}]})));
    await expect(requestModelSuggestion({endpoint:base,model:'m'}, missingBracket)).rejects.toThrow('没有对上当前报错');
  });
  it('reads three distinct layers from Chat Completions and drops an invalid optional practice', async () => {
    const layers = ['圈出零。','比较规则。','改一处。'].map(nextStep => ({
      title: '看改写', question: '零在哪一侧？', nextStep, text: '匹配没成功。', why: '零的位置会影响匹配。', verification: '看目标有没有变化。',
    }));
    const base = await endpoint((_req, res) => res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({
      layers, exercise:{story:{...story, words:['缺少','两块']}, transfer:story},
    })}}]})));
    const response = await requestModelGuidance({endpoint:base, model:'local'}, {code:'rw [h]', diagnostic:'rewrite failed'});
    expect(response.layers).toEqual(layers);
    expect(response).not.toHaveProperty('exercise');
  });

  it('does not accept a model reply missing any of the three layers', async () => {
    const base = await endpoint((_req, res) => res.end(JSON.stringify({choices:[{message:{content:'{"layers":[]}'}}]})));
    await expect(requestModelGuidance({endpoint:base, model:'local'}, {code:'exact hp'})).rejects.toThrow('完整的三层提示');
  });
  it('requests only the public everyday story, never the goal, source or student responses', async () => {
    let sent = '';
    const rewritten = {premise:'按了门铃',conclusion:'门铃响了',right:'伪造的答案',wrong:'伪造的选项'};
    const base = await endpoint((req, res) => {
      req.setEncoding('utf8').on('data', value => { sent += value; }).on('end', () => {
        res.end(JSON.stringify({choices:[{message:{content:'```json\n'+JSON.stringify(rewritten)+'\n```'}}]}));
      });
    });
    const extra = { ...story, goal:'private-goal',code:'private-code', picks:[1,2,3] };
    const actual = await requestEverydayStory({endpoint:base,model:'local'},extra);
    expect(actual.words).toEqual(['如果','按了门铃','那么','门铃响了']);
    expect(actual.right).toBe('能确定');
    expect(JSON.parse(JSON.parse(sent).messages[1].content)).toEqual({premise:'下过雨',conclusion:'地面就湿'});
    const reverse = await requestEverydayStory({endpoint:base,model:'local'},extra,undefined,true);
    expect(reverse.right).toBe('还不能确定');
    expect(reverse.words).toEqual(actual.words);
    expect(sent).not.toContain('private-');
  });

  it.each([
    {premise:'相同',conclusion:'相同'}, {premise:'如果下雨'}, {premise:'地面就湿',conclusion:'下过雨'},
    {premise:'<script>bad()</script>'}, {premise:'试试 exact h'}, {premise:42}, {conclusion:null}, {premise:'长'.repeat(81)}
  ])('rejects malformed or unsafe example content %j', async patch=>{
    const base=await endpoint((_req,res)=>res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({premise:'按了门铃',conclusion:'门铃响了',...patch})}}]})));
    await expect(requestEverydayStory({endpoint:base,model:'local'},story)).rejects.toThrow('例子');
  });

  it('uses a base URL or complete URL and validates remote transport before sending credentials', () => {
    expect(normalizeModelEndpoint('https://models.example')).toBe('https://models.example/v1/chat/completions');
    expect(normalizeModelEndpoint('https://models.example/gateway/prod/v1/')).toBe('https://models.example/gateway/prod/v1/chat/completions');
    const complete = 'https://models.example/custom/chat/completions?api-version=2025-01-01';
    expect(normalizeModelEndpoint(complete)).toBe(complete);
    expect(normalizeModelEndpoint('http://[::1]:11434/v1')).toBe('http://[::1]:11434/v1/chat/completions');
    for (const invalid of ['http://127.0.0.1.other.example', 'file:///tmp/model', 'https://key@models.example', 'https://models.example/?api-key=test']) {
      expect(() => normalizeModelEndpoint(invalid)).toThrow();
    }
  });

  it('sends bounded context only, authenticates using the header and returns textual suggestions', async () => {
    const requests: Array<{ path?: string; auth?: string; method?: string; body: string }> = [];
    const base = await endpoint((req, res) => {
      let body = '';
      req.setEncoding('utf8').on('data', value => { body += value; }).on('end', () => {
        requests.push({ path: req.url, auth: req.headers.authorization, method: req.method, body });
        res.end(JSON.stringify({ choices: [{ message: { content: '  检查等式方向。  ' } }] }));
      });
    });
    const config = { endpoint: base + '/proxy/v1/', model: 'demo-model', apiKey: 'sk-test-only-key' };
    const context = { code: 'example'.repeat(1500), diagnostic: 'rewrite failed', goal: 'a + 0 = a', currentQuestion: '哪一边匹配？', currentHint: '比较形状。', currentAction: '对照目标。', currentWhy: 'rw 要求匹配。', unused: 'private-data' };
    await expect(requestModelSuggestion(config, context)).resolves.toBe('检查等式方向。');
    const [sent] = requests;
    expect(sent).toMatchObject({ path: '/proxy/v1/chat/completions', auth: 'Bearer sk-test-only-key', method: 'POST' });
    expect(sent.body).not.toContain(config.apiKey);
    expect(sent.body).not.toContain(context.unused);
    const payload = JSON.parse(sent.body);
    expect(payload).toMatchObject({ model: config.model, stream: false });
    const submitted = JSON.parse(payload.messages[1].content);
    expect(submitted.code.length).toBeLessThan(8100);
    expect(submitted).toMatchObject({ diagnostic: context.diagnostic, goal: context.goal, currentQuestion: context.currentQuestion, currentHint: context.currentHint, currentAction: context.currentAction, currentWhy: context.currentWhy });
  });

  it('supports keyless local endpoints', async () => {
    let auth: string | undefined;
    const base = await endpoint((req, res) => {
      auth = req.headers.authorization;
      res.end(JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: '本地回答' }] } }] }));
    });
    await expect(requestModelSuggestion({ endpoint: base, model: 'local' }, { code: 'example' })).resolves.toBe('本地回答');
    expect(auth).toBeUndefined();
  });

  it('keeps provider errors out of the UI and rejects redirects', async () => {
    let forwarded = false;
    const destination = await endpoint((_req, res) => { forwarded = true; res.end(); });
    const base = await endpoint((req, res) => {
      if (req.url?.startsWith('/auth')) res.writeHead(401).end(req.headers.authorization);
      else res.writeHead(307, { location: destination }).end();
    });
    const config = { endpoint: base + '/auth', model: 'm', apiKey: 'sk-secret-from-header' };
    await expect(requestModelSuggestion(config, { code: 'x' })).rejects.toThrow(/^模型服务返回 HTTP 401。请在设置中检查 API Key。$/);
    await expect(requestModelSuggestion({ ...config, endpoint: base + '/redirect' }, { code: 'x' })).rejects.toThrow(/重定向/);
    expect(forwarded).toBe(false);
  });

  it('cancels an in-flight request and limits total response wait', async () => {
    let receive!: () => void;
    const received = new Promise<void>(resolve => { receive = resolve; });
    const base = await endpoint((_req, res) => { res.writeHead(200); res.flushHeaders(); receive(); });
    const config = { endpoint: base, model: 'm' };
    const controller = new AbortController();
    const waiting = requestModelSuggestion(config, { code: 'x' }, controller.signal);
    await received;
    controller.abort();
    await expect(waiting).rejects.toThrow('已取消模型请求');
    await expect(requestModelSuggestion(config, { code: 'x' }, undefined, 150)).rejects.toThrow('超时');
  });

  it('rejects oversized responses and malformed success envelopes', async () => {
    const base = await endpoint((req, res) => {
      res.end(req.url?.startsWith('/large') ? 'z'.repeat(320_000) : '{}');
    });
    const config = { endpoint: base, model: 'm' };
    await expect(requestModelSuggestion(config, { code: 'x' })).rejects.toThrow('未返回文字建议');
    await expect(requestModelSuggestion({ ...config, endpoint: base + '/large' }, { code: 'x' })).rejects.toThrow('过长');
  });
});

it('sends a short Debug prompt with only the selected historical summary', async () => {
  let body='';
  const url=await endpoint((req,res)=>{
    req.on('data',part=>{ body+=part; });
    req.on('end',()=>res.end(JSON.stringify({choices:[{message:{content:'Nat.zero_add 寻找左边的零，但 a + 0 中零在右边。'}}]})));
  });
  await requestModelSuggestion({endpoint:url,model:'test'}, {code:'rw [Nat.zero_add]',diagnostic:'rewrite failed',goal:'a + 0 = a',currentHint:'旧版教学问题'},undefined,3000,
    {plain:true,visual:true,recall:'近 30 天还遇到过 2 次'});
  expect(body).not.toContain('旧版教学问题');
  expect(body).toContain('近 30 天还遇到过 2 次');
  expect(JSON.parse(body).messages[0].content).toContain('最多两句');
});

it('adapts the brief explanation to confirmed or recurring problems only when recall is enabled',async()=>{
  const prompts:string[]=[];
  const url=await endpoint((req,res)=>{
    let body='';
    req.on('data',part=>{body+=part;});
    req.on('end',()=>{
      prompts.push(JSON.parse(body).messages[0].content);
      res.end(JSON.stringify({choices:[{message:{content:'Nat.zero_add 寻找左边的零，但 a + 0 中零在右边。'}}]}));
    });
  });
  for(const coaching of ['revisit','stuck',undefined] as const) {
    await requestModelSuggestion({endpoint:url,model:'test'}, {code:'rw [Nat.zero_add]',diagnostic:'rewrite failed',goal:'a + 0 = a'},undefined,10000,
      {plain:true,visual:true,recall:coaching?'近 30 天还遇到过 2 次':undefined,coaching});
  }
  expect(prompts[0]).toContain('可复用的判断标准');
  expect(prompts[1]).toContain('最小差异');
  expect(prompts[2]).toContain('只谈本次错误');
});

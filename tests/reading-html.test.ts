import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../src/i18n';
import { readingHtml } from '../src/ui/readingHtml';

afterEach(() => setLanguage('zh-CN'));

// Run the actual webview script with the subset of the DOM it uses. Derive the
// available IDs from the HTML so a markup/script mismatch fails at startup.
class Element {
  textContent = '';
  title = '';
  hidden = false;
  checked = false;
  children: Element[] = [];
  attributes = new Map<string, string>();
  events = new Map<string, (event: unknown) => void>();
  addEventListener(name: string, fn: (event: unknown) => void) { this.events.set(name, fn); }
  emit(name: string, event = {}) { this.events.get(name)!({ target: this, ...event }); }
  append(...items: Element[]) { this.children.push(...items); }
  replaceChildren(...items: Element[]) { this.children = items; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  toggleAttribute(key: string, on: boolean) { if (on) this.attributes.set(key, ''); else this.attributes.delete(key); }
  getBoundingClientRect() { return { left: 0, width: 300 }; }
  setPointerCapture() {}
  focus() {}
}

function panel(initialView?: string) {
  const html = readingHtml('test');
  const nodes = new Map(Array.from(html.matchAll(/ id="([^"]+)"([^>]*)>/g), m => {
    const node=new Element();
    node.hidden=/\bhidden\b/.test(m[2]);
    node.checked=/\bchecked\b/.test(m[2]);
    return [m[1],node] as const;
  }));
  const el = (id: string) => nodes.get(id)!;
  const window = new Element();
  const postMessage = vi.fn();
  let state = { view: initialView };
  runInNewContext(html.match(/<script nonce="test">([\s\S]+?)<\/script>/)![1], {
    window, document: { getElementById: el, createElement: () => new Element() },
    acquireVsCodeApi: () => ({ postMessage, getState: () => state, setState: (next: typeof state) => { state = next; } })
  });
  const read = (data: object) => window.emit('message', {
    data: { type: 'read', location: 'Demo.lean · 5', parts: [], facts: [], matches: [], kernel: [], summary: '', ...data }
  });
  const search = (data:object) => window.emit('message',{data:{type:'loogle',id:2,query:'',rows:[],hypotheses:[],stdOnly:true,...data}});
  return { el, read, postMessage, search, kernel:(id:string,proof:object)=>window.emit("message",{data:{type:"kernel",id,proof}}), state: () => state };
}

it.each(['zh-CN','en'] as const)('keeps English titles in order with a nonce-only policy in %s', lang => {
  setLanguage(lang);
  const html = readingHtml('ab+c/d==');
  expect(html).toContain(`<html lang="${lang}">`);
  expect(html).toContain(lang === 'en' ? 'Local lookup' : '本地速查');
  expect(html).toMatch(/Loogle Search[\s\S]+Code Reasoning[\s\S]+Lean Kernel/);
  expect(html).toContain("default-src 'none'; style-src 'nonce-ab+c/d=='; script-src 'nonce-ab+c/d=='");
  expect(html).not.toMatch(/innerHTML|unsafe-inline|unsafe-eval/);
  expect(() => readingHtml('"><script>')).toThrow();
});

it('presents the meaning before the parts and example and only sends the index and reading ID back', () => {
  const { el, read, postMessage, state } = panel();
  expect(postMessage.mock.calls).toEqual([[{type:'ready',search:false}]]);
  expect(el('tab-proof').attributes.get('aria-selected')).toBe('true');
  const ids = [...readingHtml('test').matchAll(/ id="(summary|parts|example|facts)"/g)].map(m => m[1]);
  expect(ids).toEqual(['summary','parts','example','facts']);
  const code = '<;> exact h -- </script><img src=x>';
  read({ id:'one', summary:'拆开目标，用同一条依据完成两边。', activePart:1,
    parts:[{code:'constructor',text:'拆开合取。'},{code,text:'对每一边交出 h。'}],
    example:'A ∧ A', facts:['h : A'] });
  expect(el('summary').textContent).toContain('拆开目标');
  const [first, second] = el('parts').children;
  expect(first.attributes.has('aria-current')).toBe(false);
  expect(second.attributes.get('aria-current')).toBe('step');
  expect(second.children.map(c => c.textContent)).toEqual([code,'对每一边交出 h。']);
  expect(el('example').hidden).toBe(false);
  expect(el('exampleText').textContent).toBe('A ∧ A');
  expect(el('factList').children[0].textContent).toBe('h : A');
  second.emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'part',id:'one',index:1});
  read({id:'two',summary:'下一句'});
  expect(el('parts').children).toHaveLength(0);
  expect(el('example').hidden).toBe(true);
  expect(el('facts').hidden).toBe(true);
  expect(state()).toEqual({view:'proof'});
});

it('follows the proof bulb, retains the view between reads and separates local tabs from host commands', () => {
  const { el, read, postMessage, state } = panel('search');
  expect(el('search').hidden).toBe(false);
  read({view:'origin', kernel:['The whole proof'],facts:['n : Nat']});
  expect(el('kernel').children[0].textContent).toBe('The whole proof');
  expect(el('facts').hidden).toBe(false);
  read({});
  expect(el('origin').hidden).toBe(false);
  expect(el('noKernel').hidden).toBe(false);
  el('tab-search').emit('click');
  expect(state()).toEqual({view:'search'});
  expect(postMessage).toHaveBeenLastCalledWith({type:'search',open:true});
  for (const id of ['switchMode','language']) el(id).emit('click');
  expect(postMessage.mock.calls.slice(-2)).toEqual([[{type:'mode'}],[{type:'language'}]]);
});

it.each(['zh-CN','en'] as const)('opens the current proof with the panel bulb without inlay hints or a new host request in %s', lang => {
  setLanguage(lang);
  const html=readingHtml('test');
  expect(html).toMatch(/id="tab-origin"[^>]*>[\s\S]*?💡<\/span>Lean Kernel/);
  const {el,read,postMessage,state}=panel();
  const light=el('tab-origin');
  const tip=light.title;
  expect(tip).toContain(lang==='en'?'cursor':'光标');
  read({id:'1',kernel:['example · 74–82']});
  expect(light.title).toContain('74–82');
  light.emit('click',{detail:1});
  expect(state()).toEqual({view:'origin'});
  expect(el('origin').hidden).toBe(false);
  expect(el('kernel').children[0].textContent).toBe('example · 74–82');
  read({id:'2',kernel:['other · 85–105']});
  expect(light.title).toContain('85–105');
  read({id:'3'});
  expect(light.title).toBe(tip);
  expect(el('noKernel').hidden).toBe(false);
  expect(postMessage.mock.calls).toEqual([[{type:'ready',search:false}]]);
});

it('moves the ruler with arrow keys and dragging and restores its prior position on cancel', () => {
  const { el, state } = panel();
  el('tab-proof').emit('keydown',{key:'ArrowRight',preventDefault:vi.fn()});
  expect(state().view).toBe('origin');
  const ruler = el('views');
  for (const finish of ['pointercancel','pointerup']) {
    ruler.emit('pointerdown',{pointerId:7, button:0, isPrimary:true,clientX:250});
    ruler.emit('pointermove',{pointerId:7,clientX:45});
    expect(el('tab-search').attributes.has('data-peak')).toBe(true);
    expect(el('search').hidden).toBe(true);
    ruler.emit(finish,{pointerId:7});
    expect(state().view).toBe(finish === 'pointerup' ? 'search' : 'origin');
  }
  el('tab-origin').emit('click',{detail:1});
  expect(el('search').hidden).toBe(false);
});

it('sends bounded queries and only host-issued indices for Loogle trial or copy',()=>{
  const {el,search,postMessage}=panel('search');
  const row={name:'rule',source:'local',type:'P → Q',reason:'<p>',missing:[],trials:['exact rule hp','apply rule'],checks:[null,null]};
  search({target:'Q',rows:[row],pattern:'⊢ _ = _',hypotheses:[{name:'hp',type:'P'}],compare:2});
  expect(el('goal').textContent).toBe('⊢ Q');
  expect(el('compare').hidden).toBe(false);
  const [head,detail]=el('matches').children[0].children;
  expect(head.children[0].textContent).toBe('rule');
  expect(head.children[1].textContent).toBe('当前条件 · P → Q');
  expect(detail.hidden).toBe(true);
  head.emit('click');
  expect(detail.hidden).toBe(false);
  expect(head.attributes.get('aria-expanded')).toBe('true');
  const [reason,,trial]=detail.children;
  expect(reason.textContent).toBe('<p>');
  trial.children[1].emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleTrial',id:2,row:0,action:0});
  trial.children[2].emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleCopy',id:2,row:0,action:0});
  el('useGoal').emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleQuery',query:'⊢ _ = _',stdOnly:true});
  el('find').emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleFind',query:'⊢ _ = _',stdOnly:true});
  search({id:3,query:'⊢ _ = _',finding:true});
  expect(el('stop').hidden).toBe(false);
  el('stop').emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleCancel',id:3});
});

it('keeps quick lookup compact, and opens the checked result after a comparison reorders it',()=>{
  const {el,search,postMessage}=panel('search');
  const row={name:'known',source:'local',type:'b = c',reason:'ready',missing:[],trials:['exact known'],checks:[null]};
  const other={...row,name:'h',trials:['exact h']};
  const initial={contextId:1,target:'b = c',rows:[other,row],compare:2};
  search(initial);
  expect(el('listTitle').textContent).toBe('本地速查');
  expect(el('find').hidden).toBe(true);
  expect(el('queryTools').hidden).toBe(true);
  el('settings').emit('click');
  expect(el('queryTools').hidden).toBe(false);
  el('compare').emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleCompare',id:2});
  search({...initial,id:3,checking:true});
  const verified={...row,checks:[{status:'closed',lines:['ok']}]};
  search({...initial,id:4,checking:false,rows:[verified,other]});
  const [first,second]=el('matches').children;
  expect(first.children[1].hidden).toBe(false);
  expect(second.children[1].hidden).toBe(true);
  first.children[0].emit('click');
  search({...initial,id:5,rows:[verified,other]});
  expect(el('matches').children[0].children[1].hidden).toBe(true);
  el('matches').children[0].children[0].emit('click');
  search({...initial,id:6,rows:[row],contextId:2});
  expect(el('matches').children[0].children[1].hidden).toBe(true);
});

it('only requests navigation for available steps in the current reading',()=>{
  const {el,read,postMessage}=panel();
  read({id:'r1',location:'S05 · Lattices.lean · 第 8 行',navigation:{previous:false,next:true,proofs:true}});
  expect(el('where').textContent).toBe('S05 · Lattices.lean');
  expect(el('lineLabel').textContent).toBe('· 第 8 行');
  el('previous').emit('click');
  el('next').emit('click');
  read({id:'r2',navigation:{previous:true,next:false,proofs:true}});
  el('next').emit('click');
  el('proofs').emit('click');
  read({location:''});
  expect(el('navigation').hidden).toBe(true);
  expect(postMessage.mock.calls.slice(1)).toEqual([
    [{type:'navigate',to:'next',id:'r1'}],
    [{type:'navigate',to:'proofs',id:'r2'}]
  ]);
});

const contents=(node:Element):string=>node.textContent+node.children.map(contents).join('');
it.each(['zh-CN','en'] as const)('compares one step and looks up only the active pre-state in %s',lang=>{
  setLanguage(lang);
  const {el,read,postMessage,state}=panel();
  const goal=(type:string)=>({type:'b = c',hypotheses:[{name:'known',type}]});
  const transition={kind:'single',changes:[{name:'known',before:'a = c',after:'b = c'}],lookup:['known'],
    before:[goal('a = c'),goal('other')],after:[goal('b = c'),goal('other')]};
  read({id:'step1',navigation:{sequence:{index:1,total:2}},transition});
  expect(el('sequence').textContent).toBe('1 / 2');
  expect(el('facts').hidden).toBe(false);
  expect(el('delta').attributes.get('aria-pressed')).toBe('true');
  const area=el('transition');
  expect(contents(area)).toContain('knowna = c→b = c');
  expect(contents(area)).toContain(lang==='en'?'Same goal':'目标未变');
  el('after').emit('click');
  expect(contents(area)).toContain('known : b = c');
  const context=(index:number)=>area.children[0].children[index].children.at(-1)!;
  expect(context(0).events.has('click')).toBe(false);
  el('before').emit('click');
  expect(contents(area)).toContain('known : a = c');
  expect(context(1).events.has('click')).toBe(false);
  const lookup=context(0);
  lookup.emit('click');
  expect(state()).toEqual({view:'search'});
  expect(postMessage.mock.calls.slice(-2)).toEqual([[{type:'search',open:true}],[{type:'loogleQuery',query:'known',stdOnly:true}]]);
  el('tab-proof').emit('click');
  expect(el('before').attributes.get('aria-pressed')).toBe('true');
  read({id:'step2',facts:['error']});
  expect(el('sequence').hidden).toBe(true);
  expect(el('phases').hidden).toBe(true);
  expect(contents(area)).toBe('');
  const count=postMessage.mock.calls.length;
  lookup.emit('click');
  expect(postMessage).toHaveBeenCalledTimes(count);
});
it('shows each branch once when a tactic closes the first of multiple goals',()=>{
  const {el,read}=panel();
  const a={type:'P',hypotheses:[]},b={type:'Q',hypotheses:[]};
  read({id:'test',transition:{kind:'next',before:[a,b],after:[b]}});
  expect(contents(el('transition'))).toBe('⊢ P当前目标已完成，接下来要证明⊢ Q');
  el('after').emit('click');
  expect(contents(el('transition'))).toBe('⊢ Q');
  read({id:'test2',transition:{kind:'closed',before:[b],after:[]}});
  expect(contents(el('transition'))).toBe('⊢ Q这一步的目标已完成');
});

it.each(['zh-CN','en'] as const)('loads the outer proof only in Lean Kernel and uses plain text for the term in %s',lang=>{
  setLanguage(lang);
  const {el,read,kernel,state,postMessage}=panel();
  const data={id:'r1',kernel:['Demo','Claim','Intro','Check'],inspectProof:true};
  read(data);
  expect(postMessage).toHaveBeenCalledTimes(1);
  el('tab-origin').emit('click');
  expect(postMessage).toHaveBeenLastCalledWith({type:'kernel',id:'r1'});
  const term='</code><img src=x>Eq.mp _ p';
  kernel('stale',{status:'matched',term});
  expect(contents(el('kernel'))).not.toContain(term);
  kernel('r1',{status:'matched',term,actual:'Q',expected:'Q',references:['Eq.mp']});
  const body=el('kernel').children[3];
  expect(body.children[1].textContent).toBe(term);
  const lookup=body.children.at(-1)!.children[1];
  lookup.emit('click');
  expect(state()).toEqual({view:'search'});
  expect(postMessage).toHaveBeenLastCalledWith({type:'loogleQuery',query:'Eq.mp',stdOnly:true});
  el('tab-origin').emit('click');
  read({...data,id:'r2'});
  kernel('r1',{status:'matched',term});
  kernel('r2',{status:'admitted'});
  expect(contents(el('kernel'))).toContain(lang==='en'?'placeholder':'占位符');
  expect(contents(el('kernel'))).not.toContain(term);
  lookup.emit('click');
  expect(state()).toEqual({view:'origin'});
  read({...data,id:'r3'});
  kernel('r3',{status:'error'});
  expect(contents(el('kernel'))).toContain(lang==='en'?'errors':'报错');
  read({...data,id:'r4'});
  kernel('r4',{status:'unavailable'});
  expect(contents(el('kernel'))).toContain(lang==='en'?'could not':'无法');
});

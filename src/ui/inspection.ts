import { goalFlow } from './flow';
import type { HintViewModel } from '../core/types';
import { renderDrill } from './drill';
import { alternatives, rankedRepairs } from '../core/debug';
import { escapeHtml as esc, icon } from './markup';

// Explain the actual verified action, leaving unknown tactics unlabeled.
function meaning(code:string) {
  const rule = /^rw \[((?:Nat\.)?(?:zero_add|add_zero|one_mul|mul_one|zero_mul|mul_zero))\]/.exec(code)?.[1];
  if (rule) {
    const name = rule.split('.').pop()!;
    return rule+' 匹配'+(/^(zero|one)_/.test(name)?'左':'右')+'边的'+(name.includes('zero')?'零':'一')+'。';
  }
  if (code === 'rfl') return '两边按定义计算后相同。';
  if (code === 'assumption') return '已有条件能直接证明目标。';
  if (code === 'left; assumption' || code === 'right; assumption')
    return '选择'+(code.startsWith('left')?'左':'右')+'边，再用已有条件证明。';
  if (code === 'constructor <;> assumption') return '拆开目标，每部分都能用已有条件证明。';
  if (code === 'ring') return '把两边化成相同的多项式。';
  if (code === 'linarith') return '用线性运算组合已知条件。';
  if (code === 'simp') return '用默认的简化规则化简。';
  const iff = /^apply (\S+)\.(mpr?) <;> assumption$/.exec(code);
  if (iff) return '用 '+iff[1]+(iff[2]==='mp'?' 从左推右。':' 从右推左。');
  return '';
}

export function renderInspection(view: HintViewModel): string {
  const checks = view.checks ?? [];
  const progress = checks.filter(c => c.status === 'accepted' && (c.closed || c.changed));
  if (view.mode === 'debug') {
    const ranked = rankedRepairs(checks);
    const repair = ranked[0];
    const others = view.trialVersion !== undefined ? alternatives(ranked) : [];
    const compare = others.length ? `<details class="alternatives"><summary>其他已验证写法（${others.length}）</summary>
      ${others.map(c=>`<div class="alternative">
        <pre><code>${esc(c.code)}</code></pre>${esc(meaning(c.code))}
        <button class="secondary" data-pick="${esc(c.code)}"${view.trial?.status==='running'?' disabled':''}>带入试一步</button>
      </div>`).join('')}</details>` : '';
    const info = view.debug;
    const pair = info?.compare;
    const followup = view.trialAfter !== undefined;
    const folded = info?.prefs.reveal === false;
    // Only a replacement is a deletion. In a continuation, keep the preceding line intact.
    const replace = !!(repair && view.currentTactic && !followup && !repair.block && !folded);
    const current = view.currentTactic ? `<pre class="${replace ? 'removed' : 'original'}" aria-label="${followup ? '已执行' : '原写法'}"><code>${esc(view.currentTactic)}</code></pre>` : '';
    const description = repair?.closed ? meaning(repair.code) : '';
    const canApply = view.canApply && view.trialVersion !== undefined;
    const flow = repair && info?.prefs.visual && view.beforeGoals?.length && !repair.block
      ? goalFlow({before:view.beforeGoals,after:repair.remainingGoals},repair.code) : '';
    const suggestion = repair ? `<section class="repair">
      ${followup ? '<p>保留上一步，在下一行继续</p>' : ''}
      <div class="patch">${replace ? current : ''}<pre class="added" aria-label="${followup ? '下一步' : '推荐改法'}"><code>${esc(repair.code)}</code></pre></div>
      ${description ? `<p>${esc(description)}</p>` : ''}
      ${repair.remainingGoals.length ? `<p>还剩 ${repair.remainingGoals.length} 个目标，先证明　<code>${esc(repair.remainingGoals[0].type)}</code></p>` : ''}
      <div class="apply-row">
        ${canApply ? '<button id="applyRepair">应用修改</button>' : ''}
        <span class="verified">${icon('check')}${repair.closed ? 'Lean 已验证，能完成当前目标' : '这一步可执行，还需继续证明'}</span>
      </div>
      ${canApply ? '' : `<p class="muted">${repair.block ? '需要替换整个归纳段，请在编辑器核对。' : '请在编辑器中核对并修改。'}</p>`}
      ${folded ? flow + compare : ''}
    </section>` : '';
    return `<div class="task debug">
      <h1>${followup ? '' : icon('error')}${esc(info?.title ?? view.title)}</h1>
      ${pair ? `<div class="pair"><span>${esc(pair[0])}</span><code>${esc(pair[1])}</code><span>${esc(pair[2])}</span><code>${esc(pair[3])}</code></div>` : ''}
      ${replace ? '' : current}
      ${suggestion ? folded ? `<details class="suggestion"><summary>查看推荐改法</summary>${suggestion}</details>` : suggestion : '<p class="muted">暂时没有经验证的改法。</p>'}
      <details data-persist="why-debug"${!suggestion || view.modelSuggestion ? ' open' : ''}><summary>为什么会报错？</summary>
        <p>${esc(info?.why ?? view.text)}</p>
        ${info?.recall ? `<p class="recall">${esc(info.recall)}</p>` : ''}
        ${view.canAskModel ? `<section id="model-heading" tabindex="-1">
        ${view.modelSuggestion?.text ? `<p class="ai-answer">${view.modelSuggestion.status === 'ready' ? 'AI 解读 · ' : ''}${esc(view.modelSuggestion.text)}</p>` : ''}
        <p class="muted">点击后将附近代码、目标、报错${info?.recall ? '、同类错误统计' : ''}${repair && info?.prefs.reveal ? '和候选改法' : ''}发送到已配置的模型。</p>
        ${view.modelSuggestion?.status==='loading' ? '<button id="cancelModel" class="quiet">取消请求</button>' : '<button class="secondary" id="askModel">请 AI 解释</button>'}
        </section>` : ''}
      </details>
      ${folded ? '' : flow + compare}
      ${info ? renderDrill(info,!!info.recall) : ''}
    </div>`;
  }
  const total=checks.reduce((n,c)=>n+c.durationMs,0);
  const slowest=checks.reduce((max,c)=>Math.max(max,c.durationMs),0);
  const failures=checks.filter(c=>c.status==='timeout'||c.status==='error');
  const row = (c: typeof checks[number]) => {
    const result = c.status === 'accepted'
      ? c.closed ? '当前目标已关闭' : c.changed ? '目标或条件有变化' : '没有进展'
      : { timeout: '超时', error: '检查失败', rejected: '未通过' }[c.status];
    return `<section class="bench"><p class="muted">${c.block ? '整段替换 · ' : ''}${result} · ${c.durationMs} ms${c.durationMs===slowest && slowest>0?' · 最慢':''}</p>
      <meter min="0" max="${Math.max(1,slowest)}" value="${c.durationMs}" aria-label="相对检查耗时"></meter>
      <pre><code>${esc(c.code)}</code></pre>
      ${c.remainingGoals.map(g => `<p><code>⊢ ${esc(g.type)}</code></p>`).join('')}
      ${c.message && c.status !== 'accepted' ? `<details><summary>实验报错</summary><pre>${esc(c.message)}</pre></details>` : ''}</section>`;
  };
  return `<div class="task"><h2>Lean 实验记录</h2>
    ${view.currentTactic ? `<code>${esc(view.currentTactic)}</code>` : ''}
    <p>${checks.length} 次检查 · ${progress.length} 次有进展</p>
    ${checks.length ? `<p>候选累计 ${total} ms · 超时或异常 ${failures.length} 次</p>
      ${failures.length?'<p class="muted">超时或异常无法判定写法对错，可单独试写或在设置里调整候选超时。</p>':''}
      <details><summary>按耗时排查</summary>${[...checks].sort((a,b)=>b.durationMs-a.durationMs).map(c=>`<p>${c.durationMs} ms　<code>${esc(c.code)}</code></p>`).join('')}</details>` : ''}
    ${checks.map(row).join('')}
  </div>`;
}

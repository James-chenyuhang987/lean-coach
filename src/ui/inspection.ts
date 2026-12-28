import type { HintViewModel } from '../core/types';
import { recommended } from '../core/debug';
import { escapeHtml as esc } from './markup';

export function renderInspection(view: HintViewModel): string {
  const checks = view.checks ?? [];
  const progress = checks.filter(c => c.status === 'accepted' && (c.closed || c.changed));
  const repair = recommended(checks);
  if (view.mode === 'debug') {
    const info = view.debug;
    const pair = info?.compare;
    const followup = view.trialAfter !== undefined;
    const suggestion = repair ? `<section class="repair">
      ${followup ? '<p>保留上一步，在下一行继续</p>' : ''}
      <strong>${repair.closed ? '✓ 试验通过，可关闭当前目标' : '✓ Lean 已确认有进展'}</strong>
      <pre><code>${esc(repair.code)}</code></pre>
      ${repair.remainingGoals.length ? `<p>还剩 ${repair.remainingGoals.length} 个目标，先证明　<code>${esc(repair.remainingGoals[0].type)}</code></p>` : ''}
      ${view.canApply && view.trialVersion !== undefined ? '<button id="applyRepair">应用修改</button>' : repair.block ? '需要替换整个归纳段，请在编辑器核对。' : '请在编辑器中核对并修改。'}
    </section>` : '';
    return `<div class="task debug">
      <h1>${esc(info?.title ?? view.title)}</h1>
      ${view.currentTactic ? `<pre class="${followup ? 'kept' : 'broken'}"><code>${esc(view.currentTactic)}</code></pre>` : ''}
      ${pair ? `<div class="pair"><span>${esc(pair[0])}</span><code>${esc(pair[1])}</code><span>${esc(pair[2])}</span><code>${esc(pair[3])}</code></div>` : ''}
      ${suggestion ? info?.prefs.reveal === false ? `<details data-persist="suggestion"><summary>查看推荐改法</summary>${suggestion}</details>` : suggestion : '<p class="muted">暂时没有经验证的改法。</p>'}
      <details data-persist="why-debug"${!suggestion || view.modelSuggestion ? ' open' : ''}><summary>为什么会报错？</summary>
        <p>${esc(info?.why ?? view.text)}</p>
        ${info?.recall ? `<p class="recall">${esc(info.recall)}</p>` : ''}
        ${view.canAskModel ? `<section id="model-heading" tabindex="-1">
        ${view.modelSuggestion?.text ? `<p class="ai-answer">${view.modelSuggestion.status === 'ready' ? 'AI 解读 · ' : ''}${esc(view.modelSuggestion.text)}</p>` : ''}
        <p class="muted">点击后将附近代码、目标、报错${info?.recall ? '、同类错误统计' : ''}${repair && info?.prefs.reveal ? '和候选改法' : ''}发送到已配置的模型。</p>
        ${view.modelSuggestion?.status==='loading' ? '<button id="cancelModel" class="quiet">取消请求</button>' : '<button class="secondary" id="askModel">请 AI 解释</button>'}
        </section>` : ''}
      </details>
    </div>`;
  }
  const row = (c: typeof checks[number]) => {
    const result = c.status === 'accepted'
      ? c.closed ? '当前目标已关闭' : c.changed ? '目标或条件有变化' : '没有进展'
      : { timeout: '超时', error: '检查失败', rejected: '未通过' }[c.status];
    return `<section><p class="muted">${c.block ? '整段替换 · ' : ''}${result} · ${c.durationMs} ms</p>
      <pre><code>${esc(c.code)}</code></pre>
      ${c.remainingGoals.map(g => `<p><code>⊢ ${esc(g.type)}</code></p>`).join('')}
      ${c.message && c.status !== 'accepted' ? `<details><summary>实验报错</summary><pre>${esc(c.message)}</pre></details>` : ''}</section>`;
  };
  return `<div class="task"><h2>Lean 实验记录</h2>
    ${view.currentTactic ? `<code>${esc(view.currentTactic)}</code>` : ''}
    <p>${checks.length} 次检查 · ${progress.length} 次有进展</p>
    ${checks.map(row).join('')}
  </div>`;
}

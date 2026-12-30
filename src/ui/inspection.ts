import { t, english, count } from '../i18n';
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
    if (english()) return rule+' matches '+(name.includes('zero')?'zero':'one')+' on the '+(/^(zero|one)_/.test(name)?'left':'right')+'.';
    return rule+' 匹配'+(/^(zero|one)_/.test(name)?'左':'右')+'边的'+(name.includes('zero')?'零':'一')+'。';
  }
  if (code === 'rfl') return t('两边按定义计算后相同。','Both sides reduce to the same term.');
  if (code === 'assumption') return t('已有条件能直接证明目标。','A local hypothesis proves the goal.');
  if (code === 'apply le_inf') return t('le_inf 把右边的 ⊓ 拆开，后面的步骤分别证明两个不等式。','le_inf splits the meet on the right. The following steps prove the two inequalities.');
  if (code === 'apply sup_le') return t('sup_le 把左边的 ⊔ 拆开，后面的步骤分别证明两个不等式。','sup_le splits the join on the left. The following steps prove the two inequalities.');
  if (code === 'left; assumption' || code === 'right; assumption')
    return english() ? 'Choose the '+(code.startsWith('left')?'left':'right')+' branch and use a local hypothesis.' : '选择'+(code.startsWith('left')?'左':'右')+'边，再用已有条件证明。';
  if (code === 'constructor <;> assumption') return t('拆开目标，每部分都能用已有条件证明。','Split the goal and use the hypotheses for each part.');
  if (code === 'ring') return t('把两边化成相同的多项式。','Normalize both sides to the same polynomial.');
  if (code === 'linarith') return t('用线性运算组合已知条件。','Combine the hypotheses using linear arithmetic.');
  if (code === 'simp') return t('用默认的简化规则化简。','Simplify with the default rules.');
  const iff = /^apply (\S+)\.(mpr?) <;> assumption$/.exec(code);
  if (iff) return t('用 ','Use ')+iff[1]+(iff[2]==='mp'?t(' 从左推右。',' from left to right.'):t(' 从右推左。',' from right to left.'));
  return '';
}

export function renderInspection(view: HintViewModel): string {
  const checks = view.checks ?? [];
  const progress = checks.filter(c => c.status === 'accepted' && (c.closed || c.changed));
  if (view.mode === 'debug') {
    const ranked = rankedRepairs(checks);
    const repair = ranked[0];
    const others = view.trialVersion !== undefined ? alternatives(ranked) : [];
    const compare = others.length ? `<details class="alternatives"><summary>${t('其他已验证写法（'+others.length+'）','Other verified steps ('+others.length+')')}</summary>
      ${others.map(c=>`<div class="alternative">
        <pre><code>${esc(c.code)}</code></pre>${esc(meaning(c.code))}
        <button class="secondary" data-pick="${esc(c.code)}"${view.trial?.status==='running'?' disabled':''}>${t('带入试一步','Try this step')}</button>
      </div>`).join('')}</details>` : '';
    const info = view.debug;
    const shared = [t('附近代码','nearby code'), t('目标','the goal'), t('报错','the error')];
    if (info?.recall) shared.push(t('同类错误统计','counts of similar errors'));
    if (repair && info?.prefs.reveal) shared.push(t('候选改法','the candidate fix'));
    const pair = info?.compare;
    const followup = view.trialAfter !== undefined;
    const folded = info?.prefs.reveal === false;
    // Only a replacement is a deletion. In a continuation, keep the preceding line intact.
    const replace = !!(repair && view.currentTactic && !followup && !repair.block && !folded);
    const original = info?.issue === 'incompleteApply' ? 'apply' : view.currentTactic;
    const current = original ? `<pre class="${replace ? 'removed' : 'original'}" aria-label="${followup ? t('已执行','Already applied') : t('原写法','Original')}"><code>${esc(original)}</code></pre>` : '';
    const description = repair?.closed ? meaning(repair.code) : '';
    const canApply = view.canApply && view.trialVersion !== undefined;
    const flow = repair && info?.prefs.visual && view.beforeGoals?.length && !repair.block && !repair.declarationPassed
      ? goalFlow({before:view.beforeGoals,after:repair.remainingGoals},repair.code) : '';
    const suggestion = repair ? `<section class="repair">
      ${followup ? `<p>${t('保留上一步，在下一行继续','Keep the previous step and continue on the next line.')}</p>` : ''}
      <div class="patch">${replace ? current : ''}<pre class="added" aria-label="${followup ? t('下一步','Next step') : t('推荐改法','Suggested fix')}"><code>${esc(repair.code)}</code></pre></div>
      ${description ? `<p>${esc(description)}</p>` : ''}
      ${repair.remainingGoals.length ? `<p>${t('还剩 '+repair.remainingGoals.length+' 个目标，先证明　',count(repair.remainingGoals.length,'goal')+' left. Prove ')}<code>${esc(repair.remainingGoals[0].type)}</code></p>` : ''}
      <div class="apply-row">
        ${canApply ? `<button id="applyRepair">${t('应用修改','Apply fix')}</button>` : ''}
        <span class="verified">${icon('check')}${repair.declarationPassed ? t('Lean 已验证整条证明','Lean checked · Entire proof verified') : repair.closed ? t('Lean 已验证，能完成当前目标','Lean checked · Goal closed') : t('这一步可执行，还需继续证明','Step accepted · Goals remain')}</span>
      </div>
      ${canApply ? '' : `<p class="muted">${repair.block ? t('需要替换整个归纳段，请在编辑器核对。','Check the entire induction block in the editor before replacing it.') : t('请在编辑器中核对并修改。','Review and edit this step in the editor.')}</p>`}
      ${folded ? flow + compare : ''}
    </section>` : '';
    return `<div class="task debug">
      <h1>${followup ? '' : icon('error')}${esc(info?.title ?? view.title)}</h1>
      ${pair ? `<div class="pair"><span>${esc(pair[0])}</span><code>${esc(pair[1])}</code><span>${esc(pair[2])}</span><code>${esc(pair[3])}</code></div>` : ''}
      ${replace ? '' : current}
      ${suggestion ? folded ? `<details class="suggestion"><summary>${t('查看推荐改法','Show suggested fix')}</summary>${suggestion}</details>` : suggestion : `<p class="muted">${t('暂时没有经验证的改法。','No verified fix yet.')}</p>`}
      <details data-persist="why-debug"${!suggestion || view.modelSuggestion ? ' open' : ''}><summary>${t('为什么会报错？','Why did this fail?')}</summary>
        <p>${esc(info?.why ?? view.text)}</p>
        ${info?.recall ? `<p class="recall">${esc(info.recall)}</p>` : ''}
        ${view.canAskModel ? `<section id="model-heading" tabindex="-1">
        ${view.modelSuggestion?.text ? `<p class="ai-answer">${view.modelSuggestion.status === 'ready' ? t('AI 解读 · ','AI explanation · ') : ''}${esc(view.modelSuggestion.text)}</p>` : ''}
        <p class="muted">${english()
          ? 'Asking AI sends '+new Intl.ListFormat('en').format(shared)+' to your configured model.'
          : '点击后将'+shared.join('、')+'发送到已配置的模型。'}</p>
        ${view.modelSuggestion?.status==='loading' ? `<button id="cancelModel" class="quiet">${t('取消请求','Cancel request')}</button>` : `<button class="secondary" id="askModel">${t('请 AI 解释','Ask AI to explain')}</button>`}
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
      ? c.declarationPassed ? t('整条证明通过','Entire proof verified') : c.closed ? t('当前目标已关闭','Goal closed') : c.changed ? t('目标或条件有变化','Goal or hypotheses changed') : t('没有进展','No progress')
      : { timeout: t('超时','Timed out'), error: t('检查失败','Check failed'), rejected: t('未通过','Rejected') }[c.status];
    return `<section class="bench"><p class="muted">${c.block ? t('整段替换 · ','Block replacement · ') : ''}${result} · ${c.durationMs} ms${c.durationMs===slowest && slowest>0?t(' · 最慢',' · Slowest'):''}</p>
      <meter min="0" max="${Math.max(1,slowest)}" value="${c.durationMs}" aria-label="${t('相对检查耗时','Relative check time')}"></meter>
      <pre><code>${esc(c.code)}</code></pre>
      ${c.remainingGoals.map(g => `<p><code>⊢ ${esc(g.type)}</code></p>`).join('')}
      ${c.message && c.status !== 'accepted' ? `<details><summary>${t('实验报错','Check error')}</summary><pre>${esc(c.message)}</pre></details>` : ''}</section>`;
  };
  return `<div class="task"><h2>${t('Lean 实验记录','Lean checks')}</h2>
    ${view.debug?.issue === 'incompleteApply' ? `<p>${esc(view.debug.why)}</p>` : ''}
    ${view.currentTactic ? `<code>${esc(view.currentTactic)}</code>` : ''}
    <p>${t(`${checks.length} 次检查 · ${progress.length} 次有进展`,`${count(checks.length,'check')} · ${progress.length} made progress`)}</p>
    ${checks.length ? `<p>${t(`候选累计 ${total} ms · 超时或异常 ${failures.length} 次`,`Total ${total} ms · ${failures.length} timeouts or errors`)}</p>
      ${failures.length?`<p class="muted">${t('超时或异常无法判定写法对错，可单独试写或在设置里调整候选超时。','A timeout or error is inconclusive. Try the step separately or increase the timeout in settings.')}</p>`:''}
      <details><summary>${t('按耗时排查','Sort by check time')}</summary>${[...checks].sort((a,b)=>b.durationMs-a.durationMs).map(c=>`<p>${c.durationMs} ms　<code>${esc(c.code)}</code></p>`).join('')}</details>` : ''}
    ${checks.map(row).join('')}
  </div>`;
}

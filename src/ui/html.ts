import { panelContent } from './status';
import { t, locale, count } from '../i18n';
import { goalFlow } from './flow';
import { drillScript } from './drill';
import type { Binder, BoxSpec, CompletedTrial, GoalComparison, HintViewModel } from '../core/types';

import { renderEveryday, renderOpening, everydayScript } from './everyday';
import { renderReasoning, reasoningScript } from './reasoning';
import { coach, escapeHtml, icon, logo } from './markup';
import { lessonFor } from '../core/lesson';
import { renderInspection } from './inspection';
import { styles } from './styles';
export { escapeHtml } from './markup';
function highlighted(value: string, highlight?: string): string {
  if (!highlight) return escapeHtml(value);
  const pattern = new RegExp(/^\d+$/.test(highlight)
    ? `(?<![\\p{L}\\p{N}_])${highlight}(?![\\p{L}\\p{N}_])`
    : highlight.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gu');
  let result = '', offset = 0;
  for (const match of value.matchAll(pattern)) {
    result += escapeHtml(value.slice(offset, match.index)) + `<span class="emphasis">${escapeHtml(match[0])}</span>`;
    offset = match.index! + match[0].length;
  }
  return result + escapeHtml(value.slice(offset));
}
function binderLabel(binder: Binder, premiseIndex: number): string {
  const label = binder.kind === 'explicit' ? t('显式','Explicit') : binder.kind === 'implicit' ? t('隐式','Implicit') : t('类型类','Type class');
  if (binder.name === '_' || binder.name.includes('._@.')) return `${label}${t('前提 ', ' premise ')}${premiseIndex} : ${binder.type}`;
  return `${label}  ${binder.name} : ${binder.type}`;
}
function card(label: string, value: string, kind = '', highlight?: string, focus?: string): string {
  const index = focus && focus !== value ? value.indexOf(focus) : -1;
  const formula = index === -1 || !focus ? highlighted(value, highlight)
    : escapeHtml(value.slice(0, index)) + `<mark class="subterm">${highlighted(focus, highlight)}</mark>` + escapeHtml(value.slice(index + focus.length));
  return `<div class="card ${kind}">${label ? `<p class="caption">${escapeHtml(label)}</p>` : ''}<pre class="formula">${formula}</pre></div>`;
}
function connector(label: string): string {
  return `<div class="connector"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="20" viewBox="0 0 18 20" aria-hidden="true"><path d="M9 2v14m-4-4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><span>${escapeHtml(label)}</span></div>`;
}
/** Text remains CSS-sized in narrow sidebars; only the relationship marks use SVG. */
export function renderDiagram(box: BoxSpec): string {
  let contents = card(box.targetLabel ?? t('当前目标','Current goal'), box.target, 'target', box.highlight?.target, box.focus);
  if (box.courseSections?.length) contents += `<p class="caption">${t('课程关联：','Course · ')}${box.courseSections.map(escapeHtml).join(t('、',', '))}</p>`;
  if (box.occurrenceNote) contents += `<p class="model-note">${escapeHtml(box.occurrenceNote)}</p>`;
  if (box.usage === 'goal') {
    if (!box.focus && box.pattern && box.pattern !== box.target) contents += card(t('留意这部分','Focus here'), box.pattern, 'focus');
  } else {
    const label = box.usage === 'rw' ? t('本次改写要匹配的模式','Rewrite pattern') : box.usage === 'apply' ? t('引理的结论','Lemma conclusion') : t('所给项的实际类型','Type of the supplied term');
    contents += `<p class="relation-label">${box.usage === 'rw' ? t('与下面的模式作对照','Compare with the pattern below') : t('与下面的类型作对照','Compare with the type below')}</p>`;
    contents += card(label, box.pattern ?? box.output, 'pattern', box.highlight?.pattern);
    if (box.usage === 'rw') contents += connector(t('按本次所选方向替换','Rewrite in the selected direction')) + card(t('对应的替换形状','Replacement'), box.output);
    if (/\?[\p{L}_]/u.test(`${box.pattern ?? ''} ${box.output}`)) contents += `<p class="caption">${t('带 ? 的名称表示尚待 Lean 确定的参数。','Names starting with ? are arguments Lean still needs to infer.')}</p>`;
    const explicit = box.inputs.filter(b => b.kind === 'explicit');
    const inferred = box.inputs.filter(b => b.kind !== 'explicit');
    if (explicit.length) {
      contents += `<p class="caption binder-heading">${t('显式参数与前提','Explicit arguments and premises')}</p>`;
      explicit.forEach((binder, index) => { contents += card('', binderLabel(binder, index + 1), 'input'); });
    }
    if (inferred.length) contents += `<details id="implicit-inputs" class="implicit-inputs" data-persist="implicit-inputs"><summary>${t('隐式与类型类参数（'+inferred.length+'）','Implicit and type class arguments ('+inferred.length+')')}</summary>${inferred.map((binder, index) => card('', binderLabel(binder, index + 1), 'input implicit')).join('')}</details>`;
  }
  if (Object.keys(box.assigned).length) contents += card(t('Lean 已确认的参数取值','Arguments confirmed by Lean'), Object.entries(box.assigned).map(([name, value]) => `${name} ↦ ${value}`).join('\n'), 'focus');
  if (box.comparison) contents += card(t('已确认的结构线索','Structure'), box.comparison, 'focus');
  return `<div class="diagram" role="group" aria-label="${escapeHtml(box.usage === 'goal' ? t('当前目标结构','Current goal') : t('目标与真实引理类型的结构对照','Goal and lemma type'))}">${contents}</div>`;
}

function renderComparison({ before, after }: GoalComparison): string {
  const previousTypes = before.map(goal => goal.type);
  const nextTypes = after.map(goal => goal.type);
  const rows = (types: string[], other: string[], change: string) => {
    const unmatched = [...other];
    return types.map(type => {
      const index = unmatched.indexOf(type);
      if (index !== -1) unmatched.splice(index, 1);
      return `<li><pre>${escapeHtml(type)}</pre>${index === -1 ? `<span class="caption">${change}</span>` : ''}</li>`;
    }).join('');
  };
  const contextRows = (goals: GoalComparison['before'], other: GoalComparison['after'], label: string) => {
    if (goals.length !== 1 || other.length !== 1) return '';
    const changed = goals[0].hypotheses.filter(h => !other[0].hypotheses.some(o => h.name === o.name && h.type === o.type && h.value === o.value));
    return changed.length ? `<p class="caption">${label}</p><ul>${changed.map(h => `<li><pre>${escapeHtml(h.name + ' : ' + h.type + (h.value === undefined ? '' : ' := ' + h.value))}</pre></li>`).join('')}</ul>` : '';
  };
  return `<div class="goal-comparison">
    <div><p class="caption">${t('修改前 · '+before.length+' 个目标','Before · '+count(before.length,'goal'))}</p><ul>${rows(previousTypes, nextTypes, t('此目标已移除或改变','Removed or changed'))}</ul>${contextRows(before, after, t('移除或改变的假设','Removed or changed hypotheses'))}</div>
    <div><p class="caption">${t('修改后 · '+after.length+' 个目标','After · '+count(after.length,'goal'))}</p>${after.length ? `<ul>${rows(nextTypes, previousTypes, t('剩余的新目标','New goal'))}</ul>` : `<p>${t('没有剩余目标','No goals remaining')}</p>`}${contextRows(after, before, t('新增或改变的假设','New or changed hypotheses'))}</div>
  </div>`;
}

function renderTrialResult(trial: CompletedTrial, previous = false, visual = false): string {
  return `<section class="trial-result">
    <h3${previous ? '' : ' id="trial-result-title" tabindex="-1"'}>${previous ? t('上一次的结果','Previous result') : t('本次检查结果','Check result')}</h3>
    <pre><code>${escapeHtml(trial.code)}</code></pre>
    <p>${escapeHtml(trial.message)}</p>
    ${trial.diagnostic ? `<details><summary>${t('查看 Lean 报错','View Lean error')}</summary><pre>${escapeHtml(trial.diagnostic)}</pre></details>` : ''}
    ${trial.comparison?.after.length ? `<p>${t('下一目标 ','Next goal ')}<code>${escapeHtml(trial.comparison.after[0].type)}</code></p>` : ''}
    ${visual && trial.canCopy && trial.comparison ? goalFlow(trial.comparison,trial.code) : ''}
    ${trial.comparison ? `<details><summary>${t('对照修改前后','Compare before and after')}</summary>${renderComparison(trial.comparison)}</details>` : ''}
    <p>${escapeHtml(trial.nextStep)}</p>
    ${trial.canCopy ? `<button type="button" class="secondary" data-copy-trial="${escapeHtml(trial.id)}">${t('复制这次写法','Copy step')}</button>` : ''}
  </section>`;
}

function renderTrial(view: HintViewModel): string {
  if (view.trialVersion === undefined) return '';
  const trial = view.trial;
  const running = trial?.status === 'running';
  return `<details id="trial" data-persist="trial"${view.mode !== 'debug' || trial ? ' open' : ''}>
    <summary>${t("试一步","Try a step")}</summary>
    ${view.lesson?.choices?.length ? `<div class="actions picks">${view.lesson.choices.map(code =>
      `<button type="button" class="secondary" data-pick="${escapeHtml(code)}"${running ? ' disabled' : ''}><code>${escapeHtml(code)}</code></button>`).join('')}</div>` : ''}
    <form id="trial-form">
      <label for="trial-code">${view.trialAfter ? t(`第 ${view.trialAfter} 行已经执行。只输入下一步。`,`Line ${view.trialAfter} ran. Enter only the next step.`) : view.lesson?.choices?.length ? t('点选上面的指令，或自己写一行','Select a step above or enter your own.') : t('输入一行 Lean','Enter a line of Lean')}</label>
      <textarea id="trial-code" rows="2" maxlength="2000" required spellcheck="false"${running ? ' disabled' : ''}>${escapeHtml(trial?.code ?? '')}</textarea>
      <button type="submit"${running ? ' disabled' : ''}>${t('用 Lean 检查','Check with Lean')}</button>
    </form>
    ${running ? `<p role="status">${t('正在检查这一步…','Checking step…')}</p>` : ''}
    ${trial?.status === 'done' ? renderTrialResult(trial,false,!!view.debug?.prefs.visual) : ''}
    ${view.previousTrial ? `<details data-persist="previous-trial"><summary>${t('对照上一次尝试','Compare previous attempt')}</summary>${renderTrialResult(view.previousTrial, true)}</details>` : ''}
  </details>`;
}

function renderModelReply(text: string): string {
  const parts: string[] = [];
  const paragraph = (value: string) => {
    if (value.trim()) parts.push(`<p class="model-text">${escapeHtml(value.trim())}</p>`);
  };
  let offset = 0;
  for (const match of text.matchAll(/^`{3}[^\n`]*\r?\n([\s\S]*?)^`{3}[ \t]*(?:\r?\n|$)/gm)) {
    paragraph(text.slice(offset, match.index));
    parts.push(`<pre><code>${escapeHtml(match[1].trimEnd())}</code></pre>`);
    offset = match.index! + match[0].length;
  }
  paragraph(text.slice(offset));
  return parts.join('');
}

function renderStructuredModelReply(text: string): string {
  const labels = ['问题', '现在怎么做', '为什么这样做', '验证'];
  const sections: Array<{ label: string; text: string }> = [];
  let current: { label: string; lines: string[] } | undefined;
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^(问题|现在怎么做|为什么这样做|验证)\s*[：:]\s*(.*)$/);
    if (match) {
      if (current) sections.push({ label: current.label, text: current.lines.join('\n').trim() });
      current = { label: match[1], lines: match[2] ? [match[2]] : [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push({ label: current.label, text: current.lines.join('\n').trim() });
  if (sections.length !== labels.length || labels.some(label => !sections.find(section => section.label === label && section.text))) {
    return renderModelReply(text);
  }
  return sections.map(section => `<section class="model-section"><h3>${escapeHtml(section.label)}</h3>${renderModelReply(section.text)}</section>`).join('');
}

function renderModelSuggestion(view: HintViewModel): string {
  const suggestion = view.modelSuggestion;
  const loading = suggestion?.status === 'loading';
  if ((!view.canAskModel && !loading) || view.guidanceRequest?.status === 'loading') return '';

  let output = '';
  let requestLabel = t('获取模型建议','Ask AI');
  if (loading) {
    output = `<p role="status">${t('正在等待模型回复…','Waiting for AI…')}</p>`;
  } else if (suggestion?.status === 'ready') {
    output = renderStructuredModelReply(suggestion.text ?? '') + `<p class="muted">${t('请在编辑器中尝试建议的改法，并让 Lean 检查结果。','Try the suggested change in the editor and check it with Lean.')}</p>`;
    requestLabel = t('重新获取模型建议','Ask again');
  } else if (suggestion?.status === 'error') {
    output = `<p class="model-text" role="alert">${escapeHtml(suggestion.text || t('模型请求失败，请检查设置后重试。','Request failed. Check your settings and try again.'))}</p>`;
    requestLabel = t('重试模型请求','Retry request');
  }
  const button = loading
    ? `<button class="quiet" id="cancelModel">${t('取消请求','Cancel request')}</button>`
    : `<button class="secondary" id="askModel" aria-describedby="model-disclosure"${view.storyRequest?.status === 'loading' ? ' disabled' : ''}>${requestLabel}</button>`;
  return `<details class="model-tools"${suggestion ? ' open' : ''}><summary>${t('请 AI 帮我看看代码','Ask AI about this code')}</summary>
    <section class="model-suggestion" aria-labelledby="model-heading"><h2 id="model-heading" tabindex="-1">${t('模型修改建议','AI suggestions')}</h2>${output}
    <p id="model-disclosure" class="muted">${t('点下方按钮后，会把附近代码、报错、目标和本层提示发送到设置里的模型服务。','This sends nearby code, the error, goal and current hint to your configured model.')}</p>
    <div class="actions">${button}</div></section></details>`;
}

export function renderPanelHtml(view: HintViewModel, nonce: string, cspSource: string): string {
  view = panelContent(view);
  const statuses: Record<HintViewModel['status'], string> = { idle: t('没有待诊断的错误','No errors here'), analyzing: t('正在分析','Analyzing'), hint: t('分层提示','Hints'), unknown: t('证据不足','Insufficient evidence'), resolved: t('卡点已消除','Issue resolved'), cancelled: t('分析已停止','Analysis stopped'), error: t('暂时无法分析','Analysis unavailable') };
  const history = (view.history ?? []).filter(h => h.layer >= 1 && h.layer <= Math.min(3, view.layer) && (view.status !== 'hint' || h.layer < view.layer));
  const prior = history.length ? `<details id="hint-history" class="hint-history" data-persist="hint-history"${view.status === 'analyzing' ? ' open' : ''}><summary>回看已获得的提示（${history.length}）</summary>${history.map(h => `<section class="history-item"><h2>第 ${h.layer} 层 · ${escapeHtml(h.title)}</h2>${h.question ? `<p class="history-question"><strong>当时的问题：</strong>${escapeHtml(h.question)}</p>` : ''}<p>${escapeHtml(h.text)}</p>${h.nextStep ? `<p class="history-step"><strong>当时的动作：</strong>${escapeHtml(h.nextStep)}</p>` : ''}${h.why ? `<p class="history-why"><strong>这样做的原因：</strong>${escapeHtml(h.why)}</p>` : ''}${h.verification ? `<p class="history-verification"><strong>当时的验证：</strong>${escapeHtml(h.verification)}</p>` : ''}</section>`).join('')}</details>` : '';
  const evidence = view.evidence?.length ? `<details id="evidence" class="evidence" data-persist="evidence"><summary>查看 Lean 实验证据</summary><ul>${view.evidence.map(e => `<li><span>${escapeHtml(e.label)}</span><strong>${escapeHtml(e.result)}</strong></li>`).join('')}</ul><p class="muted">这些结果支持本层提示。尝试自己的修改，再让 Lean 检查。</p></details>` : '';
  const box = view.box;
  const diagram = box ? `<section class="figure" aria-label="${t('目标结构图','Goal structure')}">${box.name ? `<p class="eyebrow">${t('当前使用 ','Using ')}<code>${escapeHtml(box.name)}</code></p>` : ''}${renderDiagram(box)}${box.realSignature ? `<details id="signature" class="signature" data-persist="signature"><summary>${t('展开引理的真实签名','View lemma signature')}</summary><pre>${escapeHtml(box.realSignature)}</pre></details>` : ''}${box.modelLimitNote ? `<p class="model-note">${escapeHtml(box.modelLimitNote)}</p>` : ''}</section>` : '';
  const raw = view.originalDiagnostic ? `<details id="diagnostic" data-persist="diagnostic"><summary>${t('Lean 原始报错','Original Lean error')}</summary><pre>${escapeHtml(view.originalDiagnostic)}</pre></details>` : '';
  const hint = view.status === 'hint';
  const action = hint && view.nextStep ? `<section class="next-step" aria-labelledby="next-step-title"><h2 id="next-step-title">现在怎么做</h2><p>${escapeHtml(view.nextStep)}</p></section>` : '';
  const question = hint && view.question ? `<section class="question-step" aria-labelledby="question-step-title"><h2 class="sr" id="question-step-title">先回答一个问题</h2><p>${escapeHtml(view.question)}</p></section>` : '';
  const why = hint && view.why ? `<section class="why-step" aria-labelledby="why-step-title"><h2 id="why-step-title">为什么这样做</h2><p>${escapeHtml(view.why)}</p></section>` : '';
  const verification = hint && view.verification ? `<section class="verification-step" aria-labelledby="verification-step-title"><h2 id="verification-step-title">修改后如何验证</h2><p>${escapeHtml(view.verification)}</p></section>` : '';
  const comparison = view.comparison ? `<section class="edit-comparison" aria-labelledby="edit-comparison-title"><h2 id="edit-comparison-title">${t('Lean 检查前后对比','Before and after')}</h2>${renderComparison(view.comparison)}</section>` : '';
  const lastLayer = hint && view.layer === 3 ? `<p class="muted">还卡着？可以把试写结果给老师或同学看。</p>` : '';
  const beginner = !view.mode || view.mode === 'beginner';
  const jump = view.source && view.canRevealSource && !beginner;
  const location = view.source ? `${icon('file')}<span>${escapeHtml(view.source.label).replaceAll('_', '_<wbr>')} <span class="source-line">· ${t("第 ","Line ")}${Math.max(1, Math.trunc(view.source.line))}${t(" 行","")}</span></span>` : '';
  const source = jump ? `<button class="source quiet" id="revealSource" title="${hint ? t('定位到报错行','Go to error') : t('回到代码','Go to source')}">${location}</button>`
    : location ? `<div class="source">${location}</div>` : '';
  const version = view.leanVersion ? `<span class="version muted">Lean ${escapeHtml(view.leanVersion)}</span>` : '';
  const notice = view.notice ? `<div class="notice-row"><p class="notice" role="status">${escapeHtml(view.notice)}</p></div>` : '';
  const guidanceLoading = view.guidanceRequest?.status === 'loading';
  const next = view.canAdvance && hint ? `<button id="next"${view.layer === 2 && view.everyday ? ' class="secondary"' : ''}${guidanceLoading ? ' disabled' : ''}>${view.layer === 1 ? '给个提示' : '再具体一点'}</button>` : '';
  const guidanceControls = guidanceLoading
    ? `<button class="link" id="cancelGuidance">取消 AI 请求</button>`
    : view.canRequestGuidance ? `<button type="button" id="requestGuidance" class="secondary">${view.guidanceRequest?.status === 'error' ? '重试 AI 讲解' : '请 AI 分层讲解'}</button>` : '';
  const guidanceNote = guidanceLoading ? '正在请求 AI 分层讲解…'
    : view.guidanceSource === 'model' ? t('AI 讲解 · 建议可用 Lean 检查','AI hint · Check with Lean')
      : view.guidanceSource === 'lean-diagnostic' ? '根据 Lean 报错'
        : view.guidanceSource === 'lean-experiment' ? 'Lean 已验证这一步可以推进' : '';
  const retry = view.canRetry && ['unknown', 'error', 'cancelled'].includes(view.status) ? `<button id="retry">${t('重新分析','Retry analysis')}</button>` : '';
  const reveal = view.canRevealSource && !jump ? `<button class="quiet" id="revealSource">${hint ? t('定位到报错行','Go to error') : t('回到代码','Go to source')}</button>` : '';
  const cancel = ['analyzing', 'hint'].includes(view.status) ? `<button class="quiet" id="cancel">${view.status === 'analyzing' ? t('取消分析','Cancel analysis') : t('结束本次分析','End analysis')}</button>` : '';
  const openTrial = view.trialVersion !== undefined ? `<button type="button" class="secondary" id="open-trial" aria-controls="trial">在尝试区试一步</button>` : '';
  const practice = beginner ? renderEveryday(view) : '';
  const everyday = practice ? `<div class="quick-links"><button type="button" id="open-everyday" class="${view.layer === 1 ? 'reply' : ''}" aria-expanded="false" aria-controls="everyday">还是没懂，换个生活例子</button></div>` : '';
  const name = box?.name ? `<span class="muted">已用 <code>${escapeHtml(box.name)}</code></span>` : '';
  const formula = box?.target ? card('', box.target, 'compact', box.highlight?.target, box.focus) : '';
  const goal = box?.target ? `<div class="row"><span class="muted">${escapeHtml(box.targetLabel ?? t('目标 ⊢','Goal ⊢'))}</span>${formula}${name}</div>` : '';
  const student = view.trialAfter ? '接下来还要证明什么？' : box?.name && box.usage !== 'goal' ? `用 <code>${escapeHtml(box.name)}</code> 的这一步，为什么没过？` : '这一步为什么没过？';
  const fact = view.leanObservation ?? (view.guidanceSource === 'lean-diagnostic' ? view.text : undefined);
  const observation = fact ? `<p class="lean-observation"><strong>Lean 检查结果</strong> ${escapeHtml(fact)}</p>` : '';
  const extra = `<details class="details-copy" data-persist="explain"><summary>为什么这样做？怎么验证？</summary>
    ${fact === view.text ? '' : `<p class="hint-text">${escapeHtml(view.text)}</p>`}${why}${verification}</details>`;
  const boardFirst = !view.everyday;
  const board = beginner && hint && view.board ? renderReasoning(view.board, boardFirst, view.sessionId) : '';
  const step = view.lesson ?? lessonFor(view);
  const task = hint ? `<div class="task">
    ${view.guidanceSource === 'model' && fact && fact.length <= 60 ? observation : ''}
    ${step.tool ? `<p class="skill">${step.stage ? escapeHtml(step.stage) + '　' : ''}${escapeHtml(step.tool)}</p>` : ''}
    ${step.facts?.length ? `<pre aria-label="已知条件">${escapeHtml(step.facts.join('\n'))}</pre>` : ''}
    <h2>${escapeHtml(step.prompt)}</h2>
    <div class="actions">${next}${reveal}</div>
  </div>` : '';
  const inspect = view.mode === 'debug' && (hint || view.status === 'unknown');
  const lesson = inspect || (hint && !beginner) ? renderInspection(view) + renderTrial({ ...view, lesson: undefined }) : hint ? `<div id="teaching-turn">${task}${renderTrial(view)}<details data-persist="deep"><summary>看详细讲解${board ? "和推理白板" : ""}</summary><h1 class="sr">${escapeHtml(view.title)}</h1>
    ${board}<div id="coach-chat"${board && boardFirst ? ' hidden' : ''}>
    <div class="mine">${student}</div>${coach(observation + question + (board ? '' : action))}${renderOpening(view)}</div>
    ${board ? action : ''}${extra}${openTrial}</details>${everyday}</div>${practice}`
    : `<div class="terminal">${view.title && view.title !== 'Lean Coach' ? `<h1>${escapeHtml(view.title)}</h1>` : ''}<p>${escapeHtml(view.text)}</p></div>`;
  const status = hint ? beginner ? ['想一想','找线索','试写法'][view.layer - 1] : '' : statuses[view.status];
  const search = !beginner && view.trialVersion !== undefined ? `<button class="quiet" id="searchLemma">${t('查引理','Find a lemma')}</button>` : '';
  const tools = search + (hint && beginner ? '' : reveal) + (beginner ? guidanceControls : '') + retry + cancel;
  return `<!DOCTYPE html>
<html lang="${locale()}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:; font-src ${cspSource};"><title>Lean Coach</title>
<style nonce="${nonce}">${styles}</style></head><body><main class="${view.status}">
<header><div class="header-row"><div class="brand">${logo}Lean Coach<button class="quiet" id="switchMode" title="${t('切换模式','Switch mode')}">${beginner ? t('初学者','Beginner') : view.mode === 'debug' ? 'Debug' : t('工程师','Engineer')}${icon('down')}</button></div>
<div class="header-nav"><button class="quiet" id="language" title="${t('切换语言 · English','Switch language · 中文')}" aria-label="${t('切换语言 · English','Switch language · 中文')}">${t('EN','中')}</button><button class="quiet" id="mine" title="${t('我的学习记忆','Learning memory')}" aria-label="${t('我的学习记忆','Learning memory')}">${icon('profile')}<span>${t('我的','Memory')}</span></button><button class="quiet" id="settings" aria-label="${t('设置','Settings')}" title="${t('设置','Settings')}">${icon('settings')}</button></div></div>
${source || version ? `<div class="location">${source}${version}</div>` : ''}
<div class="proof-strip">${inspect && view.debug?.compare ? '' : goal}${status ? `<div class="status" role="status" aria-live="polite">${status}</div>` : ''}${beginner && guidanceNote ? `<p class="muted guidance-note" role="status">${guidanceNote}</p>` : ''}</div></header>
${notice}<div class="layout">
<section class="teaching" aria-label="${t('教练提示','Coach hints')}">${lesson}${hint && comparison ? `<details><summary>${t('刚才哪儿变了？','What changed?')}</summary>${comparison}</details>` : comparison}
${view.guidanceRequest?.status === 'error' ? `<p class="notice" role="alert">${escapeHtml(view.guidanceRequest.text)}</p>` : ''}
${hint && beginner ? `<p class="interaction-note">试写通过后，把指令粘贴回左侧编辑器。</p>` : ''}
</section>
<section class="follow-up" aria-label="${t('尝试与参考','Trials and references')}">${beginner ? lastLayer : ''}
${diagram ? `<details data-persist="structure"><summary>${t('查看目标和类型对照','Compare goal and type')}</summary>${diagram}</details>` : ''}
${inspect ? '' : renderModelSuggestion(view)}${raw}${beginner ? prior + evidence : ''}
</section>
${tools ? `<footer class="actions tools">${tools}</footer>` : ''}
</div></main>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const sessionId = ${JSON.stringify(view.sessionId).replace(/</g, '\\u003c')};
const priorState = vscode.getState();
const expanded = priorState?.sessionId === sessionId && priorState.expanded && typeof priorState.expanded === 'object' ? priorState.expanded : {};
const state = priorState?.sessionId === sessionId ? {...priorState,sessionId,expanded} : {sessionId,expanded};
const hintLayer = ${view.status === 'hint' ? Math.max(1, Math.min(3, Math.trunc(view.layer))) : 'null'};
if(hintLayer !== null && state.shownLayer !== hintLayer){
 state.shownLayer=hintLayer;
 vscode.setState(state);
 if(typeof window !== 'undefined')window.scrollTo(0,0);
}
for(const details of document.querySelectorAll('details[data-persist]')){
 const key=details.dataset.persist;
 if(typeof expanded[key]==='boolean')details.open=expanded[key];
 if(key==='why-debug' && ${!!view.modelSuggestion})details.open=true;
 details.addEventListener('toggle',()=>{expanded[key]=details.open;vscode.setState(state);});
}
function send(type){vscode.postMessage({type,sessionId});}
const trialVersion = ${JSON.stringify(view.trialVersion ?? null)};
document.getElementById('searchLemma')?.addEventListener('click',()=>{
  vscode.postMessage({type:'search',sessionId,version:trialVersion});
});
document.getElementById('applyRepair')?.addEventListener('click',event=>{
  event.currentTarget.disabled=true;
  vscode.postMessage({type:'applyRepair',sessionId,version:trialVersion});
});
const lessonVersion = ${JSON.stringify(view.lessonVersion ?? null)};
const draftVersion = lessonVersion ?? trialVersion;
${inspect && view.debug ? drillScript : ''}
${board ? reasoningScript : ''}
${practice ? everydayScript : ''}
const trialPanel = document.getElementById('trial');
const trialInput = document.getElementById('trial-code');
if (trialPanel && trialInput) {
  for (const button of document.querySelectorAll('button[data-pick]')) {
    button.addEventListener('click', () => {
      if (trialInput.disabled) return;
      trialPanel.open = true;
      trialInput.value = button.dataset.pick;
      trialInput.dispatchEvent(new Event('input'));
      trialInput.focus();
    });
  }
  if (state.trialDraft?.version === draftVersion) trialInput.value = state.trialDraft.code;
  document.getElementById('open-trial')?.addEventListener('click', () => {
    trialPanel.open = true;
    if (trialInput.disabled) trialPanel.scrollIntoView({block: 'nearest'});
    else trialInput.focus();
  });
  const resultTitle = document.getElementById('trial-result-title');
  const trialId = ${view.trial?.status==='done' ? JSON.stringify(view.trial.id).replace(/</g,'\\u003c') : 'null'};
  if (resultTitle && (state.focusTrialVersion === trialVersion || (trialId && state.seenTrial!==trialId))) {
    state.seenTrial=trialId;
    trialPanel.open = true;
    resultTitle.focus();
    delete state.focusTrialVersion;
    vscode.setState(state);
  }
  trialInput.addEventListener('input', () => {
    state.trialDraft = {version: draftVersion, code: trialInput.value};
    vscode.setState(state);
  });
  document.getElementById('trial-form')?.addEventListener('submit', event => {
    event.preventDefault();
    if (trialInput.disabled || !trialInput.value.trim()) return;
    trialInput.disabled = true;
    if (event.submitter) event.submitter.disabled = true;
    state.focusTrialVersion = trialVersion;
    vscode.setState(state);
    vscode.postMessage({type:'tryStep',sessionId,version:trialVersion,code:trialInput.value});
  });
}
if (state.trialDraft && state.trialDraft.version !== draftVersion && ${view.status === 'analyzing' ? 'false' : 'true'}) {
  delete state.trialDraft;
  vscode.setState(state);
}
for (const button of document.querySelectorAll('button[data-copy-trial]')) {
  button.addEventListener('click', () => {
    vscode.postMessage({type:'copyTrial', sessionId, trialId:button.dataset.copyTrial});
  });
}
const modelState = ${JSON.stringify(view.modelSuggestion?.status ?? null)};
if (state.focusModel && modelState) {
  document.getElementById('model-heading')?.focus();
  if (modelState !== 'loading') { delete state.focusModel; vscode.setState(state); }
}
for (const id of ['next','retry','cancel','revealSource','mine','language','switchMode','settings','askModel','cancelModel','requestGuidance','cancelGuidance']) {
  document.getElementById(id)?.addEventListener('click', event => {
    if (id === 'askModel') { state.focusModel = true; vscode.setState(state); }
    if (id === 'cancelModel') { delete state.focusModel; vscode.setState(state); }
    if (['next','retry','cancel','cancelModel','requestGuidance','cancelGuidance'].includes(id)) event.currentTarget.disabled = true;
    send(id);
  });
}
const figure=document.querySelector('.figure');
if(figure){let reported=false;const report=()=>{if(!reported&&document.visibilityState==='visible'){reported=true;send('diagramViewed');}};const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))report();});observer.observe(figure);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&figure.getBoundingClientRect().top<window.innerHeight)report();});}
</script></body></html>`;
}

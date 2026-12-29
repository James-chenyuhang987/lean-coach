import { drills } from '../core/drills';
import { feedback } from '../core/english';
import { t } from '../i18n';
import type { Entry } from '../core/debug';
import { escapeHtml as esc } from './markup';

export function renderDrill(item: Pick<Entry,'issue'|'variant'>, repeated = false) {
  if (item.issue === 'other') return '';
  const key = item.variant ?? item.issue;
  const d = drills[key];
  if (!d) return '';
  const choices = [d.answer,d.distractor];
  if (Math.random() < .5) choices.reverse();
  const [hint, why] = feedback[key];
  return `<details class="drill"><summary>${repeated ? t('上次也遇到过 · 再练一题','Practice this again') : t('针对性练习','Practice this skill')}</summary>
    <p>${t('换个例子，哪一步能完成证明？','Which step finishes this proof?')}</p>
    <pre><code>${d.given ? esc(d.given) + '\n' : ''}⊢ ${esc(d.goal)}</code></pre>
    <div class="actions">${choices.map(code=>`<button type="button" class="reply" aria-pressed="false" data-drill="${code===d.answer?'yes':'no'}" data-feedback="${esc(code===d.answer ? t('✓ 答对了。'+d.why,'✓ Correct. '+why) : t('再想想。'+d.hint,'Try again. '+hint))}"><code>${esc(code)}</code></button>`).join('')}</div>
    <p role="status" aria-live="polite"></p>
  </details>`;
}

// Delegated so that templates cloned by the memory map also work. Responses
// live only in this DOM and never enter the diagnosis or model request.
export const drillScript = `
document.addEventListener('click', event=>{
  const button=event.target.closest('button[data-drill]');
  if (!button) return;
  const drill=button.closest('.drill');
  for (const b of drill.querySelectorAll('button[data-drill]')) b.setAttribute('aria-pressed', String(b===button));
  const status=drill.querySelector('[role=status]');
  status.textContent=button.dataset.feedback;
  status.className=button.dataset.drill==='yes' ? 'practice-done' : 'wrong';
});`;

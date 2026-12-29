import { t } from '../i18n';
import type { GoalComparison } from '../core/types';
import { escapeHtml as esc } from './markup';

// Display the state returned by Lean, including side goals and hypotheses
// introduced by a successful tactic. Never infer intermediate proof steps.
export function goalFlow(change:GoalComparison,code:string) {
  const first=change.before[0];
  if (!first) return '';
  const next=change.after.map((g,i)=>{
    const added=g.hypotheses.filter(h=>!first.hypotheses.some(p=>p.name===h.name && p.type===h.type));
    return `<li><small>${t('目标 ','Goal ')}${i+1}</small>${added.length?`<code>${esc(added.map(h=>h.name+' : '+h.type).join('\n'))}</code>`:''}<code>⊢ ${esc(g.type)}</code></li>`;
  }).join('');
  return `<details class="proof-flow"><summary>${t('目标变化图','Goal changes')} · ${change.before.length} → ${change.after.length}</summary>
    <div class="flow-start">${change.before.map(g=>`<code>⊢ ${esc(g.type)}</code>`).join('')}</div>
    <div class="flow-step">↓ <code>${esc(code)}</code></div>
    ${next?`<ol>${next}</ol>`:`<div class="flow-end">✓ ${t('当前检查范围内没有剩余目标','No goals left in this check')}</div>`}
  </details>`;
}

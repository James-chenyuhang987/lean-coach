import { t, english, locale, count } from '../i18n';
import { reviewQueue } from '../core/review';
import { drillScript, renderDrill } from './drill';
import { topicLabel, errors, issueLabel, recent, topics, type Entry, type Issue, type Memory } from '../core/debug';
import { escapeHtml as esc, logo } from './markup';
import { styles } from './styles';

export const options = { plain:'通俗解释', visual:'优先显示对照', recall:'联系以前的错误', reveal:'直接显示推荐改法' };
function review(rows: Entry[], single = false) {
  const latest = rows.at(-1);
  if (!latest) return `<p>${t('还没有记录。下次在 Lean 报错处打开 Debug，记录就会出现在这里。','No entries yet. Open Debug on a Lean error to get started.')}</p>`;
  return `<p>${t(rows.length+' 次诊断',count(rows.length,'diagnosis'))} · ${rows.filter(r=>r.fixed).length} ${t('次确认修复','confirmed fixed')}</p>
    <div class="timeline">${rows.slice(-5).reverse().map(r=>`<p><time>${new Date(r.at).toLocaleDateString(locale())}</time>　${esc(topicLabel(r.topic))} · ${esc(issueLabel(r))}　<strong>${r.fixed ? t('已修复','Fixed') : t('未确认','Unconfirmed')}</strong></p>`).join('')}</div>
    ${renderDrill(latest)}
    <button class="quiet" data-forget="${esc(latest.key)}" data-at="${latest.at}">${single ? t('忘记这条记录','Forget this entry') : t('忘记最近一次','Forget latest entry')}</button>`;
}

export function memoryHtml(memory: Memory, nonce: string, version?: string, selected?: Entry) {
  const { prefs } = memory;
  const rows = recent(memory.rows);
  const now=Date.now();
  const queue=reviewQueue(memory,now);
  const due=queue.filter(i=>i.due<=now);
  const next=queue[0];
  const practice=next ? `<section class="task today">
    <h2>${t('错题复习 · '+due.length+' 类待练','Review · '+due.length+' due')}</h2>
    ${due.length ? `<p>${esc(issueLabel(next.entry))} · ${t('近 30 天遇到 '+next.count+' 次',count(next.count,'time')+' in the last 30 days')}</p>
      ${renderDrill(next.entry)}
      <div class="choices" data-schedule="${esc(next.entry.key)}" data-time="${next.entry.at}" hidden>
        ${next.days>1 && now+next.days*86400000 < next.entry.at+30*86400000 ? `<button id="later">${t(next.days+' 天后复习','Review in '+count(next.days,'day'))}</button>` : ''}
        <button class="secondary" id="again">${t('明天再练','Practice tomorrow')}</button>
      </div>` : `<p>${t('下次复习　','Next review · ')}${new Date(next.due).toLocaleString(locale())} · ${esc(issueLabel(next.entry))}</p>`}
    </section>` : '';
  const record = selected && rows.includes(selected) ? selected : undefined;
  const counts = (issue: Issue) => rows.filter(r=>r.issue === issue);
  const frequent = (Object.keys(errors) as Issue[]).filter(i=>counts(i).length)
    .sort((a,b)=>counts(b).length-counts(a).length || counts(b).at(-1)!.at-counts(a).at(-1)!.at);
  const leaves = (id:string,label:string,list:Entry[]) => `<button class="leaf" data-select="${id}" aria-pressed="false"><span>${esc(label)}</span>
    <small>${list.length ? `${list.filter(r=>r.fixed).length} / ${list.length}` : t('暂无','No data')}</small></button>`;
  const visible = topics.filter(t=>t!=='其他' || rows.some(r=>r.topic===t));
  const branch = (title:string,id:string,children:string) => `<section class="${id} branch"><h2 id="${id}">${title}</h2><div class="leaves">${children}</div></section>`;
  const labels: typeof options = english() ? {plain:'Use plain language',visual:'Show comparisons',recall:'Recall past errors',reveal:'Show suggested fixes'} : options;
  const optionsHtml = Object.entries(labels).map(([key,label])=>`<label class="leaf"><input type="checkbox" data-pref="${key}" ${prefs[key as keyof typeof options]?'checked':''}>${label}</label>`).join('');
  return `<!doctype html><html lang="${locale()}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
  <style nonce="${nonce}">${styles}
  main{max-width:1200px;padding:0 var(--space) 18px}
  .top,.sub,.choices{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .top{padding:6px 0;border-bottom:1px solid var(--edge);margin-bottom:16px}.sub{margin:12px 0 16px}
  .map{position:relative;display:grid;grid-template-columns:40% 20% 40%;align-items:center;gap:30px 0;padding:20px 0;border-block:1px solid var(--edge)}
  .map svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .map path{stroke:var(--muted);stroke-opacity:.55;stroke-width:1.25}
  .map>*:not(svg){z-index:1}
  #root{justify-self:center;grid-area:1/2/3/3;background:var(--code);border:1px solid var(--edge);padding:12px;border-radius:3px;text-align:center;font-size:1.12em}
  #root small{display:block;font-size:.76em;font-weight:400}
  .branch{display:grid;grid-template-columns:max-content 1fr;align-items:center;gap:clamp(20px,3vw,48px);color:var(--muted);margin-left:10%}
  .branch h2{color:var(--ink);border:1px solid var(--edge);background:var(--tile);border-radius:3px;padding:6px 12px;font-size:.98em}
  .skills{grid-area:1/1/3/2;grid-template-columns:1fr max-content;margin:0 10% 0 0}
  .skills h2{order:2}
  .leaves{display:grid;gap:6px}.leaf{font:inherit;color:var(--ink);display:flex;align-items:center;gap:6px;background:var(--paper);border:1px solid var(--edge);border-radius:3px;padding:6px 9px;line-height:1.4;text-align:left}
  button.leaf{justify-content:space-between}button.leaf:hover:enabled,button.leaf[aria-pressed=true]{border-color:var(--brand);background:var(--soft);color:var(--ink)}
  .leaf small{white-space:nowrap;color:var(--muted);font-variant-numeric:tabular-nums}
  label,input{cursor:pointer;accent-color:var(--brand)}.all{margin-top:14px}.timeline{color:var(--muted);display:grid;gap:5px}.timeline strong{color:var(--ink);font-weight:500}
  .today{margin-bottom:10px;gap:5px}.today [hidden]{display:none}
  #review{margin-top:16px}#review button{justify-self:start}.choices{justify-content:start}
  @media(max-width:910px){.map{grid-template-columns:1fr;gap:22px;padding:16px 0}.branch,.skills{grid-area:auto;margin:0 0 0 7%;grid-template-columns:max-content 1fr;gap:26px}.skills h2{order:0}#root{grid-area:auto;justify-self:start}.branch h2{font-size:.92em}.leaf{padding:8px}.branch{font-size:.96em}}
  @media(max-width:440px){
    .branch,.skills{grid-template-columns:minmax(0,1fr);gap:9px;margin-left:26px}
    .branch h2{justify-self:start}
    .leaves{min-width:0;margin-left:18px}
    .leaf{min-width:0}.leaf span{min-width:0}
  }
  </style></head><body><main>
  <div class="top"><div class="brand">${logo}Lean Coach <span class="brand-note">${t('/ 我的','/ Profile')}${version ? ` · v${esc(version)}` : ''}</span></div><button id="back" class="quiet">${t('返回 Coach','Back to Coach')}</button></div>
  <h1>${t('我的学习记忆','Learning memory')}</h1>
  <div class="sub"><p class="muted">${t('当前工作区 · 近 30 天　数字表示已修复 / 诊断次数','This workspace · Last 30 days · Fixed / total')}</p>
    <label><input type="checkbox" data-pref="enabled" ${prefs.enabled?'checked':''}> ${t('记录学习记忆','Record learning history')}</label></div>
  ${practice}
  <div class="map"><svg aria-hidden="true"></svg>
  <h2 id="root">${t('我的 Lean','My Lean')}<small>${t(rows.length+' 次诊断',count(rows.length,'diagnosis'))}</small></h2>
  ${branch(t('知识点','Skills'),'skills',visible.map(t=>leaves('topic-'+t,topicLabel(t),rows.filter(r=>r.topic===t))).join(''))}
  ${branch(t('常见错误','Common mistakes'),'issues',frequent.slice(0,4).map(i=>leaves('error-'+i,issueLabel({issue:i}),counts(i))).join('') || `<p class="leaf">${t('等待首次诊断','No diagnoses yet')}</p>`)}
  ${branch(t('解释偏好','Preferences'),'prefs',optionsHtml)}
  </div>
  ${record ? `<template id="selected"><h2>${t('历史诊断','Diagnostic history')} · ${esc(issueLabel(record))}</h2>${review([record],true)}</template>` : ''}
  <section id="review" class="task" aria-live="polite" tabindex="-1"><h2>${t('最近记录','Recent activity')}</h2>${review(rows)}</section>
  ${[...visible.map(t=>[`topic-${t}`,topicLabel(t),rows.filter(r=>r.topic===t)] as const),...frequent.map(i=>[`error-${i}`,issueLabel({issue:i}),counts(i)] as const)].map(([key,label,list])=>`<template id="${key}"><h2>${esc(label)}</h2>${review(list)}</template>`).join('')}
  <details class="all"><summary>${t('管理记忆','Manage memory')}</summary><p>${t('本工作区最多保留 300 条。只记录分类、时间、修复结果、复习安排和去重标识。暂停后停止记录和引用。独立的本地日志可从命令面板清理。','Stores up to 300 entries per workspace, including category, time, fix status, review schedule and a deduplication ID. Pausing stops recording and recall. Clear separate local logs from the Command Palette.')}</p>
  <div class="choices">${frequent.map(i=>leaves('error-'+i,issueLabel({issue:i}),counts(i))).join('')}</div>
  <button id="clear" class="quiet">${t('清空学习记忆','Clear memory')}</button></details>
  </main><script nonce="${nonce}">
  ${drillScript}
  const api=acquireVsCodeApi(), map=document.querySelector('.map'), svg=map.querySelector('svg');
  const draw=()=>{
    svg.replaceChildren();
    const area=svg.getBoundingClientRect();
    function link(a,b){
      const point=e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2-area.left,r.top+r.height/2-area.top]};
      let [x,y]=point(a),[u,v]=point(b);
      const side=Math.sign(u-x);
      const root=a.id==='root';
      const stacked=matchMedia(root?'(max-width:910px)':'(max-width:440px)').matches;
      const rail=root ? 14 : x-a.offsetWidth/2+8;
      if(!stacked){
        x+=side*(a.offsetWidth/2-2);u-=side*(b.offsetWidth/2-2);
      }
      const mid=(x+u)/2;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',stacked?'M '+x+' '+y+' H '+rail+' V '+v+' H '+u:'M '+x+' '+y+' C '+mid+' '+y+' '+mid+' '+v+' '+u+' '+v);
      path.setAttribute('fill','none');svg.append(path);
    }
    for(const b of document.querySelectorAll('.branch')){
      const title=b.querySelector('h2');
      link(document.getElementById('root'),title);
      for(const el of b.querySelectorAll('.leaf'))link(title,el);
    }
  };
  new ResizeObserver(draw).observe(map);draw();
  const review=document.getElementById('review');
  function select(key,scroll){
    const template=document.getElementById(key);if(!template?.content)return;
    review.replaceChildren(template.content.cloneNode(true));
    for(const b of document.querySelectorAll('[data-select]'))b.setAttribute('aria-pressed',String(b.dataset.select===key));
    api.setState({key});if(scroll){review.focus({preventScroll:true});review.scrollIntoView({block:'nearest'});}
  }
  if(document.getElementById('selected'))select('selected',true);
  else select(api.getState()?.key,false);
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.drill && b.closest('.today')){
      const menu=document.querySelector('[data-schedule]');
      menu.hidden=false;
      const later=menu.querySelector('#later');if(later)later.hidden=b.dataset.drill!=='yes';
      const again=menu.querySelector('#again');again.dataset.advance=String(b.dataset.drill==='yes' && !later);
    }
    if(['later','again'].includes(b.id)){
      const el=b.closest('[data-schedule]');
      api.postMessage({type:'schedule',key:el.dataset.schedule,at:Number(el.dataset.time),again:b.id==='again' && b.dataset.advance!=='true'});
    }
    if(b.dataset.select)select(b.dataset.select,true);
    if(b.dataset.forget)api.postMessage({type:'forget',key:b.dataset.forget,at:Number(b.dataset.at)});
    if(['back','clear'].includes(b.id))api.postMessage({type:b.id});
  });
  for(const box of document.querySelectorAll('input'))box.onchange=()=>api.postMessage({type:'pref',key:box.dataset.pref,value:box.checked});
  </script></body></html>`;
}

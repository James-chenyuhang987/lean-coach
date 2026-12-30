import { t } from '../i18n';

export const transitionStyles = `
#factsHead {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;margin-bottom:8px}
#phases {display:flex;gap:2px;background:var(--code);padding:2px;border-radius:6px}
#phases button {min-height:23px;font-size:.93em;color:var(--muted);padding:2px 7px}
#phases [aria-pressed=true] {background:var(--paper);color:var(--accent);font-weight:600;box-shadow:0 1px 4px var(--edge)}
#transition {display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
#transition .caption {color:var(--muted);font-size:.94em}
#transition .caption code {margin-left:7px;font-weight:600}
#transition .delta {display:grid;grid-template-columns:minmax(0,1fr) 16px minmax(0,1fr);gap:6px;align-items:center;margin-top:4px}
#transition .delta code {padding:7px 10px;background:var(--code);border-radius:4px}
#transition .delta code:last-child {background:var(--tint)}
#transition .arrow {text-align:center;color:var(--muted);font-size:1.14em}
#transition mark {background:var(--bad-bg);color:inherit;border-bottom:2px solid var(--danger);font-weight:600}
#transition code:last-child mark {background:var(--good-bg);border-color:var(--accent);color:var(--accent)}
#transition .goal {display:block;color:var(--accent);padding:2px 0}
#transition .context-line {display:flex;gap:5px 10px;align-items:baseline;flex-wrap:wrap}
#transition .hypothesis {display:block;min-width:0;padding:3px 0;text-align:left}
#transition .hypothesis.link {color:var(--accent);text-decoration:underline;text-underline-offset:3px}
#transition .branches {border-left:2px solid var(--edge);padding-left:10px;margin:4px 0}
#transition .complete {color:var(--accent);font-weight:500}
#factList:not(:empty) {margin-top:7px}
@media(max-width:335px) {
  #transition .delta {grid-template-columns:minmax(0,1fr);gap:1px}
  #transition .arrow {transform:rotate(90deg);justify-self:center;line-height:1.1}
  #phases button {padding-inline:4px}
}
`;

export function transitionContent() {
  return `<div id="factsHead"><h2 id="factsTitle"></h2>
    <div id="phases" role="group" aria-label="${t('对照证明步骤','Compare proof states')}" hidden>
      <button id="delta" class="quiet" aria-controls="transition">${t('变化','Changes')}</button>
      <button id="before" class="quiet" aria-controls="transition">${t('执行前','Before')}</button>
      <button id="after" class="quiet" aria-controls="transition">${t('执行后','After')}</button>
    </div>
  </div>
  <div id="transition" aria-live="polite" hidden></div>`;
}

export function transitionScript() {
  const labels={
    title:t('这一步','This step'),details:t('Lean 信息','Lean details'),goal:t('目标','Goal'),
    changed:t('改写条件','Changed hypothesis'),added:t('新增条件','Added'),removed:t('移除条件','Removed'),
    same:t('目标未变','Same goal'),completed:t('这一步的目标已完成','No goals left in this step'),
    next:t('当前目标已完成，接下来要证明','Current goal closed. Next goal'),
    split:t('拆成的小目标','Subgoals'),remaining:t('剩余目标','Remaining goals'),
    lookup:t('点条件，在 Loogle Search 中查找。','Select a hypothesis to look it up in Loogle Search.'),
    search:t('在 Loogle Search 中查找','Look up in Loogle Search')
  };
  return `
const proofWords=${JSON.stringify(labels)};
let transition;
const phases=['delta','before','after'];
const stateContent=el('transition');
function caption(label,name){
  const p=text('p',label);p.className='caption';
  if(name)p.append(text('code',name));
  return p;
}
function goalLine(type){
  const line=text('code','⊢ '+type);line.className='goal';return line;
}
function labeled(label,node){
  const row=text('div','');row.className='context-line';
  row.append(caption(label),node);return row;
}
// Mark only the differing span. Work on Unicode code points so a highlight
// cannot split a surrogate pair in a Lean identifier.
function changedLine(label,from,to,name){
  const block=text('div','');
  const row=text('div','');row.className='delta';
  const a=Array.from(from),b=Array.from(to);
  let left=0,right=0;
  const bound=Math.min(a.length,b.length);
  while(left<bound&&a[left]===b[left])left++;
  while(right<bound-left&&a[a.length-right-1]===b[b.length-right-1])right++;
  const side=chars=>{
    const code=text('code','');
    const end=chars.length-right;
    if(left)code.append(text('span',chars.slice(0,left).join('')));
    if(left<end)code.append(text('mark',chars.slice(left,end).join('')));
    if(right)code.append(text('span',chars.slice(end).join('')));
    return code;
  };
  const arrow=text('span','→');arrow.className='arrow';
  row.append(side(a),arrow,side(b));
  block.append(caption(label,name),row);return block;
}
function showGoals(goals,allowLookup){
  const group=text('div','');
  goals.forEach((g,i)=>{
    const block=text('div','');
    if(goals.length>1){
      block.className='branches';
      block.append(caption(proofWords.goal+' '+(i+1)));
    }
    block.append(goalLine(g.type));
    const lookup=new Set(allowLookup&&i===0?transition.lookup:[]);
    if(lookup.size)block.append(caption(proofWords.lookup));
    for(const h of g.hypotheses){
      const code=text('code',h.name+' : '+h.type+(h.value===undefined?'':' := '+h.value));
      if(lookup.has(h.name)){
        const id=readingId;
        const btn=makeButton('','hypothesis link',()=>{
          if(id!==readingId)return;
          select('search');
          fill(h.name);
        });
        btn.title=proofWords.search+' · '+h.name;
        btn.append(code);block.append(btn);
      }else{
        code.className='hypothesis';block.append(code);
      }
    }
    group.append(block);
  });
  return group;
}
function showPhase(phase){
  const s=transition,w=proofWords;
  stateContent.replaceChildren();
  stateContent.hidden=el('phases').hidden=!s;
  el('factsTitle').textContent=s?w.title:w.details;
  if(!s)return;
  for(const name of phases)el(name).setAttribute('aria-pressed',String(phase===name));
  const current=s.before[0],next=s.after[0];
  if(phase==='before'||(phase==='after'&&s.after.length)){
    stateContent.append(showGoals(s[phase],phase==='before'));
  }else if(s.kind==='closed'||s.kind==='next'){
    if(phase==='delta')stateContent.append(...(next?[current]:s.before).map(g=>goalLine(g.type)));
    const note=text('p',next?w.next:w.completed);note.className='complete';
    stateContent.append(note);
    if(next)stateContent.append(goalLine(next.type));
  }else if(s.kind==='single'){
    for(const h of s.changes){
      if(h.before===undefined||h.after===undefined){
        stateContent.append(labeled(h.before===undefined?w.added:w.removed,text('code',h.name+' : '+(h.after??h.before))));
      }else stateContent.append(changedLine(w.changed,h.before,h.after,h.name));
    }
    stateContent.append(current.type===next.type ? labeled(w.same,goalLine(current.type)) :
      changedLine(w.goal,'⊢ '+current.type,'⊢ '+next.type));
  }else{
    if(s.kind==='split')stateContent.append(labeled(w.goal,goalLine(current.type)));
    else stateContent.append(...s.before.map(g=>goalLine(g.type)));
    const goals=s.after.slice(0,s.count??s.after.length);
    const block=text('div','');block.className='branches';
    goals.forEach((g,i)=>block.append(labeled(String(i+1),goalLine(g.type))));
    stateContent.append(caption(s.kind==='split'?w.split:w.remaining),block);
  }
}
for(const phase of phases)el(phase).addEventListener('click',()=>showPhase(phase));
`;
}

import { t } from '../i18n';

export const searchStyles = `
#search .strip { display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; gap:4px 8px }
#search .entry { display:flex; gap:6px; align-items:stretch; margin-top:12px }
#search input[type=search],#search select {
  background:var(--vscode-input-background,var(--code)); color:var(--vscode-input-foreground,var(--ink));
  font:inherit; min-width:0; width:100%; border:1px solid var(--reply); border-radius:3px; padding:6px 7px;
}
#search select {font-family:var(--mono)}
#search .entry button {flex:none}
#search .query-tools {margin:4px 0 9px; font-size:.93em; color:var(--muted)}
#search label {display:flex; align-items:center; gap:4px}
#search label input {margin:0; accent-color:var(--primary)}
#search #goal {border-left:2px solid var(--brand);padding:4px 9px;background:var(--code);margin:3px 0 4px}
#search .mini {font-size:.93em;padding:2px 4px}
#search #patterns {margin:4px 0 10px}
#search #patterns button,#search #conditions button {font-family:var(--mono);text-align:left;white-space:pre-wrap}
#search .message:not(:empty){margin:6px 0 9px}
#matches article {display:grid; grid-template-columns:minmax(0,1fr);gap:6px;padding:12px 0;border-top:1px solid var(--edge)}
#matches .name {font-weight:600;color:var(--brand)}
#matches .trial {display:flex;gap:5px;flex-wrap:wrap;align-items:center}
#matches .trial code {min-width:0;flex:1 1 auto;background:var(--code);padding:5px 7px}
#matches .trial select {width:auto;flex:1 1 140px}
#matches .verdict {white-space:pre-wrap;background:var(--code);padding:7px 9px;border-left:2px solid var(--muted)}
#matches .closed,#matches .progress {border-color:var(--ok);background:var(--good-bg)}
#matches .rejected {border-color:var(--danger)}
#matches .why {font-size:.97em}
#matches .other:not(:empty) {display:grid; gap:5px; margin-top:2px}
#matches .other:empty {display:none}
#matches .signature {color:var(--muted);white-space:pre-wrap}
#matches .extra {font-size:.94em}
#search #listHead {margin:10px 0 5px}
#search #more {margin:6px 0}
#search #noMatches {margin-top:7px}
@media(max-width:290px) { #search .entry {flex-wrap:wrap} }
`;

export function searchContent() {
  return `
  <div id="context">
    <div class="strip"><h2>${t('当前目标','Current goal')}</h2>
      <button class="link mini" id="useGoal">${t('用目标填入查询','Use goal as query')}</button></div>
    <pre id="goal"></pre>
    <details id="given"><summary id="givenLabel"></summary><div id="conditions" class="actions"></div></details>
  </div>
  <p id="noGoal" class="muted"></p>
  <div class="entry">
    <input id="query" type="search" maxlength="512" autocomplete="off" spellcheck="false"
      aria-label="${t('按名称、用途或模式查引理','Search by name, purpose or pattern')}"
      placeholder="${t('名称、用途或模式','Name, purpose or pattern')}">
    <button id="find">${t('查 Loogle','Run Loogle')}</button>
    <button id="stop" class="secondary" hidden>${t('取消','Cancel')}</button>
  </div>
  <div class="strip query-tools">
    <label><input id="stdOnly" type="checkbox" checked>${t('仅查标准库','Standard library only')}</label>
    <button id="helpQuery" class="link mini" aria-expanded="false" aria-controls="patterns">${t('查询示例','Examples')}</button>
    <button id="resetQuery" class="quiet mini">${t('清空','Clear')}</button>
  </div>
  <p class="muted message" id="indexNote" hidden>${t('项目有 Mathlib 时将检索完整库。首次建索引可能需要几分钟和超过 10 GB 内存。','Uses the full Mathlib index when available. Building it can take minutes and over 10 GB of memory.')}</p>
  <div id="patterns" hidden>
    <p class="muted">${t('输入时在本地匹配。按回车或点「查 Loogle」检索本机索引。逗号组合多个条件。','Type for local matches. Press Enter to query the local Loogle index. Combine filters with commas.')}</p>
    <div id="examples"></div>
  </div>
  <div id="notice" role="status" class="message muted"></div>
  <div id="suggestions" class="actions"></div>
  <div class="strip" id="listHead">
    <h2 id="listTitle">${t('本地速查','Local lookup')}</h2>
    <button class="secondary" id="compare" hidden></button>
  </div>
  <p id="availability" class="muted message" role="status"></p>
  <div id="matches"></div>
  <p class="muted" id="noMatches" hidden></p>
  <button id="more" class="secondary" hidden>${t('更多结果','Show more')}</button>`;
}

// Render only plain text from queries, Lean and Loogle. Trial and copy
// requests refer to a particular host-issued result list and action index.
export function searchScript(){
  const words={
    local:t('当前条件','Local hypothesis'),project:t('当前项目','In scope'),
    catalog:t('内置词库','Built-in'),loogle:'Loogle',
    loading:t('正在读取光标处的 Lean 目标…','Reading the Lean goal at the cursor…'),
    noGoal:t('把光标移到证明步骤上，即可按目标推荐并试写。','Move to a proof step for recommendations and trials.'),
    stdSearching:t('正在查询标准库…','Searching the standard library…'),
    given:t('已有条件','Hypotheses'),finding:t('正在查本机索引。首次加载 Mathlib 可能需要几分钟。','Searching locally. The first Mathlib index may take several minutes.'),
    checking:t('正在用本机 Lean 比较写法…','Checking steps with Lean…'),resolving:t('正在核对当前项目中的类型…','Resolving types in this project…'),
    scope:t('试写只检查当前步骤，不会修改源文件。','Trials check this step only. Your file stays unchanged.'),
    none:t('本地没有匹配结果。可尝试完整名称或用 Loogle 查模式。','No local match. Try a full name or run a Loogle pattern.'),
    empty:t('暂时没有适合这一步的推荐。可输入名称或按目标查询。','No suggestions for this step. Try a name or a goal query.'),
    start:t('试试输入「加法交换律」或 Nat.add_comm。','Try “commutative addition” or Nat.add_comm.'),
    compare:t('比较 ','Compare '),count:t(' 种写法',' steps'),remaining:t('可能还缺','May still need'),
    results:t('搜索结果','Results'),recommended:t('按目标推荐','For this goal'),lookup:t('本地速查','Local lookup'),
    try:t('试一步','Try step'),copy:t('复制','Copy'),copied:t('已复制','Copied'),options:t('选择试写方式','Choose a step'),
    docs:t('出处与说明','Module and documentation'),
    examples:[['"add_comm"',t('名称片段','Name fragment')],['Nat.succ',t('常量','Constant')],['_ + 0',t('子表达式','Subexpression')],['⊢ ?a + ?b = ?b + ?a',t('结论','Conclusion')],['"ne_of_lt", ⊢ _ ≠ _',t('组合','Combined')]]
  };
  return `
const words=${JSON.stringify(words)};
let board, pendingInput;
const input=el('query');
const chosen=new Map();
function makeButton(label,style,click){
  const btn=text('button',label);
  btn.className=style;
  btn.type='button';
  btn.addEventListener('click',click);
  return btn;
}
function request(type,extra={}){
  if(board)api.postMessage({type,id:board.id,...extra});
}
function changeQuery(value,find=false){
  value=value.slice(0,512);
  if(input.value!==value)input.value=value;
  pendingInput={query:value,stdOnly:el('stdOnly').checked};
  api.postMessage({type:find?'loogleFind':'loogleQuery',...pendingInput});
}
function fill(value){
  changeQuery(value);
  input.focus();
}
el('useGoal').addEventListener('click',()=>{if(board?.pattern)fill(board.pattern)});
el('resetQuery').addEventListener('click',()=>fill(''));
el('stdOnly').addEventListener('change',()=>changeQuery(input.value));
el('helpQuery').addEventListener('click',()=>{
  el('patterns').hidden=!el('patterns').hidden;
  el('helpQuery').setAttribute('aria-expanded',String(!el('patterns').hidden));
});
el('examples').replaceChildren(...words.examples.map(([q,label])=>{
  const row=text('div','');
  row.className='strip';
  row.append(text('span',label),makeButton(q,'link',()=>fill(q)));
  return row;
}));
input.addEventListener('input',e=>{if(!e.isComposing)changeQuery(input.value)});
input.addEventListener('compositionend',()=>changeQuery(input.value));
input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();changeQuery(input.value,true)}
});
el('find').addEventListener('click',()=>changeQuery(input.value,true));
el('stop').addEventListener('click',()=>request('loogleCancel'));
el('more').addEventListener('click',()=>request('loogleMore'));
el('compare').addEventListener('click',()=>{chosen.clear();request('loogleCompare')});
function matchRow(row,index){
  const item=text('article','');
  const head=text('div','');head.className='strip';
  const name=text('code',row.name);name.className='name';
  const origin=text('span',words[row.source]);origin.className='muted';
  head.append(name,origin);item.append(head);
  if(row.type){
    const ty=text('code',row.type);ty.className='signature';item.append(ty);
  }
  if(row.purpose&&row.purpose!==origin.textContent&&row.purpose!==row.type)item.append(text('p',row.purpose));
  const line=text('p',row.unavailable||row.reason);line.className=row.unavailable?'muted':'why';item.append(line);
  if(row.module||row.doc){
    const extra=text('details','');extra.className='extra';extra.append(text('summary',words.docs));
    if(row.module)extra.append(text('code',row.module));
    if(row.doc)extra.append(text('p',row.doc));
    item.append(extra);
  }
  if(!row.trials.length)return item;
  const pending=text('p','');pending.className='muted';item.append(pending);
  const trial=text('div','');trial.className='trial';
  let action=Math.max(0,row.trials.indexOf(chosen.get(row.name)));
  const verdict=text('div','');verdict.setAttribute('role','status');
  const other=text('div','');other.className='other';
  const tryButton=makeButton(words.try,'secondary',()=>request('loogleTrial',{row:index,action}));
  const copy=makeButton(words.copy,'link mini',()=>request('loogleCopy',{row:index,action}));
  tryButton.disabled=board.checking||board.resolving;
  const show=()=>{
    const result=row.checks[action];
    line.textContent=action===0?row.reason:row.readings[action];
    pending.hidden=action!==0||!!result||!row.missing.length;
    pending.textContent=words.remaining+'　'+row.missing.join(', ');
    verdict.hidden=!result;
    verdict.className='verdict '+(result?.status||'');
    verdict.textContent=result?.lines.join(String.fromCharCode(10))||'';
    other.replaceChildren();
    row.checks.forEach((check,i)=>{
      if(!check||i===action)return;
      const note=text('div',check.lines.join(String.fromCharCode(10)));
      note.className='verdict '+check.status;
      other.append(text('code',row.trials[i]),note);
    });
    copy.textContent=board.copied===row.trials[action]?words.copied:words.copy;
  };
  if(row.trials.length>1){
    const options=text('select','');
    options.setAttribute('aria-label',words.options+' · '+row.name);
    row.trials.forEach((code,i)=>{
      const option=text('option',code);option.value=String(i);options.append(option);
    });
    options.value=String(action);
    options.addEventListener('change',()=>{
      action=Number(options.value);chosen.set(row.name,row.trials[action]);show();
    });
    trial.append(options);
  }else trial.append(text('code',row.trials[0]));
  trial.append(tryButton,copy);item.append(trial,verdict,other);show();
  return item;
}
function renderSearch(data){
  if(pendingInput&&(pendingInput.query!==data.query||pendingInput.stdOnly!==data.stdOnly))return;
  pendingInput=undefined;
  if(board?.target!==data.target||board?.query!==data.query)chosen.clear();
  board=data;
  if(input.value!==data.query)input.value=data.query;
  el('stdOnly').checked=data.stdOnly;
  el('indexNote').hidden=data.stdOnly;
  el('find').disabled=!data.query.trim();
  el('find').hidden=data.finding;
  el('stop').hidden=!data.finding;
  el('resetQuery').disabled=!data.query;
  el('context').hidden=!data.target;
  el('noGoal').hidden=!!data.target;
  el('noGoal').textContent=data.waiting?words.loading:words.noGoal;
  el('goal').textContent=data.target?'⊢ '+data.target:'';
  el('useGoal').hidden=!data.pattern;
  el('given').hidden=!data.hypotheses.length;
  el('givenLabel').textContent=words.given+' · '+data.hypotheses.length;
  el('conditions').replaceChildren(...data.hypotheses.map(h=>makeButton(h.name+' : '+h.type,'secondary',()=>fill(h.name))));
  el('notice').textContent=data.finding?(data.stdOnly?words.stdSearching:words.finding):data.notice||'';
  el('suggestions').replaceChildren(...(data.suggestions||[]).map(s=>makeButton(s,'link',()=>fill(s))));
  el('listTitle').textContent=data.query.trim()?words.results:data.target?words.recommended:words.lookup;
  el('more').hidden=!data.more;
  el('compare').hidden=data.compare<2;
  el('compare').disabled=data.checking||data.resolving;
  el('compare').textContent=words.compare+data.compare+words.count;
  el('availability').textContent=data.checking?words.checking:data.resolving?words.resolving:data.target&&data.rows.length?words.scope:'';
  el('matches').replaceChildren(...data.rows.map(matchRow));
  el('noMatches').hidden=!!data.rows.length||data.waiting||data.resolving;
  el('noMatches').textContent=data.query.trim()?words.none:data.target?words.empty:words.start;
}
`;
}

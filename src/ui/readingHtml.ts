import { locale, t } from '../i18n';
import { icon, logo } from './markup';
import { styles } from './styles';
import { searchStyles, searchContent, searchScript } from './loogleHtml';
import { transitionStyles, transitionContent, transitionScript } from './readingTransitionHtml';

// These names stay in English in both locales. Each tab owns a third of the
// ruler, so the middle tick is always aligned with its label, even on resize.
const tabs = [
  ['search', 'Loogle Search'],
  ['proof', 'Code Reasoning'],
  ['origin', 'Lean Kernel']
] as const;

export function readingHtml(nonce: string): string {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(nonce)) throw new Error('Invalid webview nonce');
  const language = t('切换语言 · English', 'Switch language · 中文');
  const kernelTip = t('查看光标所在的整篇证明', 'Explore the proof at the cursor');
  const previous = t('上一步','Previous step');
  const next = t('下一步','Next step');
  const proofs = t('切换证明','Choose proof');
  const buttons = tabs.map(([key, label]) => `
    <button id="tab-${key}" role="tab" aria-controls="${key}" aria-selected="${key === 'proof'}"
      lang="en" tabindex="${key === 'proof' ? 0 : -1}">
      <span class="ticks" aria-hidden="true">${'<i></i>'.repeat(7)}</span>${key === 'origin' ? '<span class="kernel-light" aria-hidden="true">💡</span>' : ''}${label}
    </button>`).join('');
  return `<!DOCTYPE html>
<html lang="${locale()}"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>Lean Coach · ${t('初学者','Beginner')}</title>
<style nonce="${nonce}">${styles}
body { --accent:#086b60; --tint:color-mix(in srgb,var(--accent) 7%,var(--paper)); --space:clamp(12px,4vw,20px) }
body.vscode-dark { --accent:#66d9c9 }
body:is(.vscode-high-contrast,.vscode-high-contrast-light) { --accent:var(--brand) }
.header-row { padding-block:8px; background:color-mix(in srgb,var(--ink) 4%,var(--paper)) }
.brand .logo { width:23px; height:23px; padding:3px; color:var(--paper); background:var(--accent); border-radius:6px }
#switchMode { color:var(--muted) }
.brand::after { content:''; order:1; height:14px; width:1px; margin-left:4px; background:var(--edge) }
#switchMode { order:2; margin-left:0 }
#views {
  --height:clamp(26px,9.5vw,46px); --slot:0; --pill:34px;
  position:sticky; top:0; z-index:2; background:var(--paper);
  display:grid; grid-template-columns:repeat(3,minmax(0,1fr));
  padding:clamp(10px,3.3vw,16px) 0 11px; border-bottom:1px solid var(--edge); touch-action:pan-y; user-select:none;
}
#views[data-slot="0"] { --slot:-1 }
#views[data-slot="2"] { --slot:1 }
#views::before {
  content:''; position:absolute; left:calc(100% / 3 + 2px); bottom:11px;
  width:calc(100% / 3 - 4px); height:var(--pill); box-sizing:border-box; border-radius:20px;
  border:1px solid var(--edge); background:var(--vscode-editorWidget-background,var(--paper));
  box-shadow:0 2px 14px color-mix(in srgb,var(--ink) 8%,transparent); pointer-events:none;
  transform:translateX(calc(var(--slot) * (100% + 4px)));
}
#views button {
  position:relative; display:block; min-width:0; padding:calc(var(--height) + 8px) 1px 0;
  color:var(--muted); background:none; border:none; outline-offset:-1px;
  font-size:min(1em,3.54vw); line-height:var(--pill); letter-spacing:-.15px; font-weight:500;
}
#views button:is(:hover,[data-peak]) { color:var(--ink) }
#views button[data-peak] { font-weight:600 }
#views .kernel-light {
  display:inline-block; margin-right:2px; font-size:clamp(11px,3.6vw,15px);
  line-height:1; vertical-align:-.1em; pointer-events:none;
}
.ticks { position:absolute; inset:0 0 auto; display:flex; justify-content:space-around; pointer-events:none }
.ticks i {
  width:clamp(2px,.72vw,4px); height:var(--height); background:var(--ink); opacity:.24;
  transform-origin:top; transform:scaleY(.23);
}
[data-peak] i:is(:nth-child(1),:nth-child(7)) { transform:scaleY(.38) }
[data-peak] i:is(:nth-child(2),:nth-child(6)) { transform:scaleY(.54) }
[data-peak] i:is(:nth-child(3),:nth-child(5)) { transform:scaleY(.77) }
[data-peak] i:nth-child(4) { transform:none; opacity:1 }
@media(prefers-reduced-motion:no-preference) {
  body:not(.vscode-reduce-motion) #views::before,
  body:not(.vscode-reduce-motion) .ticks i { transition:transform .2s cubic-bezier(.22,.75,.25,1),opacity .16s }
  body:not(.vscode-reduce-motion) #views[data-drag]::before { transition-duration:.09s }
}
@media(max-width:310px) {
  #views { --pill:38px }
  #views button { font-size:11px; line-height:1.3; height:calc(var(--height) + 8px + var(--pill)); padding-inline:5px }
  #views::before { border-radius:12px }
  .brand::after { display:none }
}
@media(max-height:400px){#views {position:relative;--height:22px}}
.reading { padding:12px var(--space) }
#navigation { display:flex; align-items:center; margin-bottom:8px; gap:1px; font-size:.94em }
#navigation button { padding:3px 5px; color:var(--muted) }
#navigation button:hover:enabled { color:var(--accent) }
#navigation #proofs { margin-right:auto; min-width:0; padding-left:0; justify-content:flex-start }
#proofs:disabled { opacity:1 }
#proofs:disabled svg { display:none }
#where { white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
#lineLabel { flex:none; white-space:nowrap }
#sequence { color:var(--accent); font-variant-numeric:tabular-nums; flex:none; padding:0 3px }
#previous svg { transform:rotate(90deg) }
#next svg { transform:rotate(-90deg) }
#summary { font-size:1.1em; font-weight:500; line-height:1.65; white-space:pre-wrap }
#parts { display:grid; gap:3px; margin-top:12px }
#parts button {
  display:grid; justify-content:stretch; gap:3px; text-align:left; min-width:0;
  padding:7px 9px; border-left:3px solid var(--edge); border-radius:0; color:var(--ink);
}
#parts button:is(:hover,[aria-current]) { border-left-color:var(--accent) }
#parts button[aria-current] { background:var(--tint) }
#parts button code { color:var(--accent) }
#parts button[aria-current] code { font-weight:600 }
.reading h2 { font-size:.95em }
#example { background:var(--code); margin-top:12px; padding:9px 11px; white-space:pre-wrap }
#kernel p { margin-bottom:10px; white-space:pre-wrap }
#kernel > p:first-child { font-size:1.2em; font-weight:600 }
#kernel .proof-status { padding:7px 9px; background:var(--code); border-left:2px solid var(--muted) }
#kernel .proof-status.warn { border-color:var(--danger) }
#kernel details { margin:0 0 0 9px; padding:0 0 12px 17px; border-left:1px solid var(--edge) }
#kernel details:last-child { border-left-color:transparent;padding-bottom:0 }
#kernel summary { display:flex;align-items:center;gap:8px;list-style:none;font-weight:600;position:relative }
#kernel summary::before { content:attr(data-stage);position:absolute;left:-27px;border:1px solid var(--edge);background:var(--paper);
  border-radius:50%;color:var(--accent);width:18px;height:18px;line-height:18px;text-align:center;font-size:.9em;transform:none;margin:0 }
#kernel summary::after { content:'›';color:var(--muted);font-size:1.25em;line-height:1.4;margin-left:auto }
#kernel details[open] summary::after { transform:rotate(90deg) }
#kernel details p { margin:5px 0 0;color:var(--muted) }
#kernel details code { display:block;padding:7px 9px;margin-top:5px;border-radius:4px;background:var(--code) }
#kernel details:nth-of-type(2) code { background:var(--tint);color:var(--accent) }
#kernel .references {display:flex;align-items:baseline;gap:2px 6px;flex-wrap:wrap;margin-top:6px;color:var(--muted)}
#kernel .references button {color:var(--accent);font-family:var(--mono);padding:2px 4px;text-decoration:underline;text-underline-offset:3px}
#facts { margin-top:15px; border-top:1px solid var(--edge); padding-top:10px }
#facts pre { padding:0; background:none }
${transitionStyles}
${searchStyles}
</style></head>
<body><main>
<header class="header-row">
  <div class="brand">${logo}Lean Coach<button id="switchMode" class="quiet" title="${t('切换模式','Switch mode')}">${t('初学者模式','Beginner')}${icon('down')}</button></div>
  <button id="language" class="quiet" title="${language}" aria-label="${language}">${t('EN','中')}</button>
</header>
<div id="views" role="tablist" aria-label="${t('学习视角','Learning views')}">${buttons}</div>
<div class="reading">
  <div id="navigation" hidden>
    <button class="quiet" id="proofs" title="${proofs}"><span id="where"></span><span id="lineLabel"></span>${icon('down')}</button>
    <span id="sequence" title="${t('本句中的步骤','Step within the statement')}" hidden></span>
    <button class="quiet" id="previous" title="${previous}" aria-label="${previous}">${icon('down')}</button>
    <button class="quiet" id="next" title="${next}" aria-label="${next}">${icon('down')}</button>
  </div>
  <section id="proof" role="tabpanel" aria-labelledby="tab-proof">
    <p id="summary" aria-live="polite">${t('将光标放在 Lean 语句上，查看这句话的含义。','Place the cursor on a Lean statement to read what it means.')}</p>
    <div id="parts" aria-label="${t('分段讲解','Statement parts')}"></div>
    <div id="example" hidden><h2>${t('例子','Example')}</h2><p id="exampleText"></p></div>
  </section>
  <section id="origin" role="tabpanel" aria-labelledby="tab-origin" hidden>
    <div id="kernel"></div>
    <p class="muted" id="noKernel">${t('将光标放在一条证明内，查看 Lean 如何检查它。','Place the cursor inside a proof to see how Lean checks it.')}</p>
  </section>
  <section id="search" role="tabpanel" aria-labelledby="tab-search" hidden>
    ${searchContent()}
  </section>
  <section id="facts" hidden>${transitionContent()}<div id="factList"></div></section>
</div></main>
<script nonce="${nonce}">
const api = acquireVsCodeApi();
const el = id => document.getElementById(id);
const views = ${JSON.stringify(tabs.map(([key]) => key))};
const ruler = el('views');
const buttons = views.map(view => el('tab-' + view));
const kernelTip = ${JSON.stringify(kernelTip)};
el('tab-origin').title = kernelTip;
let selected = 'proof';
let hasFacts = false;
let readingId, locationLabel;
let kernelLines=[], kernelPending=false, kernelOpen=[true,true,false];
for(const to of ['previous','next','proofs']){
  el(to).addEventListener('click',()=>{
    if(readingId&&!el(to).disabled)api.postMessage({type:'navigate',to,id:readingId});
  });
}
function preview(index) {
  ruler.setAttribute('data-slot',String(index));
  buttons.forEach((button, i) => button.toggleAttribute('data-peak', i === index));
}
function select(view, focus = false) {
  if (view && view !== selected) window.scrollTo?.(0,0);
  const wasSearch = selected === 'search';
  if (views.includes(view)) selected = view;
  if (wasSearch !== (selected === 'search')) api.postMessage({type:'search',open:selected==='search'});
  const index = views.indexOf(selected);
  preview(index);
  buttons.forEach((button, i) => {
    button.setAttribute('aria-selected', String(i === index));
    button.tabIndex = i === index ? 0 : -1;
    el(views[i]).hidden = i !== index;
  });
  el('facts').hidden = !hasFacts || selected === 'search';
  if(selected==='origin' && kernelPending){
    kernelPending=false;
    api.postMessage({type:'kernel',id:readingId});
  }
  if (focus) buttons[index].focus({preventScroll:true});
  // Never persist file contents or local identifiers in the webview state.
  if (api.getState()?.view !== selected) api.setState({view:selected});
}
el('switchMode').addEventListener('click', () => api.postMessage({type:'mode'}));
el('language').addEventListener('click', () => api.postMessage({type:'language'}));
let drag, suppressClick = false;
buttons.forEach((button, index) => {
  button.addEventListener('click', event => {
    if (!suppressClick || !event.detail) select(views[index], true);
    suppressClick = false;
  });
  button.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const n = views.length;
    const next = {ArrowLeft:(index+n-1)%n, ArrowRight:(index+1)%n, Home:0, End:n-1}[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    select(views[next], true);
  });
});
ruler.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary) return;
  suppressClick = false;
  drag = {id:event.pointerId, start:event.clientX};
  event.target.setPointerCapture(event.pointerId);
});
ruler.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId) return;
  if (!drag.view && Math.abs(event.clientX - drag.start) < 5) return;
  const rect = ruler.getBoundingClientRect();
  const slot = Math.floor((event.clientX - rect.left) / rect.width * views.length);
  const index = Math.max(0, Math.min(views.length - 1, slot));
  drag.view = views[index];
  ruler.toggleAttribute('data-drag',true);
  preview(index);
});
for (const name of ['pointerup','pointercancel','lostpointercapture']) {
  ruler.addEventListener(name, event => {
    if (!drag || drag.id !== event.pointerId) return;
    const commit = name === 'pointerup' && drag.view;
    drag = undefined;
    ruler.toggleAttribute('data-drag',false);
    if (commit) { suppressClick = true; select(commit, true); }
    else preview(views.indexOf(selected));
  });
}

// All text from Lean and the user's document is inserted as text, never markup.
function text(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
${searchScript()}
${transitionScript()}
const proofLabels=${JSON.stringify({
  loading:t('正在读取这篇证明的证明项…','Reading the proof term…'),
  error:t('这条声明有报错。修正后再查看证明项。','This declaration has errors. Fix them to inspect the proof term.'),
  admitted:t('证明或它的依赖中还有占位符，暂时无法确认完整性。','The proof or one of its dependencies uses a placeholder. Completeness is unresolved.'),
  unavailable:t('本机 Lean 暂时无法提供这篇证明的证明项。','Local Lean could not provide a proof term for this declaration.'),
  target:t('声明要求的类型','Required type'),term:t('Lean 构造的证明项','Proof term built by Lean'),
  match:t('类型与声明一致','The types match'),inferred:t('Lean 推断出的类型','Type inferred by Lean'),
  references:t('查用到的声明','Look up declarations'),lookup:t('在 Loogle Search 中查找','Look up in Loogle Search'),
  scope:t('这里沿用声明给出的参数。Lean 可以省略显示部分细节。','The term uses the parameters in the declaration. Lean may omit details when displaying it.'),
  long:t('证明项较长，已省略正文。','The proof term is too long to display.'),
  check:t('内核核对证明项的类型与声明的要求。即使写法不同，只要两边按定义计算后相等，也能匹配。','The kernel checks the term’s type against the declaration. Different expressions can match when they are definitionally equal.')
})};
function renderKernel(result){
  const container=el('kernel'),w=proofLabels;
  container.replaceChildren(...kernelLines.slice(0,2).map(line=>text('p',line)));
  if(result?.status!=='matched'){
    if(result){
      const note=text('p',w[result.status]||w.unavailable);
      note.className='proof-status'+(['admitted','error'].includes(result.status)?' warn':'');
      container.append(note);
    }
    container.append(...kernelLines.slice(2).map(line=>text('p',line)));
    return;
  }
  function stage(n,label,code,lines){
    const item=text('details',''), heading=text('summary',label);
    heading.setAttribute('data-stage',String(n));
    item.open=kernelOpen[n-1];
    const id=readingId;
    item.addEventListener('toggle',()=>{if(id===readingId)kernelOpen[n-1]=item.open});
    item.append(heading);
    if(code)item.append(text('code',code));
    for(const line of lines)if(line)item.append(text('p',line));
    container.append(item);
    return item;
  }
  stage(1,w.target,result.expected,[kernelLines[2],...kernelLines.slice(4)]);
  const body=stage(2,w.term,result.term,[kernelLines[3],result.term?w.scope:w.long]);
  if(result.references?.length){
    const row=text('div','');row.className='references';
    row.append(text('span',w.references));
    const id=readingId;
    for(const name of result.references){
      const button=makeButton(name,'link',()=>{
        if(id!==readingId)return;
        select('search');fill(name);
      });
      button.title=w.lookup+' · '+name;row.append(button);
    }
    body.append(row);
  }
  stage(3,w.match,w.inferred+'  ·  '+result.actual,[w.check]);
}
window.addEventListener('message', ({data}) => {
  if (data?.type === 'loogle') { renderSearch(data); return; }
  if (data?.type === 'kernel') {
    if(data.id===readingId && kernelLines.length)renderKernel(data.proof);
    return;
  }
  if (data?.type !== 'read') return;
  const sequence=data.navigation?.sequence;
  const stepLabel=data.location+'#'+(sequence?.index??0);
  if (locationLabel!==stepLabel) window.scrollTo?.(0,0);
  locationLabel=stepLabel;
  el('sequence').hidden=!sequence;
  el('sequence').textContent=sequence?sequence.index+' / '+sequence.total:'';
  readingId=data.id;
  el('navigation').hidden=!data.location;
  const split=data.location.lastIndexOf(' · ');
  el('where').textContent=split<0?data.location:data.location.slice(0,split);
  el('lineLabel').textContent=split<0?'':data.location.slice(split+1);
  el('proofs').title=data.location+' · '+${JSON.stringify(proofs)};
  for(const to of ['previous','next','proofs'])el(to).disabled=!data.navigation?.[to];
  el('summary').textContent = data.summary;
  const parts = data.parts.length === 1 && data.parts[0].text === data.summary ? [] : data.parts;
  el('parts').replaceChildren(...parts.map((part, index) => {
    const button = document.createElement('button');
    button.className = 'quiet';
    button.title = '${t('定位到这段代码','Go to this part')}';
    if (index === data.activePart) button.setAttribute('aria-current','step');
    button.append(text('code',part.code),text('span',part.text));
    button.disabled = typeof data.id !== 'string';
    button.addEventListener('click', () => api.postMessage({type:'part',index,id:data.id}));
    return button;
  }));
  el('example').hidden = !data.example;
  el('exampleText').textContent = data.example || '';
  if(kernelLines[0]!==data.kernel[0])kernelOpen=[true,true,false];
  kernelLines=data.kernel;
  kernelPending=!!(data.inspectProof && data.id && kernelLines.length);
  renderKernel(kernelPending?{status:'loading'}:undefined);
  el('noKernel').hidden = data.kernel.length > 0;
  el('tab-origin').title = data.kernel.length ? kernelTip + ' · ' + data.kernel[0] : kernelTip;
  transition=data.transition;
  showPhase('delta');
  hasFacts = !!transition || data.facts.length > 0;
  el('factList').replaceChildren(...data.facts.map(line => text('pre',line)));
  select(data.view);
});
if (views.includes(api.getState()?.view)) selected=api.getState().view;
select(selected);
api.postMessage({type:'ready',search:selected==='search'});
</script></body></html>`;
}

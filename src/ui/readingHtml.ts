import { locale, t } from '../i18n';
import { icon, logo } from './markup';
import { styles } from './styles';
import { searchStyles, searchContent, searchScript } from './loogleHtml';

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
#views {
  --height:clamp(29px,9vw,42px);
  position:relative; display:grid; grid-template-columns:repeat(3,minmax(0,1fr));
  padding:10px 0; border-bottom:1px solid var(--edge); touch-action:pan-y; user-select:none;
}
#views button {
  position:relative; display:block; min-width:0; padding:calc(var(--height) + 6px) 1px 0;
  color:var(--muted); background:none; border:none; outline-offset:-1px;
  font-size:min(1em,3.55vw); line-height:30px; letter-spacing:-.12px;
}
#views button:is(:hover,[data-peak]) { color:var(--ink) }
#views button[data-peak] { font-weight:600 }
#views .kernel-light {
  display:inline-block; margin-right:2px; font-size:clamp(14px,4.6vw,19px);
  line-height:1; vertical-align:-.1em; pointer-events:none;
}
#views button[data-peak]::after {
  content:''; position:absolute; inset:auto 2px 0; height:28px; border-radius:18px;
  border:1px solid var(--edge); box-shadow:0 2px 9px var(--vscode-widget-shadow,transparent);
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
  body:not(.vscode-reduce-motion) .ticks i { transition:transform .16s ease-out,opacity .16s }
}
@media(max-width:270px) {
  #views button { font-size:11px; line-height:1.3; padding-top:calc(var(--height) + 10px) }
  #views button[data-peak]::after { border-radius:5px; height:32px }
}
.reading { padding:8px var(--space) }
#where { margin-bottom:10px }
#summary { font-size:1.06em; font-weight:500; line-height:1.65; white-space:pre-wrap }
#parts { display:grid; gap:3px; margin-top:12px }
#parts button {
  display:grid; justify-content:stretch; gap:3px; text-align:left; min-width:0;
  padding:7px 9px; border-left:3px solid var(--edge); border-radius:0; color:var(--ink);
}
#parts button[aria-current] { background:var(--soft); border-left-color:var(--brand) }
#parts button[aria-current] code { color:var(--brand); font-weight:600 }
.reading h2 { font-size:.95em }
#example { background:var(--code); margin-top:12px; padding:9px 11px; white-space:pre-wrap }
#kernel p { margin-bottom:10px; white-space:pre-wrap }
#facts { margin-top:15px; border-top:1px solid var(--edge); padding-top:10px }
#facts pre { padding:0; background:none }
${searchStyles}
</style></head>
<body><main>
<header class="header-row">
  <div class="brand">${logo}Lean Coach<button id="switchMode" class="quiet" title="${t('切换模式','Switch mode')}">${t('初学者','Beginner')}${icon('down')}</button></div>
  <button id="language" class="quiet" title="${language}" aria-label="${language}">${t('EN','中')}</button>
</header>
<div id="views" role="tablist" aria-label="${t('学习视角','Learning views')}">${buttons}</div>
<div class="reading">
  <p class="muted" id="where"></p>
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
  <section id="facts" hidden><h2>${t('Lean 信息','Lean details')}</h2><div id="factList"></div></section>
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
function preview(index) {
  buttons.forEach((button, i) => button.toggleAttribute('data-peak', i === index));
}
function select(view, focus = false) {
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
  preview(index);
});
for (const name of ['pointerup','pointercancel','lostpointercapture']) {
  ruler.addEventListener(name, event => {
    if (!drag || drag.id !== event.pointerId) return;
    const commit = name === 'pointerup' && drag.view;
    drag = undefined;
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
window.addEventListener('message', ({data}) => {
  if (data?.type === 'loogle') { renderSearch(data); return; }
  if (data?.type !== 'read') return;
  el('where').textContent = data.location;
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
  el('kernel').replaceChildren(...data.kernel.map(line => text('p',line)));
  el('noKernel').hidden = data.kernel.length > 0;
  el('tab-origin').title = data.kernel.length ? kernelTip + ' · ' + data.kernel[0] : kernelTip;
  hasFacts = data.facts.length > 0;
  el('factList').replaceChildren(...data.facts.map(line => text('pre',line)));
  select(data.view);
});
if (views.includes(api.getState()?.view)) selected=api.getState().view;
select(selected);
api.postMessage({type:'ready',search:selected==='search'});
</script></body></html>`;
}

// Use Webview theme tokens so an open panel follows live VS Code theme changes.
export const styles = `
:root {
  --space:clamp(12px,4vw,22px);
  --mono:var(--vscode-editor-font-family, "SFMono-Regular", Menlo, monospace);
}
body {
  color-scheme:light;
  --paper:var(--vscode-editor-background,#fff);
  --ink:var(--vscode-foreground,#3b3b3b);
  --muted:var(--vscode-descriptionForeground,#626262);
  --brand:var(--vscode-textLink-foreground,#005fb8);
  --primary:var(--vscode-button-background,#005fb8);
  --on-brand:var(--vscode-button-foreground,#fff);
  --hover:var(--vscode-button-hoverBackground,#0258a8);
  --edge:var(--vscode-panel-border,color-mix(in srgb,var(--ink) 16%,transparent));
  --soft:var(--vscode-toolbar-hoverBackground,color-mix(in srgb,var(--ink) 8%,transparent));
  --reply:var(--vscode-input-border,var(--edge));
  --code:var(--vscode-textCodeBlock-background,color-mix(in srgb,var(--ink) 5%,var(--paper)));
  --tile:var(--paper);
  --ok:var(--vscode-testing-iconPassed,#19733b);
  --danger:var(--vscode-errorForeground,#b42322);
  --good-bg:var(--vscode-diffEditor-insertedLineBackground,color-mix(in srgb,var(--ok) 10%,transparent));
  --bad-bg:var(--vscode-diffEditor-removedLineBackground,color-mix(in srgb,var(--danger) 9%,transparent));
  --mark:var(--vscode-editor-findMatchHighlightBackground,var(--soft));
  margin:0; padding:0; background:var(--paper); color:var(--ink);
  font-family:var(--vscode-font-family,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif);
  font-size:var(--vscode-font-size,13px); font-weight:var(--vscode-font-weight,400);
  line-height:1.55; overflow-wrap:anywhere;
}
body:is(.vscode-dark,.vscode-high-contrast) {
  color-scheme:dark;
  --paper:var(--vscode-editor-background,#1f1f1f);
  --ink:var(--vscode-foreground,#ccc);
  --muted:var(--vscode-descriptionForeground,#a4a4a4);
  --brand:var(--vscode-textLink-foreground,#4daafc);
  --primary:var(--vscode-button-background,#0078d4);
  --hover:var(--vscode-button-hoverBackground,#026ec1);
  --danger:var(--vscode-errorForeground,#f48771);
  --ok:var(--vscode-testing-iconPassed,#73c991);
}
body:is(.vscode-high-contrast,.vscode-high-contrast-light) {
  --edge:var(--vscode-contrastBorder,var(--ink)); --reply:var(--edge);
  --muted:var(--ink); --ok:var(--ink); --danger:var(--ink);
  --good-bg:transparent; --bad-bg:transparent;
}
* { box-sizing:border-box }
[hidden] { display:none !important }
main { max-width:840px; margin:auto; padding-bottom:24px }
h1,h2,h3,p,pre { margin:0 }
h1,h2,h3 { font-weight:600; line-height:1.45 }
h1 { font-size:1.16em }
h2 { font-size:1.05em }
h3 { font-size:1em }
button,textarea { font:inherit; color:inherit }
button,summary { cursor:pointer }
button {
  display:inline-flex; justify-content:center; align-items:center; gap:5px;
  border-radius:3px; padding:4px 11px; min-height:26px; line-height:1.4;
  border:1px solid var(--vscode-button-border,var(--vscode-contrastBorder,transparent));
  color:var(--on-brand); background:var(--primary); max-width:100%;
}
button:hover:enabled { background:var(--hover) }
button:disabled { opacity:.58; cursor:default }
button.secondary,button.reply,button.tile {
  background:var(--vscode-button-secondaryBackground,var(--code));
  color:var(--vscode-button-secondaryForeground,var(--ink));
}
button.quiet,button.link { background:transparent; border-color:var(--vscode-contrastBorder,transparent); color:var(--ink); padding:3px 6px }
button.link { color:var(--brand) }
button:is(.link,.quiet,.slot):hover:enabled { background:var(--soft) }
button:is(.reply,.secondary,.tile):hover:enabled { background:var(--vscode-button-secondaryHoverBackground,var(--soft)) }
button.reply[aria-pressed="true"] { background:var(--primary); color:var(--on-brand); border-color:var(--primary) }
:focus-visible { outline:1px solid var(--vscode-focusBorder,var(--brand)); outline-offset:2px }
button[data-answer=right][aria-pressed=true]::before { content:"✓" }
button.reply[aria-pressed=true]:not([data-answer=right]) { background:var(--soft); color:var(--ink); border-color:var(--brand) }
code,pre,#trial-code {
  font-family:var(--mono); font-size:var(--vscode-editor-font-size,13px);
  font-weight:var(--vscode-editor-font-weight,400); color:var(--vscode-editor-foreground,var(--ink));
  white-space:pre-wrap; overflow-wrap:anywhere; word-break:normal; tab-size:2;
}
button code { color:inherit }
pre { max-width:100%; padding:8px 10px; border-radius:2px; background:var(--code); margin:8px 0 }
.caption,.muted,.model-note,.interaction-note,.story-model,.brand-note { color:var(--muted); font-size:.93em }
.sr { position:absolute; height:1px; width:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.header-row,.proof-strip,.practice-top,.actions,.brand,.replies,.bank,.story-model,.assembled,.word-map>div,.location,.apply-row {
  display:flex; align-items:center; flex-wrap:wrap; gap:8px; min-width:0;
}
.header-row,.practice-top,.word-map>div { justify-content:space-between }
.header-row { padding:6px var(--space); border-bottom:1px solid var(--edge); gap:4px }
.brand { font-weight:600; gap:6px }
.logo { width:18px; height:18px; flex:none }
.icon { width:16px; height:16px; flex:none }
.brand-note,#switchMode { font-weight:400 }
#switchMode { gap:2px; margin-left:3px; color:var(--ink) }
.down { width:13px; height:13px }
.header-nav { display:flex; align-items:center; gap:2px }
.header-nav button { padding:4px }
#language { font-size:.9em; color:var(--muted); min-width:26px }
@media(max-width:385px) { html[lang=en] #mine span { display:none } }
.location { margin:10px var(--space) 0; gap:4px 10px; font-size:.93em; color:var(--muted) }
.source,button.source.quiet { display:flex; align-items:baseline; gap:6px; padding:0; min-height:0; color:inherit; text-align:left; min-width:0; line-height:1.6 }
.source .file { align-self:flex-start; margin-top:2px; width:14px; height:14px }
.source-line { white-space:nowrap }
button.source.quiet:hover:enabled { color:var(--brand); background:none; text-decoration:underline }
.version { margin-left:auto; font-size:1em }
.proof-strip { margin:13px var(--space) 0; gap:6px 12px }
.proof-strip:empty { display:none }
.proof-strip .row { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 10px; min-width:0 }
.status { display:flex; align-items:center; gap:8px; font-weight:600 }
.analyzing .status::before {
  content:""; width:12px; height:12px; border-radius:50%;
  border:1.5px solid var(--vscode-progressBar-background,var(--brand)); border-right-color:transparent;
}
@media(prefers-reduced-motion:no-preference) {
  body:not(.vscode-reduce-motion) .analyzing .status::before { animation:busy 1s linear infinite }
}
@keyframes busy { to { transform:rotate(360deg) } }
.guidance-note { flex-basis:100% }
.lean-observation { margin:0 0 10px; padding-bottom:9px; border-bottom:1px solid var(--edge); overflow-wrap:anywhere }
.layout,.notice-row { padding-inline:var(--space) }
.proof-flow code { display:block; min-width:0 }
.proof-flow .flow-start,.proof-flow li,.flow-end { display:grid; gap:4px; padding:7px 10px; background:var(--code) }
.proof-flow .flow-step { display:flex; align-items:baseline; gap:8px; padding:7px 10px; color:var(--muted) }
.proof-flow ol { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr)); gap:8px; list-style:none; margin:0; padding:0 }
.proof-flow li { min-width:0; border-inline-start:2px solid var(--ok) }
.flow-end { color:var(--ink) }
.bench { margin-top:6px; padding-block:6px; border-top:1px solid var(--edge) }
.bench meter { display:block; width:100%; height:5px; margin:4px 0 8px }
.bench meter::-webkit-meter-bar { background:var(--code); border:0 }
.bench meter::-webkit-meter-optimum-value { background:var(--vscode-progressBar-background,var(--brand)) }
.task { display:grid; grid-template-columns:minmax(0,1fr); gap:9px; margin:14px 0 0 }
.task pre { margin:0 }
.task .skill { color:var(--brand); font-weight:600 }
.task .actions,.picks { margin:0; padding:0 }
.picks { margin-bottom:10px }
.task.debug { display:block }
.debug h1 { display:flex; gap:7px; align-items:center; margin-bottom:12px; color:var(--vscode-editor-foreground,var(--ink)) }
.debug .error { color:var(--vscode-editorError-foreground,var(--danger)) }
.pair { display:grid; grid-template-columns:minmax(0,max-content) minmax(0,1fr); gap:3px 14px; align-items:baseline; margin:0 0 14px }
.pair span,.recall { color:var(--muted) }
.repair { margin-top:10px }
.repair>p,.debug>p { margin:8px 0 }
.patch { border:1px solid var(--vscode-contrastBorder,var(--edge)); border-radius:3px; overflow:hidden }
.patch pre { display:flex; align-items:baseline; gap:10px; padding:5px 10px; border-radius:0 }
.patch pre::before { flex:none; width:1ch; font-weight:600 }
.patch .removed { background:var(--bad-bg) }
.patch .removed::before { content:"−"; color:var(--danger) }
.patch .added { background:var(--good-bg) }
.patch .added::before { content:"+"; color:var(--ok) }
.patch code,.debug .alternative code,.drill button code { min-width:0 }
.apply-row { gap:6px 12px; margin:12px 0 6px; padding-bottom:14px; border-bottom:1px solid var(--edge) }
.verified { display:inline-flex; gap:5px; align-items:center; font-size:.92em; color:var(--muted) }
.verified .icon { color:var(--ok); stroke-width:1.8 }
.debug .alternative { margin:5px 0 10px; display:grid; gap:6px }
.debug .alternative button { justify-self:start }
.task .drill .actions { margin:10px 0; align-items:stretch }
.drill button.reply { text-align:left }
.drill [role=status]:not(:empty) { margin:10px 0 0 }
.drill button[data-drill=yes][aria-pressed=true] { border-color:var(--ok); color:var(--ink); background:var(--good-bg) }
.debug details p { margin-bottom:9px }
.debug .ai-answer { padding:8px 10px; border-inline-start:2px solid var(--brand); white-space:pre-wrap }
#teaching-turn { padding-top:14px }
details[data-persist="deep"]>summary { color:var(--brand) }
.teaching-switch,.board-choices { display:flex; flex-wrap:wrap; gap:7px }
.teaching-switch { margin-bottom:14px }
.teaching-switch .quiet { min-height:32px; padding:6px 14px }
.teaching-switch [aria-pressed=true] { background:var(--tile); border-color:var(--ok); color:var(--ok) }
#board { border:1px solid var(--edge); background:var(--tile); border-radius:3px; padding:15px; margin-bottom:16px }
#board h2,.board-node span,.board-relation { color:var(--ok) }
.board-pair {
  display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center;
  gap:9px; border-radius:3px; padding:16px 12px; margin:12px 0 14px;
  background:var(--code)
}
.board-node { display:grid; grid-template-columns:minmax(0,1fr); gap:5px; border:1px solid var(--edge); border-radius:3px; padding:10px 12px; background:var(--tile) }
.board-node span { font-size:.86em }
.board-node code { font-weight:600; font-size:1.03em }
.board-relation { text-align:center; font-weight:600 }
.board-pattern { display:flex; gap:6px 12px; flex-wrap:wrap; align-items:baseline }
.board-pattern code { color:var(--brand); font-weight:600 }
.board-note { margin:4px 0 13px }
.board-pattern+.ask { margin-top:12px }
.board-choices { margin-top:12px }
.board-choices .reply[aria-pressed=true][data-choice=right] { background:var(--good-bg); color:var(--ok); border-color:var(--ok) }
#board [data-result],.practice-scope { padding:10px 12px; border-radius:3px; margin-top:12px; color:var(--ok); background:var(--good-bg) }
#board [data-result=wrong] { color:var(--ink); background:var(--soft) }
#board [data-result] strong { margin-right:5px }
.practice-scope { margin:0 0 15px; font-size:.94em }
#teaching-turn>.next-step { padding:2px 0 6px }
@media(max-width:460px) {
  #board { padding:12px }
  .board-pair { grid-template-columns:minmax(0,1fr); gap:3px; padding:10px }
  .board-relation { line-height:1.35 }
  .board-relation.arrow { transform:rotate(90deg); justify-self:center }
  .board-node { padding:8px 10px }
}
.mine { margin:0 0 12px; white-space:pre-wrap }
.coach-line { margin:0 0 12px }
.bubble p { white-space:pre-wrap }
.ask,.question-step p { font-size:1.08em; font-weight:600; line-height:1.6 }
.bubble p+p { margin-top:6px }
.next-step { margin-top:10px }
.next-step h2,.why-step h2,.verification-step h2 { font-size:.92em; color:var(--brand); margin-bottom:4px }
.hint-text { margin-bottom:10px }
.details-copy { margin-bottom:10px; border:0 }
.details-copy summary { padding:6px 0; color:var(--muted) }
.details-copy .why-step,.details-copy .verification-step { padding:5px 0 }
.replies { margin-bottom:12px }
.quick-links { margin:2px 0 14px; display:flex; gap:8px; flex-wrap:wrap }
.actions { margin:10px 0 }
.tools { padding:9px 0; border-top:1px solid var(--edge); gap:8px; margin:8px 0 0 }
.tools #cancel { margin-left:auto; color:var(--muted) }
.tools #searchLemma { color:var(--brand) }
.terminal { display:grid; gap:8px; padding:10px 0; white-space:pre-wrap }
.terminal p { color:var(--muted) }
.notice,.help,.completion { padding:8px 10px; background:var(--code); margin-top:10px }
details { margin:0 }
summary {
  display:flex; align-items:center; gap:7px; list-style:none;
  padding:6px 3px; color:var(--ink); border-radius:3px; min-height:30px;
}
summary::-webkit-details-marker { display:none }
summary::before {
  content:""; flex:none; width:6px; height:6px; margin:0 4px 0 1px;
  border-right:1.25px solid currentColor; border-bottom:1.25px solid currentColor;
  transform:rotate(-45deg); color:var(--muted);
}
summary:hover { background:var(--vscode-list-hoverBackground,var(--soft)); color:var(--vscode-list-hoverForeground,var(--ink)) }
details[open]>summary::before { transform:translate(2px,-1px) rotate(45deg) }
details[open]>summary { font-weight:600; margin-bottom:5px }
details[open] { padding-bottom:8px }
#trial-form { display:grid; gap:8px; justify-items:start; padding:2px 0 8px }
#trial-code {
  background:var(--vscode-input-background,var(--code)); color:var(--vscode-input-foreground,var(--ink));
  max-width:100%; min-width:0; resize:vertical; width:100%; padding:7px; border:1px solid var(--reply); border-radius:3px;
}
#trial-form label { color:var(--muted); font-size:.92em }
.trial-result,.model-suggestion,.history-item { margin:10px 0 13px; background:var(--tile); border:1px solid var(--edge); border-radius:3px; padding:14px }
.trial-result p,.model-suggestion p,.history-item p,.edit-comparison { margin:8px 0 }
.trial-result h3 { margin:0 0 8px }
.model-text,.history-item p { white-space:pre-wrap }
.model-section { margin-top:9px; padding-left:12px; border-left:2px solid var(--reply) }
.model-section h3,.history-item h2 { color:var(--brand); font-size:.94em }
.model-section p { margin:3px 0 8px }
.model-suggestion .actions { margin-bottom:0 }
.model-tools .model-suggestion { margin:0 0 10px; padding:6px 0; border:0; background:none }
.model-tools .model-suggestion h2 { font-size:.96em }
.evidence ul,.goal-comparison ul { list-style:none; padding:0; margin:5px 0 }
.evidence li { display:flex; flex-wrap:wrap; gap:4px 11px; padding:5px 0 }
.evidence li span { color:var(--muted) }
.goal-comparison { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr)); gap:12px; margin-top:8px }
.goal-comparison > div,.layout,.figure,.teaching,.follow-up { min-width:0 }
.goal-comparison li { margin-bottom:9px }
.goal-comparison pre { margin:0; padding:8px }
.eyebrow,.model-note { margin:7px 0 11px }
.diagram { display:grid; gap:10px }
.card { min-width:0; border:1px solid var(--edge); border-radius:3px; background:var(--tile); padding:10px 13px }
.card.target,.card.focus { border-color:var(--reply) }
.card.implicit { border-style:dashed; margin:8px 0 }
.formula { padding:0; margin:5px 0 0; background:none; font-size:1em }
.proof-strip .compact { padding:0; background:none; border:0; max-width:100% }
.proof-strip .formula { color:var(--brand); font-weight:600; margin:0 }
.first-reply .replies { margin-bottom:10px }
.first-reply p { margin:0 0 10px; font-size:.96em }
.emphasis { color:var(--brand); font-weight:700; text-decoration:underline; text-underline-offset:3px }
.subterm { background:var(--mark); color:inherit; border-radius:3px }
.connector,.relation-label { display:flex; align-items:center; gap:8px; justify-content:center; font-size:.9em; color:var(--muted) }
#everyday { padding-top:12px }
#daily-title { margin:9px 0 17px; font-size:1.2em }
.story-model { padding:9px 0 0; gap:4px 9px }
.story-model .link { font-size:1em }
[role=alert],.wrong { color:var(--danger) }
.assembled,.word-map { background:var(--tile); border:1px solid var(--edge); border-radius:3px; padding:13px; margin:15px 0 }
.assembled { gap:6px }
.slot,.tile { font-size:1em; border-radius:3px; padding:6px 10px }
.slot { color:var(--brand); background:var(--soft); border-color:transparent }
.slot.empty { border:1px dashed var(--reply); background:transparent; color:var(--muted); opacity:1; min-width:45px }
.slot.needs-edit { border-color:var(--danger); border-style:dashed; color:var(--danger) }
.tile:disabled { color:var(--muted); border-color:var(--edge) }
#word-feedback { margin-top:13px; min-height:1.6em }
.word-map>div { padding:6px 1px }
.word-map>div+div { border-top:1px solid var(--edge) }
.word-map code { color:var(--brand); font-weight:600 }
.practice-done { color:var(--ok); background:var(--good-bg); border-radius:3px; padding:10px 12px; margin-bottom:8px }
@media(max-width:520px) {
  .actions,.replies { gap:6px }
  .proof-strip .row { flex-basis:100% }
  .goal-comparison { grid-template-columns:minmax(0,1fr) }
}
@media(max-width:330px) {
  .header-row,.brand { gap:3px }
  .header-nav { gap:0 }
  #switchMode { padding-inline:3px }
  #mine span { display:none }
  .header-nav button { padding:3px }
}
@media(max-width:280px) { .header-row .logo { display:none } }
@media(pointer:coarse) { button,summary,.header-nav button,button.source.quiet { min-height:44px } }
`;

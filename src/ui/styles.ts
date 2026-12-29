// The chat uses a warm surface with separate light, dark and high-contrast palettes.
export const styles = `
:root {
  color-scheme: light dark;
  --mono:var(--vscode-editor-font-family, "SFMono-Regular", Menlo, monospace);
  --space:clamp(14px,4vw,30px);
  --inset:clamp(6px,1.7vw,12px);
}
body {
  --paper:#fffaf2; --tile:#fff; --ink:#392b24; --soft:#ffead7; --brand:#a4421a; --on-brand:#fff;
  --muted:#755d50; --edge:#e6d9ca; --reply:#cd825e; --ok:#14624e; --good-bg:#eaf6ee; --danger:#ab3223;
  --code:#f6efe7; --hover:#853414; --mark:#ffe0a9;
  --violet:#6367ca; --amber:#cb692f;
  margin:0; padding:var(--inset); background:var(--paper); color:var(--ink);
  font-family:var(--vscode-font-family,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif);
  font-size:max(14px,var(--vscode-font-size,14px)); line-height:1.65; overflow-wrap:anywhere;
}
body.vscode-dark {
  --violet:#a6a4ff; --amber:#ffab72;
  --paper:#25211f; --tile:#342e2b; --ink:#fff1e5; --soft:#4b3025; --brand:#ffb18b; --on-brand:#411e10;
  --muted:#ceb7a9; --edge:#53463c; --reply:#b57e64; --ok:#8ae3bd; --good-bg:#1b4037; --danger:#ffb2a7;
  --code:#1f1c1b; --hover:#ffc7ab; --mark:#754222;
}
body.vscode-high-contrast,body.vscode-high-contrast-light {
  --ink:var(--vscode-foreground); --paper:var(--vscode-editor-background); --tile:var(--paper);
  --soft:var(--vscode-textBlockQuote-background); --brand:var(--vscode-button-background);
  --amber:var(--vscode-foreground); --on-brand:var(--vscode-button-foreground); --edge:var(--vscode-contrastBorder,var(--ink)); --reply:var(--edge);
  --ok:var(--ink); --good-bg:var(--tile); --danger:var(--vscode-errorForeground); --muted:var(--ink);
  --code:var(--tile); --hover:var(--vscode-button-hoverBackground); --mark:var(--vscode-editor-findMatchHighlightBackground);
}
* { box-sizing:border-box }
[hidden] { display:none !important }
/* The frame follows the document. Its two corner rails never cover controls. */
main {
  position:relative; max-width:840px; min-height:calc(100vh - 2 * var(--inset));
  margin:auto; padding-bottom:32px; border-radius:15px;
  border:1px solid transparent;
  background:linear-gradient(var(--paper),var(--paper)) padding-box,
    linear-gradient(140deg,var(--violet),var(--edge) 24%,var(--edge) 71%,var(--amber)) border-box;
}
main::before, main::after {
  content:""; position:absolute; pointer-events:none; width:74px; height:38px;
  border-radius:15px 0 0; border:solid var(--rail); border-width:2px 0 0 2px;
  background:
    radial-gradient(circle at 49px 0,var(--rail) 2.5px,transparent 3px),
    repeating-linear-gradient(115deg,var(--rail) 0 2px,transparent 2px 5px) 56px 0/16px 4px no-repeat;
}
main::before { --rail:var(--violet); top:-1px; left:-1px }
main::after { --rail:var(--amber); bottom:-1px; right:-1px; transform:rotate(180deg) }
body:is(.vscode-high-contrast,.vscode-high-contrast-light) main {
  background:var(--paper); border-color:var(--edge)
}
body:is(.vscode-high-contrast,.vscode-high-contrast-light) main::before,
body:is(.vscode-high-contrast,.vscode-high-contrast-light) main::after { display:none }
h1,h2,h3,p,pre { margin:0 }
h1,h2,h3 { font-weight:600; line-height:1.45 }
h1 { font-size:1.24em }
h2 { font-size:1.05em }
h3 { font-size:1em }
button,textarea { font:inherit; color:inherit }
button,summary { cursor:pointer }
button {
  display:inline-flex; justify-content:center; align-items:center; text-align:center; gap:6px; font-weight:550;
  border-radius:22px; padding:8px 15px; min-height:36px; font-size:.94em; line-height:1.4;
  border:1px solid var(--brand); color:var(--on-brand); background:var(--brand); max-width:100%;
}
button:hover:enabled { background:var(--hover) }
button:disabled { opacity:.58; cursor:default }
button.secondary,button.reply,button.tile { background:var(--tile); color:var(--brand); border-color:var(--reply) }
button.quiet { background:transparent; color:var(--muted); border-color:var(--edge) }
button.link { color:var(--brand); background:transparent; font-weight:500; border-color:transparent; padding:5px 7px }
button:is(.link,.reply,.quiet,.secondary,.tile,.slot):hover:enabled { background:var(--soft); color:var(--brand) }
button.reply[aria-pressed="true"] { background:var(--brand); color:var(--on-brand); border-color:var(--brand) }
:focus-visible { outline:2px solid var(--vscode-focusBorder,var(--brand)); outline-offset:3px }
button[data-answer=right][aria-pressed=true]::before { content:"✓" }
button.reply[aria-pressed=true]:not([data-answer=right]) { background:var(--soft); color:var(--ink); border-color:var(--brand) }
button:enabled:active { transform:translateY(1px) }
code,pre,#trial-code { font-family:var(--mono); font-size:.94em; white-space:pre-wrap; overflow-wrap:anywhere; word-break:normal; tab-size:2 }
pre { max-width:100%; padding:11px 13px; border-radius:9px; background:var(--code); margin:8px 0 }
.status,.source,.caption,.muted,.model-note,.interaction-note,.story-model,.brand-note { color:var(--muted); font-size:.89em }
.sr { position:absolute; height:1px; width:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.header-row,.proof-strip,.practice-top,.actions,.brand,.replies,.bank,.story-model,.assembled,.word-map>div {
  display:flex; align-items:center; flex-wrap:wrap; gap:9px; min-width:0;
}
.header-row,.proof-strip,.practice-top,.word-map>div { justify-content:space-between }
.header-row { padding:13px var(--space) }
.brand { font:600 20px/1.3 Georgia,serif; letter-spacing:-.035em }
.logo { width:32px; height:32px; flex:none }
.brand-note { font:500 12px/1.4 var(--vscode-font-family,sans-serif); letter-spacing:0 }
#settings { padding:5px 13px; min-height:30px; font-size:.9em }
.proof-strip { background:var(--tile); padding:11px var(--space); border-block:1px solid var(--edge); gap:5px 16px }
.proof-strip .row { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 12px; min-width:0; flex:1 1 auto }
.proof-strip code { color:var(--brand); font-weight:550; font-size:1em }
.source { min-width:0; max-width:100%; text-wrap:balance }
.source-line { white-space:nowrap }
.status:empty { display:none }
.analyzing .status { display:inline-flex; align-items:center; gap:7px }
.analyzing .status::before {
  content:""; width:7px; height:7px; border-radius:50%; background:var(--amber);
  box-shadow:0 0 0 3px var(--soft);
}
.status { white-space:nowrap }
.guidance-note { flex-basis:100% }
.lean-observation { margin:0 0 10px; padding-bottom:9px; border-bottom:1px solid var(--edge); font-size:.94em; overflow-wrap:anywhere }
.teaching,.follow-up,.notice-row { padding-inline:var(--space) }
.header-nav{display:flex;gap:6px}
.header-nav button,#switchMode{padding:5px 10px;font:500 13px var(--vscode-font-family,sans-serif);letter-spacing:0;min-height:30px}
.proof-flow code{display:block;min-width:0;color:var(--ink)}
.proof-flow .flow-start,.proof-flow li,.flow-end{display:grid;gap:5px;padding:9px;background:var(--tile);border:1px solid var(--edge);border-radius:8px}
.proof-flow .flow-step{display:flex;align-items:baseline;gap:8px;padding:8px;color:var(--brand)}
.proof-flow ol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:8px;list-style:none;margin:0;padding:0}
.proof-flow li{min-width:0;border-top:2px solid var(--ok)}
.flow-end{color:var(--ok)}
.bench meter{display:block;width:100%;height:9px;margin:4px 0 8px}
.task.debug{margin-top:16px;gap:12px}
.debug .broken{border-left-color:var(--danger);color:var(--danger)}
.pair{display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px 12px;align-items:baseline}
.pair span,.recall{color:var(--muted);font-size:.9em}
.repair{padding:14px;background:var(--good-bg);border-radius:10px;color:var(--ok);display:grid;gap:9px}
.repair button{justify-self:start}
.repair .alternative{margin-top:10px;display:grid;gap:6px}
.repair .alternative code,.drill button code{min-width:0}
.task .drill .actions{margin:10px 0;align-items:stretch}
.drill button.reply{text-align:left;border-radius:10px}
.drill [role=status]:not(:empty){margin:10px 0 0}
.drill button[data-drill=yes][aria-pressed=true]{border-color:var(--ok);color:var(--ok);background:var(--good-bg)}
.repair pre{background:var(--tile);color:var(--ink)}
.debug details p{margin-bottom:10px}
.debug .ai-answer{padding:10px;background:var(--soft);border-radius:8px}
#teaching-turn { padding-top:14px }
.task { background:var(--tile); border:1px solid var(--edge); border-radius:14px; padding:15px; display:grid; gap:10px }
.task pre { margin:0; border-left:3px solid var(--ok); line-height:1.8 }
.task .skill { color:var(--ok); font-weight:600 }
.task .actions,.picks { margin:0; padding:0 }
.picks { margin-bottom:10px }
.task h2 { font-size:1.12em }
details[data-persist="deep"]>summary { color:var(--brand) }
.teaching-switch,.board-choices { display:flex; flex-wrap:wrap; gap:7px }
.teaching-switch { margin-bottom:14px }
.teaching-switch .quiet { min-height:32px; padding:6px 14px }
.teaching-switch [aria-pressed=true] { background:var(--tile); border-color:var(--ok); color:var(--ok) }
#board { border:1px solid var(--edge); background:var(--tile); border-radius:16px; padding:15px; margin-bottom:16px }
#board h2,.board-node span,.board-relation { color:var(--ok) }
.board-pair {
  display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center;
  gap:9px; border-radius:12px; padding:16px 12px; margin:12px 0 14px;
  background:var(--good-bg) radial-gradient(color-mix(in srgb,var(--ok) 16%,transparent) 1px,transparent 1px) 0 0/12px 12px
}
.board-node { display:grid; grid-template-columns:minmax(0,1fr); gap:5px; border:1px solid var(--edge); border-radius:9px; padding:10px 12px; background:var(--tile) }
.board-node span { font-size:.86em }
.board-node code { font-weight:600; font-size:1.03em }
.board-relation { text-align:center; font-weight:600 }
.board-pattern { display:flex; gap:6px 12px; flex-wrap:wrap; align-items:baseline }
.board-pattern code { color:var(--brand); font-weight:600 }
.board-note { margin:4px 0 13px }
.board-pattern+.ask { margin-top:12px }
.board-choices { margin-top:12px }
.board-choices .reply[aria-pressed=true][data-choice=right] { background:var(--good-bg); color:var(--ok); border-color:var(--ok) }
#board [data-result],.practice-scope { padding:10px 12px; border-radius:10px; margin-top:12px; color:var(--ok); background:var(--good-bg) }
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
.mine {
  width:fit-content; margin:0 0 18px auto; background:var(--soft); color:var(--ink); padding:11px 17px;
  border-radius:18px 18px 4px 18px; max-width:92%; white-space:pre-wrap
}
.mine code { color:var(--brand); font-weight:600 }
.coach-line { display:flex; gap:12px; align-items:flex-start; margin:0 0 14px }
.face { width:40px; height:40px; flex:none }
.bubble { min-width:0; padding:15px 18px; background:var(--tile); border:1px solid var(--edge); border-radius:5px 19px 19px; max-width:650px; box-shadow:0 2px 4px #27140e05 }
.bubble p { white-space:pre-wrap }
.ask,.question-step p { font-size:1.08em; font-weight:600; line-height:1.6 }
.bubble p+p { margin-top:6px }
.next-step { margin-top:10px }
.next-step h2,.why-step h2,.verification-step h2 { font-size:.92em; color:var(--brand); margin-bottom:4px }
.hint-text { margin-bottom:10px }
.details-copy { margin-bottom:10px; border:0 }
.details-copy summary { padding:6px 0; color:var(--muted) }
.details-copy .why-step,.details-copy .verification-step { padding:5px 0 }
.coach-line+.details-copy,.replies,.reply-result>div>button,.practice-done { margin-inline-start:52px }
.replies { margin-bottom:15px }
.quick-links { margin:2px 0 20px 52px; display:flex; gap:8px; flex-wrap:wrap }
.actions { margin:12px 0 }
.tools { padding:14px 0; border-block:1px solid var(--edge); gap:8px; margin-bottom:8px }
.tools #next { margin-inline-start:auto }
.hint .tools { margin-top:18px }
.terminal { display:grid; gap:12px; padding-top:24px }
.terminal .bubble { margin-top:2px }
.end-session { display:flex; justify-content:flex-end; padding-top:14px }
.end-session button { font-size:.89em }
.notice,.help,.completion { padding:10px 13px; border-radius:9px; background:var(--soft); margin-top:13px }
details { border-top:1px solid var(--edge); margin-top:6px }
summary { font-size:.96em; padding:12px 0; color:var(--ink) }
summary:hover { color:var(--brand) }
details[open]>summary { font-weight:600 }
#trial { border:0; margin-top:0 }
#trial-form { display:grid; gap:8px; justify-items:start; padding:2px 0 12px }
#trial-code { background:var(--tile); color:var(--ink); max-width:100%; min-width:0; resize:vertical; width:100%; padding:11px; border:1px solid var(--reply); border-radius:10px }
#trial-form label { color:var(--muted); font-size:.92em }
.trial-result,.model-suggestion,.history-item { margin:10px 0 13px; background:var(--tile); border:1px solid var(--edge); border-radius:13px; padding:14px }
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
.card { min-width:0; border:1px solid var(--edge); border-radius:10px; background:var(--tile); padding:10px 13px }
.card.target,.card.focus { border-color:var(--reply) }
.card.implicit { border-style:dashed; margin:8px 0 }
.formula { padding:0; margin:5px 0 0; background:none; font-size:1em }
.proof-strip .compact { padding:0; background:none; border:0; max-width:100% }
.proof-strip .formula { color:var(--brand); font-weight:600; margin:0 }
.first-reply .replies { margin-bottom:10px }
.first-reply p { margin:0 0 10px 52px; font-size:.96em }
.emphasis { color:var(--brand); font-weight:700; text-decoration:underline; text-underline-offset:3px }
.subterm { background:var(--mark); color:inherit; border-radius:3px }
.connector,.relation-label { display:flex; align-items:center; gap:8px; justify-content:center; font-size:.9em; color:var(--muted) }
#everyday { padding-top:12px }
#daily-title { margin:9px 0 17px; font-size:1.2em }
.story-model { padding:9px 0 0; gap:4px 9px }
.story-model .link { font-size:1em }
[role=alert],.wrong { color:var(--danger) }
.assembled,.word-map { background:var(--tile); border:1px solid var(--edge); border-radius:13px; padding:13px; margin:15px 0 }
.assembled { gap:6px }
.slot,.tile { font-size:1em; border-radius:8px; padding:6px 10px }
.slot { color:var(--brand); background:var(--soft); border-color:transparent }
.slot.empty { border:1px dashed var(--reply); background:transparent; color:var(--muted); opacity:1; min-width:45px }
.slot.needs-edit { border-color:var(--danger); border-style:dashed; color:var(--danger) }
.tile { box-shadow:0 2px 0 var(--edge) }
.tile:disabled { box-shadow:none; color:var(--muted); border-color:var(--edge) }
#word-feedback { margin-top:13px; min-height:1.6em }
.word-map>div { padding:6px 1px }
.word-map>div+div { border-top:1px solid var(--edge) }
.word-map code { color:var(--brand); font-weight:600 }
.practice-done { color:var(--ok); background:var(--good-bg); border-radius:10px; padding:10px 12px; margin-bottom:8px }
@media(max-width:520px) {
  .coach-line { gap:8px }
  .face { width:36px; height:36px }
  .bubble { padding:12px 13px }
  .coach-line+.details-copy,.replies,.reply-result>div>button,.practice-done,.quick-links { margin-inline-start:44px }
  .actions,.replies { gap:7px }
  .tools #next { margin-inline-start:0 }
  button { padding:8px 12px }
  .proof-strip .row { flex-basis:100% }
  .mine { margin-bottom:15px }
  .goal-comparison { grid-template-columns:minmax(0,1fr) }
}
@media(max-width:360px) {
  .brand-note { display:none }
  .header-row,.header-row .brand,.header-nav { gap:4px }
  .header-row .brand { font-size:17px }
  .header-row .logo { width:28px;height:28px }
  .header-row .header-nav button,#switchMode { padding-inline:6px }
  .replies,.quick-links { margin-inline-start:0 }
  .tools { gap:6px }
}
@media(pointer:coarse) { button,summary,#settings { min-height:44px } }
`;

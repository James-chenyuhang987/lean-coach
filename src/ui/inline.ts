import * as vscode from 'vscode';
import { t } from '../i18n';

export const inspectTitle = () => t('Lean Coach：诊断报错','Lean Coach: Diagnose Error');
// VS Code controls inlay font size. Use a full-width sparkle and keep both
// narrow spaces in the same link so clicks beside the glyph also work.
export const inlineIcon = '\u202f✨\u202f';

const isSummary = (d: vscode.Diagnostic) => /^unsolved goals?\b/i.test(d.message.trimStart());

// Look at the whole document before filtering to the viewport. Lean may attach
// "unsolved goals" to the opening by while flagging an unknown tactic below.
export function inlineErrors(document: vscode.TextDocument, diagnostics: readonly vscode.Diagnostic[]) {
  const rows = new Map<number, vscode.Diagnostic>();
  for (const d of diagnostics) {
    const {line, character} = d.range.start;
    if (d.severity !== vscode.DiagnosticSeverity.Error || line < 0 || line >= document.lineCount ||
        character > document.lineAt(line).text.length) continue;
    const old = rows.get(line);
    if (!old || (isSummary(old) && !isSummary(d)) ||
        (isSummary(old) === isSummary(d) && character < old.range.start.character)) rows.set(line, d);
  }
  const ordered = [...rows.values()].sort((a,b) => a.range.start.line - b.range.start.line);
  return ordered.filter((d,index) => {
    const next = ordered[index+1];
    if (!isSummary(d) || !next) return true;
    const {start,end} = d.range;
    const child = next.range.start;
    if (child.line < end.line || (child.line === end.line && child.character < end.character)) return false;
    // Some Lean releases shorten the editor range to just the keyword.
    const header = document.lineAt(start.line);
    if (!/^by\b/.test(header.text.slice(start.character))) return true;
    for (let i = start.line+1; i <= child.line; i++) {
      const line = document.lineAt(i);
      if (!line.text.trim() || line.text.trimStart().startsWith('--')) continue;
      if (line.firstNonWhitespaceCharacterIndex <= header.firstNonWhitespaceCharacterIndex) return true;
    }
    return false;
  });
}

export function registerInlineErrors(context: vscode.ExtensionContext) {
  const changed = new vscode.EventEmitter<void>();
  const pending = new Map<vscode.TextDocument, ReturnType<typeof setTimeout>>();
  const clear = (doc: vscode.TextDocument) => {
    clearTimeout(pending.get(doc));
    pending.delete(doc);
  };
  context.subscriptions.push(changed,
    vscode.workspace.onDidChangeTextDocument(({document, contentChanges}) => {
      if (!contentChanges.length || !['lean4','lean'].includes(document.languageId)) return;
      clear(document);
      pending.set(document, setTimeout(() => { clear(document); changed.fire(); }, 300));
    }),
    vscode.workspace.onDidCloseTextDocument(clear),
    { dispose() { pending.forEach(clearTimeout); pending.clear(); } },
    vscode.languages.onDidChangeDiagnostics(() => changed.fire()),
    vscode.languages.registerInlayHintsProvider(['lean4','lean'].map(language=>({language,scheme:'file'})), {
      onDidChangeInlayHints: changed.event,
      provideInlayHints(document, range) {
        if (pending.has(document)) return [];
        return inlineErrors(document, vscode.languages.getDiagnostics(document.uri)).flatMap(error => {
          const position = document.lineAt(error.range.start.line).range.end;
          if (!range.contains(position)) return [];
          const label = new vscode.InlayHintLabelPart(inlineIcon);
          label.tooltip = inspectTitle();
          label.command = { title: inspectTitle(), command: 'leanCoach.inspectError',
            arguments: [error, document.version, document.uri.toString()] };
          const hint = new vscode.InlayHint(position,[label]);
          hint.paddingLeft = true;
          return [hint];
        });
      }
    })
  );
  return () => changed.fire();
}

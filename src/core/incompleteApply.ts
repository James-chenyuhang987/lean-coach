import { maskComments } from '../lean/mask';
import { contains, sliceRange } from '../lean/source';
import type { AnalysisSnapshot, Candidate, ExperimentPort, Position, Range } from './types';

/** Lean can parse the first word of the next tactic as the term of a bare apply.
 * A legitimate multi-line application (apply followed by a lemma) stays intact. */
export function followingApply(tactic: string): string | undefined {
  return /^apply[ \t]*\r?\n[ \t]*((?:apply|exact)[ \t]+\S[^\r\n]*)$/u
    .exec(maskComments(tactic).trim())?.[1].trim();
}

/** Require the actual diagnostic at the second keyword and an exact mapping of
 * the Lean syntax to this document. Never use the whole parsed tactic as the edit. */
export function incompleteApply(s: AnalysisSnapshot): Range | undefined {
  const { tacticRange: span, diagnostic: d, facts } = s;
  if (!span || facts.hasDiagnostic !== true || facts.tacticKind !== 'apply' || d.severity !== 1 ||
      facts.tacticSucceeded === true || span.end.line !== span.start.line + 1) return;
  const keyword = /^Unknown identifier `(apply|exact)`/i.exec(d.message)?.[1];
  if (!keyword || !followingApply(s.tactic)) return;
  const raw = sliceRange(s.source, span);
  if (raw.replaceAll('\r\n','\n') !== s.tactic.replaceAll('\r\n','\n') || !raw.startsWith('apply')) return;
  const second = maskComments(raw).split('\n')[1];
  const at = d.range.start;
  if (at.line !== span.end.line || at.character !== second.search(/\S/) ||
      sliceRange(s.source, d.range) !== keyword || !second.trimStart().startsWith(keyword)) return;
  const start = span.start;
  return { start, end:{...start, character:start.character + 'apply'.length} };
}

export const completionId = 'complete_apply';
export function completeApply(s: AnalysisSnapshot): Candidate | undefined {
  const range = incompleteApply(s);
  if (!range || !s.declarationRange || !contains(s.declarationRange,range.start) ||
      !contains(s.declarationRange,s.tacticRange!.end) || !s.goals.length) return;
  const form = s.facts.goalForm;
  let lemma: string | undefined;
  if (form === 'LE.le') {
    // A lattice instance can project to an anonymous function, so its head
    // name alone is insufficient. Notation only selects a template to replay.
    const [left, right] = s.goals[0].type.split(' ≤ ');
    if (right?.includes('⊓')) lemma = 'le_inf';
    else if (left.includes('⊔')) lemma = 'sup_le';
  } else if (form === 'And') lemma = 'And.intro';
  else if (form === 'Iff') lemma = 'Iff.intro';
  if (!lemma) return;
  const code = 'apply ' + lemma;
  return {id:completionId, code, replacement:{range, text:code}};
}

/** A failed apply can be fallout from the preceding pair of lines. Only move
 * the diagnosis earlier if fixing that one keyword verifies this entire proof. */
export async function upstreamApply(
  selected: AnalysisSnapshot, read: (at: Position) => Promise<AnalysisSnapshot>,
  port: Pick<ExperimentPort,'experiment'>, signal: AbortSignal
) {
  const start = selected.tacticRange?.start;
  const decl = selected.declarationRange;
  if (signal.aborted || !start || !decl || start.line < decl.start.line + 2 || selected.facts.hasDiagnostic !== true ||
      !['apply','exact'].includes(String(selected.facts.tacticKind)) ||
      !['type_mismatch','apply_failure','application_type_mismatch'].includes(String(selected.facts.diagnosticKind))) return;
  const line = start.line - 2;
  const context = sliceRange(selected.source, {start:{line,character:0},end:{line:start.line,character:0}});
  if (!followingApply(context)) return;
  const previous = await read({line,character:context.search(/\S/)});
  const prevDecl = previous.declarationRange;
  if (signal.aborted || previous.uri !== selected.uri || previous.documentVersion !== selected.documentVersion ||
      previous.source !== selected.source || previous.environmentFingerprint !== selected.environmentFingerprint ||
      !prevDecl || prevDecl.start.line !== decl.start.line ||
      prevDecl.start.character !== decl.start.character || prevDecl.end.line !== decl.end.line ||
      prevDecl.end.character !== decl.end.character || previous.tacticRange?.start.line !== line) return;
  const candidate = completeApply(previous);
  if (!candidate) return;
  const result = await port.experiment(previous,candidate,signal);
  if (!signal.aborted && result.status === 'accepted' && result.declarationPassed === true)
    return {snapshot: {...previous, relatedDiagnostic:selected.diagnostic}, candidate, result};
}

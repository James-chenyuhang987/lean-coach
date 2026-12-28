import type { AnalysisSnapshot, Diagnosis, Goal, Range } from './types';
import { declarationHeader, hash, hasPlaceholder, hintCode, offsetAt, positionAt, sliceRange } from '../lean/source';
export interface TextChange { rangeOffset: number; rangeLength: number; text: string }
export function goalContext(goals: Goal[]): string {
  return JSON.stringify(goals.map(g => [g.type, g.hypotheses.map(h => [h.name, h.type, h.value])]));
}
/** A newly diagnosed goal or repair direction always starts at the first hint. */
export function hintContextKey(snapshot: AnalysisSnapshot, diagnosis: Diagnosis | undefined): string {
  const { source, declarationRange, tacticRange } = snapshot;
  const declaration = declarationRange ? sliceRange(source, declarationRange) : source;
  // Ignore absolute line numbers and Lean's ephemeral metavariable IDs. Within a
  // declaration, distinguish identical-looking tactics in different branches.
  const prefix = declarationRange && tacticRange && sliceRange(source, {start: declarationRange.start, end: tacticRange.start});
  return hash(JSON.stringify([
    snapshot.uri, snapshot.declarationName, snapshot.environmentFingerprint, snapshot.facts.stateSelection,
    diagnosis?.inputIssue, diagnosis?.rule?.id, diagnosis?.verifiedRepair, diagnosis?.signature.id,
    snapshot.diagnostic.message, hintCode(declaration), prefix && hintCode(prefix), hintCode(snapshot.tactic),
    goalContext(snapshot.goals)
  ]));
}
export function rebaseRange(before: string, after: string, range: Range, changes: readonly TextChange[]): Range {
  let start = offsetAt(before, range.start), end = offsetAt(before, range.end);
  for (const change of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
    const from = change.rangeOffset, to = from + change.rangeLength, delta = change.text.length - change.rangeLength;
    const move = (offset: number, endBoundary: boolean): number => {
      if (offset < from || (offset === from && !endBoundary)) return offset;
      if (offset >= to) return offset + delta;
      return from + (endBoundary ? change.text.length : 0);
    };
    start = move(start, false); end = move(end, true);
  }
  return { start: positionAt(after, start), end: positionAt(after, Math.max(start, end)) };
}
export function sameDeclaration(before: string, beforeRange: Range, after: string, afterRange: Range): boolean {
  const a = declarationHeader(sliceRange(before, beforeRange));
  const b = declarationHeader(sliceRange(after, afterRange));
  return a !== undefined && b !== undefined && hintCode(a) === hintCode(b) && !hasPlaceholder(sliceRange(after, afterRange));
}

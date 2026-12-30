import { createHash } from 'node:crypto';
import type { Position, Range } from '../core/types';
import { maskSource, maskTokens } from './mask';
export { maskSource } from './mask';

export function hash(value: string): string { return createHash('sha256').update(value).digest('hex'); }
export function offsetAt(text: string, p: Position): number {
  let offset = 0;
  for (let i = 0; i < p.line; i++) { const next = text.indexOf('\n', offset); if (next < 0) return text.length; offset = next + 1; }
  const end = text.indexOf('\n', offset);
  return Math.min(offset + p.character, end < 0 ? text.length : end);
}
export function positionAt(text: string, offset: number): Position {
  const prefix = text.slice(0, Math.max(0, Math.min(offset, text.length)));
  const line = prefix.split('\n').length - 1;
  return { line, character: prefix.length - prefix.lastIndexOf('\n') - 1 };
}
export function sliceRange(text: string, range: Range): string { return text.slice(offsetAt(text, range.start), offsetAt(text, range.end)); }
export function replaceRange(text: string, range: Range, replacement: string): string {
  return text.slice(0, offsetAt(text, range.start)) + replacement + text.slice(offsetAt(text, range.end));
}
export function contains(range: Range, position: Position): boolean {
  const cmp = (a: Position, b: Position) => a.line - b.line || a.character - b.character;
  return cmp(range.start, position) <= 0 && cmp(position, range.end) <= 0;
}

/** Compare code without notes or blank lines. Literal contents and Lean indentation still matter. */
export function hintCode(source: string): string {
  const literals: string[] = [];
  const lines = maskTokens(source, literals).split('\n')
    .map(line => line.trimEnd().replace(/(\S)[ \t]+/g, '$1 ')).filter(Boolean);
  return JSON.stringify([lines, literals]);
}

/** Keep imports first. Added lines are mapped back before any UI sees a location. */
export function injectHelper(source: string): { text: string; insertionLine: number; headerPrefix: string; toVirtual(p: Position): Position; toOriginal(p: Position): Position } {
  const masked = maskSource(source); const lines = masked.split('\n');
  let insertionLine = 0;
  let headerPrefix = source;
  // Lean imports occur in the module header; line continuation is uncommon but supported.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^(?:prelude|module)$/.test(line)) { insertionLine = i + 1; continue; }
    if (/^(?:(?:public|private|meta)\s+)*import\s/.test(line)) { insertionLine = i + 1; continue; }
    // Lean 4.8 only reuses the header if the first difference is strictly
    // past its end, including whitespace and the first character after it.
    const first = offsetAt(source, { line: i, character: lines[i].search(/\S/) });
    headerPrefix = source.slice(0, first + (source.codePointAt(first)! > 0xffff ? 2 : 1));
    break;
  }
  const originalLines = source.split('\n');
  // Inserting before the first command avoids changing an open namespace/section.
  originalLines.splice(insertionLine, 0, 'import LeanCoachTools');
  return {
    text: originalLines.join('\n'), insertionLine, headerPrefix,
    toVirtual: p => ({ line: p.line >= insertionLine ? p.line + 1 : p.line, character: p.character }),
    toOriginal: p => ({ line: p.line > insertionLine ? p.line - 1 : p.line, character: p.character })
  };
}
export function hasPlaceholder(source: string): boolean { return /\b(?:sorry|admit)\b/.test(maskSource(source)); }
export function declarationHeader(source: string): string | undefined {
  const masked = maskSource(source); let depth = 0;
  for (let i = 0; i < masked.length - 1; i++) {
    if ('([{'.includes(masked[i])) depth++;
    if (')]}'.includes(masked[i])) depth--;
    // Locate := on the mask, but keep literal values for identity checks.
    if (depth === 0 && masked.slice(i, i + 2) === ':=') return source.slice(0, i).trim();
  }
  return undefined;
}

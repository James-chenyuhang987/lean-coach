import { maskComments, maskSource } from '../lean/mask';

interface Span { line: number; endLine: number }
interface Proof extends Span { name: string }
interface Statement extends Span { code: string }

// A source-only preview. Lean's own declaration and tactic ranges take
// precedence when available. No proof status is inferred from these spans.
const command = /^(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|public|noncomputable|nonrec|unsafe|partial|local|scoped|meta)\s+)*(theorem|lemma|example|def|abbrev|opaque|axiom|constant|instance|class|structure|inductive|coinductive|namespace|section|end|variable|universe|import|open|export|attribute|set_option|notation|infix[lr]?|syntax|macro|macro_rules|elab|elab_rules|mutual|initialize|deriving|alias|include|omit|run_cmd)(?=\s|[:({\[]|$)/u;
const proofKinds = new Set(['theorem', 'lemma', 'example']);

interface Pending extends Span {
  kind: string;
  indent: number;
  depth: number;
  header: boolean;
  last: string;
}

function continues(p: Pending, next: string, indent: number, kind: string): boolean {
  if (p.depth > 0) return !kind || indent > p.indent;
  if (kind) return false;
  if (p.header) return true;
  if (p.last.endsWith(':=')) return next === 'by';
  if (/^(?:·|\||case\b|next\b)/u.test(next)) return false;
  if (/(?:\b(?:by|do|with|where|in|calc|first|focus|repeat|all_goals|any_goals)|=>|;|<;>)$/u.test(p.last)) return false;
  return indent > p.indent || /^(?:<;>|;)/u.test(next);
}

// Default values in binders such as (n : Nat := 0) do not start the proof.
function append(p: Pending, shape: string, line: number): void {
  p.endLine = line;
  p.last = shape;
  for (let i = 0; i < shape.length; i++) {
    const c = shape[i];
    if ('([{⟨⦃'.includes(c)) p.depth++;
    else if (')]}⟩⦄'.includes(c)) p.depth = Math.max(0, p.depth - 1);
    else if (!p.depth && c === ':' && shape[i + 1] === '=') p.header = false;
  }
  if (!p.depth && /\bwhere$/u.test(shape)) p.header = false;
}

// Examples can also construct data. Exclude explicit common data types
// without trying to resolve user-defined types or evaluate expressions.
function proofExample(header: string): boolean {
  let depth = 0, start = -1, stop = header.length;
  for (let i = 0; i < header.length; i++) {
    if ('([{⟨⦃'.includes(header[i])) depth++;
    else if (')]}⟩⦄'.includes(header[i])) depth--;
    else if (!depth && header[i] === ':') {
      if (header[i + 1] === '=') { stop = i; break; }
      if (start < 0) start = i + 1;
    }
  }
  if (start < 0) return false;
  const result = header.slice(start, stop).trim().replace(/->/gu, '→');
  if (!result) return false;
  if (/[=≠<>≤≥∧∨↔∈∉⊆⊂∣∀∃¬]/u.test(result)) return true;
  const codomain = result.split('→').at(-1)!.trim().replace(/^\((.*)\)$/su, '$1').trim();
  const typeBinders = header.slice(0, start).matchAll(/[(\{⦃]([^:(){}⦃⦄]+):\s*(?:Type|Sort)(?=\s|[)}⦄])/gu);
  for (const binder of typeBinders) {
    if (binder[1].trim().split(/\s+/u).includes(codomain)) return false;
  }
  return !/^(?:Nat|Int|Rat|Real|Bool|String|Char|Unit|List|Option|Array|Fin|Vector|Type|Sort|Prop|ℕ|ℤ|ℝ|ℚ)(?:\s|$)/u.test(codomain);
}

/** Zero-based, inclusive line ranges. Preserve one-line tactic sequences,
 * original literal contents and the indentation of continued expressions. */
export function readingLayout(source: string): { proofs: Proof[]; statements: Statement[] } {
  // VS Code reports columns without the carriage return of a CRLF.
  const text = source.replace(/\r\n/g, '\n');
  const masked = maskSource(text);
  const lines = maskComments(text).split('\n');
  const proofs: Proof[] = [], statements: Statement[] = [];
  let active: Proof | undefined, pending: Pending | undefined;
  function finish(p: Pending) {
    const { line, endLine, kind } = p;
    const code = lines.slice(line, endLine + 1).join('\n').trim();
    statements.push({ line, endLine, code });
    // Scoped options and namespace openings can be tactics inside a proof.
    if (kind && !((kind === 'set_option' || kind === 'open') && /\bin$/u.test(p.last))) active = undefined;
    if (proofKinds.has(kind)) {
      const head = maskSource(code).trim();
      const name = kind === 'example' ? 'example' :
        /^(«[^»]+»|[^\s:([{]+)/u.exec(head.replace(command, '').trim())?.[1];
      if (name && (kind !== 'example' || proofExample(head))) {
        active = { line, endLine, name };
        proofs.push(active);
      }
    }
    if (active) active.endLine = endLine;
  }
  let offset = 0;
  for (let line = 0; line < lines.length; line++) {
    const raw = lines[line];
    // Use original offsets: a backslash-escaped newline in a literal may
    // itself be blanked out in the structural mask.
    const shape = masked.slice(offset, offset + raw.length).trim() || '""';
    offset += raw.length + 1;
    if (!raw.trim()) continue;
    const kind = command.exec(shape)?.[1] ?? (/^(?:#|@\[)/u.test(shape) ? 'command' : '');
    const indent = raw.search(/\S/u);
    if (!pending || !continues(pending, shape, indent, kind)) {
      if (pending) finish(pending);
      // A bullet's first tactic aligns with the following indented tactics.
      const column = indent + (/^(?:·\s*)+/u.exec(shape)?.[0].length ?? 0);
      pending = { line, endLine: line, kind, indent: column, depth: 0,
        header: proofKinds.has(kind) || kind === 'def' || kind === 'abbrev', last: '' };
    }
    append(pending, shape, line);
  }
  if (pending) finish(pending);
  return { proofs, statements };
}

import { t } from '../i18n';
import { maskComments } from '../lean/mask';
import { followingApply } from './incompleteApply';
import { proofBodyOffset, readingBreaks, readStatement } from './readStatement';
import { readingLayout } from './readingLayout';
import { readingTransition } from './readingTransition';
import type { LeanSnapshot, Position, Range } from './types';

export type Layout = ReturnType<typeof readingLayout>;
export type ReadingView = 'proof' | 'origin' | 'search';

function offsetPosition(code: string, first: Position, n: number): Position {
  const lines = code.slice(0, n).split('\n');
  return {line: first.line + lines.length - 1, character: (lines.length === 1 ? first.character : 0) + lines.at(-1)!.length};
}

function startOf({code,line}: Layout['statements'][number], lines:string[]) {
  const character = maskComments(lines[line]).indexOf(code.split('\n',1)[0]);
  return {line,character:Math.max(0,character)};
}

/** Use the same top-level separators as the explanation. Only inspect the
 * neighbors, never re-parse all statements on each cursor movement. */
export function readingNeighbors({statements}: Layout, lines: string[], at: Position) {
  let index=statements.findIndex(s=>s.endLine>=at.line);
  if(index<0)index=statements.length;
  const here=statements[index]?.line<=at.line ? statements[index] : undefined;
  const stops=(s:typeof here)=>{
    if(!s)return [];
    const first=startOf(s,lines);
    return readingBreaks(s.code).map(offset=>offsetPosition(s.code,first,offset));
  };
  const positions=stops(here);
  const current=positions.reduce((i,p,j)=>p.line<at.line || (p.line===at.line && p.character<=at.character) ? j : i,0);
  const previous=current>0 ? positions[current-1] : stops(statements[index-1]).at(-1);
  const following=statements[here ? index+1 : index];
  const next=positions[current+1] ?? (following && startOf(following,lines));
  const sequence=positions.length>1 ? {index:current+1,total:positions.length} : undefined;
  return {previous,next,sequence};
}

function locate(code: string, first: Position, parts: {code: string}[]) {
  const pos=(n:number)=>offsetPosition(code,first,n);
  let next = 0;
  return parts.map(part => {
    const i = code.indexOf(part.code, next);
    if (i < 0 || !part.code) return undefined;
    next = i + part.code.length;
    return {start: pos(i), end: pos(next)};
  });
}

function focus(ranges: (Range | undefined)[], at: Position) {
  const before = (p: Position) => p.line < at.line || (p.line === at.line && p.character <= at.character);
  // In whitespace, prefer the next part on the same line. At the end, keep the final part.
  const found = ranges.findIndex(r => r && !before(r.end) && r.start.line <= at.line);
  if (found >= 0) return found;
  return ranges.reduce<number | undefined>((n, r, i) => r && before(r.start) ? i : n, undefined);
}

// Lean can read the next tactic as the term supplied to apply. The source-only
// layout still sees two statements. Show both only when Lean reports that span.
function joinedApply(at: Position, step?: LeanSnapshot) {
  const span = step?.tacticRange;
  if (!step?.facts.readingError || !span || span.end.line !== span.start.line + 1 ||
      at.line < span.start.line || at.line > span.end.line) return;
  const next = followingApply(step.tactic);
  if (!next) return;
  const line = span.start.line + 1;
  const keyword = next.split(/\s+/,1)[0];
  const summary = t(
    `Lean 把这两行读成了一步。第 ${line} 行的 apply 在等一个引理，所以它把下一行的 ${keyword} 当成了名字。`,
    `Lean read both lines as one step. The apply on line ${line} expects a lemma, so Lean read the next ${keyword} as a name.`);
  const parts = [
    { code:'apply', text:t('如果想分两步写，在这里补上引理名。','To write two steps, add a lemma name here.') },
    { code:next, text:t('补好上一行，再检查这一步。','Recheck this step after fixing the previous line.') }
  ];
  return {summary, parts, ranges:locate(maskComments(step.tactic),span.start,parts), example:undefined};
}

function describeStep(code: string, step: LeanSnapshot|undefined, explainedError:boolean, hasTransition:boolean) {
  const facts: string[] = [];
  const data = step?.facts;
  if (data && typeof data.readingTerm === 'string' && typeof data.readingType === 'string') {
    facts.push(data.readingTerm + ' : ' + data.readingType);
  }
  if (!step?.goals.length) return facts;
  if (code.includes(';') && step.tactic && step.tactic !== code) {
    facts.push(t('当前片段　','Current part　')+step.tactic);
  }
  if(!hasTransition){
    facts.push(t('这一步之前　⊢ ', 'Before this step　⊢ ') + step.goals[0].type);
    if(data?.readingError && !explainedError)facts.push(t('这一步有报错，以上讲解说明写法的用途。', 'This step has an error. The explanation describes its intended use.'));
  }
  return facts;
}

/** Positions are UTF-16 offsets in the unmodified editor document. */
export function readingAt(layout: Layout, lines: string[], at: Position, step?: LeanSnapshot) {
  const statement = layout.statements.find(s => s.line <= at.line && at.line <= s.endLine);
  const proof = layout.proofs.find(p => p.line <= at.line && at.line <= p.endLine);
  const env: Record<string,string> = Object.create(null);
  for (const h of step?.goals[0]?.hypotheses ?? []) env[h.name] = h.type;
  if (/^(?:·\s*)?intros?\s/.test(step?.tactic ?? '') && !step?.facts.readingError) {
    for (const h of step?.goalsAfter?.[0]?.hypotheses ?? []) env[h.name] = h.type;
  }
  const code = statement?.code ?? '';
  const joined = joinedApply(at,step);
  const transition = readingTransition(step);
  const facts = describeStep(code,step,!!joined,!!transition);
  const explanation = joined ?? (code ? readStatement(code, env, step?.tactic) : {
    summary: t('把光标放在一条 Lean 语句上，就能看到它的含义。','Move the cursor to a Lean statement to see what it means.'),
    parts: [], example: undefined
  });
  // Specialize a few generic instructions using the actual local transition.
  // Never assume e.g. that every use of constructor produces two goals.
  const action = code.replace(/^(?:·\s*)+/, '');
  if (step && transition?.before.length === 1 && !action.includes(';')) {
    const before = step.goals[0].type;
    const after = transition.after;
    if (/^apply\s+/.test(action) && after.length === 1 && step.tactic === action) {
      const rule=action.slice(5).trim();
      explanation.summary = t(`为了证明「${before}」，这里用 ${rule} 从结论倒推。接下来要证明「${after[0].type}」。`,
        `Using ${rule} changes the goal from ${before} to ${after[0].type}.`);
    } else if (action === 'constructor' && after.length > 1) {
      const goals = after.map(g=>g.type).join(t('、',', '));
      explanation.summary = t(`把「${before}」拆成 ${after.length} 个小目标，分别证明 ${goals}。`,
        `Split ${before} into ${after.length} goals and prove each one, namely ${goals}.`);
      explanation.example = undefined;
    } else if ('unknown' in explanation && explanation.unknown && step.tactic === action) {
      // A custom tactic may have no local glossary entry. Its observed
      // effect is still useful, but don't guess the strategy behind it.
      const goals = after.map(g=>g.type).join(t('、',', '));
      if (!after.length || goals !== before) {
        explanation.summary = after.length
          ? t(`执行 ${action} 后，要证明的内容从「${before}」变成了「${goals}」。`,
            `Running ${action} changes the goal from ${before} to ${goals}.`)
          : t(`这一步用 ${action} 证明了「${before}」。`, `This step uses ${action} to prove ${before}.`);
        explanation.parts[0].text = t('这里调用了一个证明指令。','This invokes a tactic.');
      }
    }
  }
  // The layout masks comments without moving other tokens. Locate repeated
  // fragments in source order, never by searching the whole file by name.
  const ranges = joined?.ranges ?? locate(code, statement ? startOf(statement,lines) : at, explanation.parts);
  const kernel: string[] = [];
  let proofAt:Position|undefined;
  if (proof) {
    const index=layout.statements.findIndex(s=>s.line===proof.line);
    const header = layout.statements[index];
    const offset=proofBodyOffset(header.code);
    const following=layout.statements[index+1];
    if(offset!==undefined){
      if(offset<header.code.length)proofAt=offsetPosition(header.code,startOf(header,lines),offset);
      else if(following && following.line<=proof.endLine)proofAt=startOf(following,lines);
    }
    const title = proof.name === 'example' ? t('匿名例子','Example') : proof.name;
    kernel.push(title + ' · ' + t('第 ','Lines ') + (proof.line + 1) +
      (proof.endLine === proof.line ? '' : '–' + (proof.endLine + 1)) + t(' 行',''));
    kernel.push(readStatement(header.code).summary);
    kernel.push(t('在 Lean 里，命题是一种类型。要证明它，就要构造一个具有这个类型的表达式，叫作证明项。',
      'A proposition is a type in Lean. Proving it means constructing an expression of that type, called a proof term.'));
    kernel.push(/:=\s*by\b/.test(header.code)
      ? t('Lean 解析这段代码，再执行 by 后的步骤来构造证明项。内核检查整个证明项的类型是否符合声明。','Lean parses this code and runs the tactics after by to construct a proof term. The kernel checks its type against the declaration.')
      : t('Lean 根据声明补全表达式中省略的信息，再把证明项交给内核核对类型。','Lean fills in implicit information, then the kernel checks the type of the proof term.'));
    if (/∀/.test(header.code)) kernel.push(t('这里的 ∀ 要求一份适用于每个输入的证明。返回的证明类型可以随输入改变，这就是依赖函数类型。','A proof of ∀ works for every input. Its result type can depend on the input, which is a dependent function type.'));
  }
  return { ...explanation, ranges, activePart:focus(ranges, at), facts, transition, kernel, proof, proofAt, statement };
}

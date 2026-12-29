import { maskSource } from '../lean/source';
import type { SuggestionContext } from './client';

// This filters obvious topic changes. Only Lean can validate a proposed edit.
const topics = [
  [/^unexpected (?:token|end of input)|^expected\b/i, /语法|解析|符号|括号|配对|闭合|分隔|行尾|缺少|漏写|补上|缩进|命令|关键字|token|syntax|bracket|parenthes|delimiter|indentation|punctuation/i],
  [/^unknown (?:identifier|constant|tactic)\b/i, /名字|名称|标识符|常量|指令|拼写|大小写|补全|命名空间|导入|找不到|未定义|identifier|unknown name|spelling|namespace|import|undefined/i],
  [/^unsolved goals\b/i, /目标|待证|证明|还要证|剩下|证据|前提|已知|假设|条件|⊢|goal|hypothes|assumption|premise|proof/i],
  [/type mismatch|failed to unify|could not unify|function expected/i, /类型|匹配|对不上|不一致|要求|参数|结论|证据|type|mismatch|argument|expected|unif(?:y|ication)/i],
  [/rewrite|pattern/i, /改写|重写|替换|匹配|模式|方向|等式|rewrit|pattern|direction|equality|\brw\b/i],
  [/simp.*progress/i, /化简|简化|规则|进展|simpl|simp/i],
  [/^Tactic .*proved that the proposition[\s\S]*is false/i, /为假|不成立|反例|计算|算出|数值|命题|false|counterexample|proposition/i],
] as const;

function identifiers(text: string): string[] {
  return text.match(/[A-Za-z_][A-Za-z0-9_']*(?:\.[A-Za-z_][A-Za-z0-9_']*)*/g) ?? [];
}

/** Match the actual error first. A shared word such as Nat in two different names is insufficient. */
export function matchesProblem(context: SuggestionContext, parts: string[]): boolean {
  const diagnostic = context.diagnostic?.trim();
  if (!diagnostic) return true;
  const topic = topics.find(([pattern]) => pattern.test(diagnostic))?.[1];
  const closer = diagnostic.match(/^unexpected .*expected '([)\]}])'/i)?.[1];
  const missing = diagnostic.match(/^unknown (?:identifier|constant|tactic)\s+`([^`\n]+)`/i)?.[1];
  const known = new Set(identifiers([maskSource(context.code), context.goal, diagnostic].join('\n')));
  const names = parts.map(identifiers);
  const all = parts.join('\n');
  const mentionsCode = names.some(list => list.some(id => known.has(id) && !/^(Lean|by|example|import|theorem|Prop|Type)$/.test(id)));
  const unknownName = names.some(list => list.some(id => id.includes('.') && !known.has(id)));
  const blamesName = /拼写(?:错误|有误)|未知(?:标识符|常量)|找不到(?:这个|该)?(?:名称|名字|常量)|misspell|unknown (?:constant|identifier)/i.test(all);
  if (closer) {
    // A guessed lemma cannot repair an unclosed delimiter, even if the
    // response also repeats the actual command somewhere.
    return !blamesName && !unknownName && (/括号|配对|闭合|成对|开合|bracket|parenthes|delimiter/i.test(all) || all.includes(closer));
  }
  if (missing) {
    // Allow a corrected name in a later step, or natural language only.
    return names.some(list => list.includes(missing)) || (!unknownName && !!topic?.test(all));
  }
  if (/^unsolved goals/i.test(diagnostic)) {
    if (blamesName || (unknownName && !mentionsCode)) return false;
    // Only check an explicit claim about the *current* target. A question
    // about a possible next goal or a comparison with the original theorem is fine.
    const target = context.goal?.split('⊢').at(-1)?.trim();
    if (target && /^[A-Za-z_]\w*$/.test(target)) {
      for (const claim of all.matchAll(/(?:(?:当前|现在的?)目标(?:是|为|[：:])|current goal(?: is|:))\s*[「“`]([^」”`]+)[」”`]/gi)) {
        const proposed = claim[1].replace(/^⊢\s*/, '').trim();
        if (/^[\w\s→∧∨↔¬]+$/u.test(proposed) && proposed !== target) return false;
      }
    }
  }
  if (/^unexpected\b/i.test(diagnostic)) return !!topic?.test(all) && !unknownName;
  return mentionsCode || !!topic?.test(all);
}

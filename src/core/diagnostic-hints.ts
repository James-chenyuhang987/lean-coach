import { guidance, milIssue } from './mil';
import { incompleteApply } from './incompleteApply';
import { t } from '../i18n';
import type { AnalysisSnapshot, HintContent, HintViewModel } from './types';

/** Turn an actual Lean diagnostic into observations and an action the student can check. */
export function diagnosticHint(snapshot: AnalysisSnapshot | undefined, diagnostic: string, layer: number): HintViewModel {
  const goal = snapshot?.goals[0];
  const facts = snapshot?.facts;
  const local = facts?.rwLocation === 'hypothesis' ? goal?.hypotheses.find(h => h.name === facts.rwHypothesis) : undefined;
  const box = goal ? { usage: 'goal' as const, inputs: [], target: local?.type ?? goal.type,
    targetLabel: local ? `正在改写的假设 ${local.name}` : undefined, output: '', assigned: {} } : undefined;
  const level = layer - 1;
  if (snapshot && incompleteApply(snapshot)) {
    return { sessionId:'', status:'hint', layer, canAdvance:false, box, originalDiagnostic:diagnostic, guidanceSource:'lean-diagnostic',
      title:t('apply 后缺少引理','Missing lemma after apply'),
      text:t('上一行的 apply 没写完，Lean 把下一步当作了参数。','Lean read the next tactic as an argument to the incomplete apply.') };
  }
  const steps = (title: string, text: string, why: string, verification: string, questions: string[], actions: string[]): HintContent =>
    ({ title, text, why, verification, question: questions[level], nextStep: actions[level] });
  let hint: HintContent | undefined;
  if (facts?.hasDiagnostic === true || facts?.hasCurrentDiagnostic === true) {
    const kind = facts.diagnosticKind;
    const pattern = typeof facts.rwPattern === 'string' ? facts.rwPattern : undefined;
    const subject = typeof facts.subjectType === 'string' ? facts.subjectType : undefined;
    if (kind === 'rw_pattern_not_found') {
      const term = typeof facts.rwTerm === 'string' ? `「${facts.rwTerm}」` : '方括号里的等式';
      const location = local ? `假设「${local.name}」` : facts.rwLocation === 'hypothesis' ? 'at 后指定的假设' : '当前目标';
      const formula = local?.type ?? (facts.rwLocation === 'goal' ? goal?.type : undefined);
      const scope = formula ? `${location}「${formula}」` : location;
      const needs = pattern ? `「${pattern}」` : '这条等式要匹配的式子';
      const side = facts.rwReverse === true ? '右边' : '左边';
      const placeholders = pattern?.includes('?') ? '查找式中以 ? 开头的是待填的值。运算或清单的结构仍要对上。' : '';
      const mapCons = facts.rwHeadName === 'List.map_cons' && facts.rwReverse === false;
      hint = steps('改写要找的式子没有出现', `Lean 在${scope}里找不到${needs}。`,
        mapCons ? 'List.map_cons 里的「第一项 :: 剩余清单」表示非空清单。只有清单已经写成这种形式，才能用这条等式展开 map。'
          : `当前写法从${term}的${side}取出要查找的式子。${placeholders}`,
        `点「用 Lean 检查」后，在「修改后」确认${location}里的式子发生了预期的变化。如果显示「没有剩余目标」，这次改写已经完成了当前目标。`,
        [mapCons ? `在${location}里，传给 List.map 的清单已经写成了「第一项 :: 剩余清单」吗？` : `在${location}里能找到${needs}吗？`,
          mapCons ? '按清单有没有第一项来分，会有哪两种情况？' : `当前写法用${term}的哪一边去查找？`,
          mapCons ? '在哪个分支里，清单会写成「第一项 :: 剩余清单」？' : `如果保留改写方向，${location}里的哪个式子需要先展开？`],
        [mapCons ? `在${scope}里找到 List.map，读出传给它的清单。List.map_cons 要找的是「List.map 函数 (第一项 :: 剩余清单)」。`
          : `对照${scope}和 Lean 要找的${needs}。先核对最外层的运算，再看运算两边的项。`,
          mapCons ? '如果传给 List.map 的清单还是一个变量，先把证明分成空清单和非空清单两种情况。'
            : `在左侧报错行查看${term}。当前方向找${side}。如果另一边已经出现，${facts.rwReverse === true ? '删掉' : '加上'}方括号内的 ← 后试一次。`,
          mapCons ? '在非空清单分支确认目标出现「第一项 :: 剩余清单」，再试 List.map_cons。空清单分支要计算 List.map 函数 []。'
            : `如果${location}需要先展开括号、定义或清单结构，先在尝试区检查展开后的式子，再执行原来的改写。`]);
    } else if (kind === 'type_mismatch' && subject && goal && facts.matchStatus === 'mismatch') {
      const conclusion = facts.tacticKind === 'apply' && typeof facts.subjectConclusion === 'string' ? facts.subjectConclusion : undefined;
      const term = typeof facts.subjectTerm === 'string' ? `「${facts.subjectTerm}」` : '报错命令后面的表达式';
      hint = steps('把实际类型和目标并排读', `Lean 检查到${conclusion ? `${term}的结论是「${conclusion}」` : `${term}的类型是「${subject}」`}，当前目标是「${goal.type}」。`,
        '要交给 Lean 的证据得能说明当前目标。规则的结论对上目标时，规则还需要的条件才值得继续检查。',
        '请 Lean 检查修改，观察类型不匹配是否消失，或是否出现新的前提目标。',
        ['读完两句话，它们说的是同一件事吗？', '你手里的证据最后能说明哪句话？', '题目给的哪条条件更接近目标？'],
        [conclusion ? `把规则的结论「${conclusion}」和 InfoView 里「${goal.type}」摆在一起读。`
          : `在左侧报错行找到${term}。它的类型是「${subject}」，对照 InfoView 中的「⊢ ${goal.type}」。`,
          `若${term}的类型有箭头，先读最后一个箭头右边的结论，再与「${goal.type}」比较。`,
          `在 InfoView 的已知条件中找类型为「${goal.type}」的证据，或找结论为「${goal.type}」的规则。`]);
    } else if (/^Unknown (?:identifier|constant|tactic)\b/i.test(diagnostic.trim())) {
      const name = diagnostic.match(/^Unknown (?:identifier|constant|tactic)\s+`([^`\n]+)`/i)?.[1];
      hint = steps('先核对报错里的名字', name ? `Lean 在这里找不到「${name}」。` : 'Lean 在当前位置找不到报错里写的名字。',
        '当前能用的名称取决于局部条件、命名空间和导入。',
        '先确认找不到名称的报错已消失，再对照新出现的类型或目标。',
        ['红线标出的是哪个名字？', '这个名字来自题目条件，还是课程里已有的定义？', '它在定义处的完整名字怎么写？'],
        [name ? `选中「${name}」，和题目或定义逐字对照，检查大小写、下划线和最后一个字母。` : '对照定义或题目，逐字检查红线里的大小写和下划线。',
          '如果它是一个局部条件，找找当前 InfoView 里有没有这一项。否则去看定义所在的命名空间。',
          '用编辑器补全或跳转到定义核对拼写，再让 Lean 检查。']);
    } else if (kind === 'unsolved_goals') {
      const known = goal?.hypotheses.find(h => h.type === goal.type && !h.name.includes('✝'));
      const count = snapshot?.goals.length ?? 0;
      const remaining = !goal ? 'Lean 报告证明结束时还有目标。'
        : count > 1 ? `还有 ${count} 个目标。先证明第一个「${goal.type}」。` : `还有目标没证完。现在要证明的是「${goal.type}」。`;
      hint = known && goal ? steps('已知条件可以证明当前目标', `${remaining}已有条件「${known.name} : ${known.type}」。`,
        `「${known.name} : ${known.type}」表示你已经有了一份「${goal.type}」的证据。exact 可以把现成的证据交给 Lean。`,
        count > 1 ? '检查第一个目标是否消失，再看剩下的目标。' : '看尝试区是否显示“没有剩余目标”。通过后把这一步写回原证明的下一行。',
        [`你现在要证明「${goal.type}」。已知条件里，谁的冒号右边也写着「${goal.type}」？`,
          `「${known.name} : ${known.type}」里，哪一边是证据的名字？`,
          'exact 后面该交给 Lean 的是证据的名字，还是要证明的命题？'],
        [`保留已经写好的步骤。在 InfoView 找到条件「${known.name} : ${known.type}」，它正好证明「${goal.type}」。`,
          `把「${known.name} : ${known.type}」和「⊢ ${goal.type}」放在一起读，看看两边要求的类型能不能对上。`,
          `点「在尝试区试一步」。输入 exact，空一格后填入条件名「${known.name}」。`])
        : steps('看还有哪句话要证明', remaining,
        '引入条件或拆开目标以后，证明还可能有下一步。剩余目标会告诉你需要交出什么证据。',
        '补完一步后回到 InfoView，看它还剩哪条目标。',
        ['报错里第一个 ⊢ 后面写着哪个命题？', 'InfoView 里的已知条件中，有哪条的类型和第一个目标相同？', '哪条已知规则的结论和第一个目标相同？'],
        [goal ? `先看「⊢ ${goal.type}」。只针对这一条，在已知条件里找能用上的证据。` : '读报错里 ⊢ 后面的句子，把它当作当前的小题。',
          '对照报错列出的已知条件，检查有没有类型和目标相同的证据。',
          '若找不到同类型的证据，查看有没有一条规则的结论等于第一个目标。使用规则后，再检查它需要的前提。']);
    } else if (/^Tactic `decide` proved that the proposition[\s\S]*\bis false\b/i.test(diagnostic.trim())) {
      hint = steps('检验命题写得对不对', 'Lean 算出这里的命题为假。',
        '当式子两边算出的结果不同，或某个条件不成立，换一种证明指令也无法让这条命题成立。',
        '对照原题修正目标后，重新运行 Lean，检查它是否仍判为假。',
        ['把目标代入计算，得到什么？', '哪一个数字或关系和原题不一样？', '改完后，原来的反例还成立吗？'],
        ['先算目标里的具体数值，再读等号或不等号。',
          '把这行命题和题目要求逐字对照，核对数字和比较方向。',
          '只修正和原题不一致的一处，再让 Lean 计算一次。']);
    } else if (/^unexpected (?:token|end of input)\b/i.test(diagnostic.trim())) {
      const closer = diagnostic.match(/expected '([)\]}])'/)?.[1];
      const opener = closer === ')' ? '(' : closer === ']' ? '[' : '{';
      hint = closer ? steps('看看括号有没有配成对', `Lean 读到报错处时，还在等一个「${closer}」或其他后续符号。`,
        `写了「${opener}」以后，Lean 要知道这一段到哪里结束。红线可能出现在下一行。`,
        '看这条语法报错是否消失。如果还有新的报错，再看它指向哪里。',
        [`离红线最近的「${opener}」，有配对的「${closer}」吗？`, '这一对括号应该把哪一段包起来？', '你要包住的最后一项在哪里结束？'],
        [`从红线往前找「${opener}」。用手指从那里读到行尾，看看有没有「${closer}」。`,
          `点一下「${opener}」，看编辑器有没有同时标出另一边的「${closer}」。`,
          `如果这段已经写全，只在它的末尾补一个「${closer}」，再看红线。`])
        : steps('找还没写完的地方', 'Lean 在读这行语法时遇到了意外内容。',
        '漏写一个括号或符号时，报错常出现在它后面的下一个位置。',
        '只修改这一处，看看语法报错是否消失，以及 Lean 接下来读到了什么。',
        ['红线前面有没有一对没配齐的括号？', '出错符号前，上一句已经写完整了吗？', '哪一处最先偏离课程里的写法？'],
        ['从红线向左看，把括号和中括号逐对核对。',
          '从当前命令的开头顺着读一遍，看看是否少了分隔符或一行内容。',
          '找课程里同一种写法，只对照从命令开头到红线的这一段。']);
    }
  }
  const issue = !hint && snapshot && milIssue(snapshot);
  if (issue) {
    const [title,text] = guidance[issue];
    return {sessionId:'', status:'hint', title, text, layer, canAdvance:false, box,
      originalDiagnostic:diagnostic, guidanceSource:'lean-diagnostic'};
  }
  if (hint) return { sessionId: '', ...hint, status: 'hint', layer, canAdvance: layer < 3,
    box, originalDiagnostic: diagnostic, guidanceSource: 'lean-diagnostic' };
  return { sessionId: '', status: 'unknown', layer: 0, canAdvance: false, box, originalDiagnostic: diagnostic,
    title: '先从报错处下手', text: diagnostic
      ? '展开下方的 Lean 原始报错。先读第一句，再回到红线处，只检查它点名的那一项。'
      : '把光标放到 Lean 标出的红线处重新分析，先确认是哪一行报错。' };
}

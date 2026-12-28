import type { BoxSpec, Diagnosis, EverydayExercise, HintViewModel, ReasoningBoard } from './types';

type Check = ReasoningBoard['check'];
function board(title: string, leftLabel: string, left: string, relation: string, rightLabel: string, right: string,
  check: Check): ReasoningBoard {
  return { title, left: { label: leftLabel, value: left }, right: { label: rightLabel, value: right }, relation, check };
}

// Only teach relationships confirmed by the selected Lean expression and the
// diagnosis. In particular the text printed for a goal is never parsed as Lean.
export function reasoningBoard(d: Diagnosis, box: BoxSpec, clean: (value: string) => string,
  exercise?: EverydayExercise): ReasoningBoard | undefined {
  const id = d.rule?.id, f = d.facts;
  const read = (key: string) => {
    const raw = f[key];
    return typeof raw === 'string' && raw.length <= 160 && !/[\r\n`]/.test(raw) && clean(raw) === raw ? raw : '';
  };
  const target = box.target;
  if (!target || target.length > 320 || f.rwLocation === 'multiple' || f.simpLocation === 'multiple') return;
  if (exercise?.implication) {
    const { premise: p, conclusion: q } = exercise.implication;
    if (clean(p) !== p || clean(q) !== q) return;
    if (f.implicationKind === 'converse') {
      return board('比较两个箭头', '手里的规则', p+' → '+q, '对照', '要证明的方向', target, {
        question: '要证明目标里的箭头，先假设哪一句成立？', right: q, wrong: p,
        nudge: '看目标那张卡。把箭头左边的一句接在“如果”后面。',
        explanation: `从 ${q} 出发，要得到 ${p}。手里这条规则方向相反，找找题目有没有另外的依据。`,
      });
    }
    return board('把规则拆成两步', '要给出的条件', p, '→', '能得到的结论', q, {
      question: `用这条规则证明 ${q}，Lean 接下来会要求你证明什么？`,
      right: '⊢ '+p, wrong: '⊢ '+q, nudge: `${q} 是结果。再看箭头左边，规则还在等什么？`,
      explanation: exercise.transfer.explanation,
    });
  }
  const a = read('andLeft'), b = read('andRight');
  if (id === 'simp.remaining_conjunction' && a && b) {
    return board('把目标拆成两问', '第一问', a, '且', '第二问', b, {
      question: '要证明整个合取，应该准备哪些证据？', right: '分别证明两边', wrong: '选一边证明就够了',
      nudge: '把 ∧ 读成“而且”。如果只知道第一句，第二句有依据吗？',
      explanation: '把目标拆成两个子目标。先看第一问能否用已有条件解决，再处理第二问。',
    });
  }
  if (id === 'simp.remaining_forall' && f.forallNat === true) {
    return board('先读懂“任意”', '原题要求', target, '范围', '要覆盖的对象', '所有自然数', {
      question: '证明开头应当选怎样的自然数？', right: '任取一个，值不固定', wrong: '固定为 0 就够了',
      nudge: '只知道 0 满足条件，1 和 2 呢？', explanation: '先引入一个任意的自然数。看 Lean 留下的目标能否在不限定它的值时成立。',
    });
  }
  const lhs = read('eqLeft'), rhs = read('eqRight'), pattern = read('rwPattern');
  const replacement = read('rwReplacement');
  if (id === 'rw.reverse_direction' && f.rwOnlyReplacementPresent === true && f.rwLocation === 'goal'
    && pattern && replacement && target.includes(replacement) && !target.includes(pattern)) {
    return board('选对改写的起点', '当前方向要找', pattern, '→', '准备换成', replacement, {
      question: `在目标「${target}」里，下面哪个式子已经出现？`, right: replacement, wrong: pattern,
      nudge: `在目标里逐项找「${pattern}」和「${replacement}」，选原样出现的式子。`,
      explanation: `把改写方向反过来，Lean 就会找「${replacement}」，把它换成「${pattern}」。`,
    });
  }
  const factor = read('distributedFactor'), side = f.factorSide;
  if (!lhs || !rhs || !target.includes(lhs) || !target.includes(rhs)) return;
  if (['rw.distributive_side','algebra.ring_identity','simp.algebraic_normalization'].includes(id ?? '')
    && factor && (side === 'left' || side === 'right')) {
    const left = side === 'left';
    const result = board('展开括号，保持因子顺序', '等号左边', lhs, '=', '等号右边', rhs, {
      question: `展开以后，${factor} 应该在每个乘积的哪一边？`,
      right: left ? '都在左边' : '都在右边', wrong: left ? '都在右边' : '都在左边',
      nudge: `先只看第一个乘积。${factor} 在乘号前面还是后面？再检查第二个。`,
      explanation: `${factor} 原来在括号${left ? '左' : '右'}边，分别相乘时也留在这一侧。分配律不会交换因子，选规则时先对准这一侧。`,
    });
    if (id === 'rw.distributive_side' && pattern) result.pattern = pattern;
    return result;
  }
  if (id === 'rw.identity_side' && f.targetIdentity === 'inv' && f.rwIdentityFamily === 'inv'
    && (f.inverseSide === 'left' || f.inverseSide === 'right') && pattern && f.rwReverse === false) {
    const left = f.inverseSide === 'left';
    return board('对齐逆元的位置', '原式中要化简的部分', lhs, '对照', '当前规则要找的形状', pattern, {
      question: '原式中带 ⁻¹ 的那一项在乘号哪边？', right: left ? '左边' : '右边', wrong: left ? '右边' : '左边',
      nudge: '先看原式，找到上标 ⁻¹。再把两张卡从左到右各读一次。',
      explanation: '在群里，两种顺序都能消成 1，但改写规则要匹配眼前的顺序。找一条逆元位置和原式相同的规则。',
    });
  }
  if (id === 'algebra.identities' && f.targetIdentity === 'inv' && (f.inverseSide === 'left' || f.inverseSide === 'right')) {
    return board('从乘积到单位元', '等号左边', lhs, '=', '等号右边', rhs, {
      question: '要说明这个乘积等于 1，需要用到什么？', right: '一个元素与它的逆元相消', wrong: '只把两个因子交换位置',
      nudge: '交换位置以后，乘积会自动变成 1 吗？看看哪个因子带了逆号。',
      explanation: '等号左边是一个元素和它的逆元相乘。根据逆号的位置，选取对应方向的消去规则，再看 Lean 是否接受。',
    });
  }
  const first = read('inverseFirst'), last = read('inverseLast');
  if (id === 'algebra.group_identity' && first && last && first !== last) {
    return board('看清乘积取逆的顺序', '等号左边', lhs, '=', '等号右边', rhs, {
      question: `把 (${first} * ${last})⁻¹ 展开，哪一个逆元排在前面？`, right: last+'⁻¹', wrong: first+'⁻¹',
      nudge: `在 ${first} * ${last} 后面接上它的逆元。要让 ${last} 和自己的逆元挨着，先接谁？`,
      explanation: `先接 ${last}⁻¹，让 ${last} 和它相消，再接 ${first}⁻¹。按这个顺序展开等号右边的末项，再比较两边。`,
    });
  }
  if (id === 'term.reversed_relation' && f.subjectTypeHead === 'Eq' && read('subjectType')) {
    return board('对照等号两边', '已有的等式', read('subjectType'), '对照', '当前目标', target, {
      question: '要让已有等式对上目标，需要调整什么？', right: '等号两边的顺序', wrong: '只换其中一项的值',
      nudge: '已有等式的左边，在目标的哪一边？', explanation: '等式有对称性。把已有等式的方向反过来，再逐项对照目标。',
    });
  }
  if (id === 'induction.generalize_parameter' && f.usesInductionHypothesis === true && pattern && pattern !== lhs) {
    return board('归纳假设能用在这里吗？', '归纳假设能匹配', pattern, '对照', '当前等号左边', lhs, {
      question: '要让归纳假设也能用于变化后的参数，归纳前该怎么处理它？',
      right: '允许它取不同的值', wrong: '固定为原来的值',
      nudge: '从左往右比较两次调用。哪个位置换成了新的表达式？',
      explanation: '归纳假设里固定的参数不能随意换值。回到归纳开始的地方，让假设对这个参数的任意取值都成立。',
    });
  }
  if (id === 'rw.occurrence_selection' && pattern) {
    return board('先找完整的一处', '要找的模式', pattern, '对照', '改写范围', target, {
      question: '选择第几处改写时，应该数什么？', right: '匹配整个模式的位置', wrong: '某个符号出现的次数',
      nudge: '只出现一个相同的运算符，能确定两边的项都对上了吗？',
      explanation: '按整个模式检查位置。先只试第一处，观察实际发生替换的是哪一段。',
    });
  }
  const regroup = id === 'rw.associate_left' || id === 'rw.associate_right'
    || (id === 'rw.reverse_direction' && exercise && f.addGrouping);
  if (regroup && pattern) {
    return board('区分换括号和换顺序', '等号左边', lhs, '对照', '当前规则要找的形状', pattern, {
      question: '只用结合律，什么一定保持不变？', right: '各项的先后顺序', wrong: '先计算的两项',
      nudge: '先遮住括号，按顺序读出每一项。再把括号移到另一组。',
      explanation: '结合律只改变哪两项先算。把想处理的两项括在一起，再检查是否还要单独交换位置。',
    });
  }
  if (exercise && f.targetIdentity === 'zero' && pattern) {
    return board('零放在哪边？', '要换掉的部分', lhs, '对照', '当前规则要找的形状', pattern, exercise.transfer);
  }
}

// Narrow broad rule templates when the board identifies a concrete operation.
// The same action appears in chat, on the board, and in the hint history.
export function alignBoardHint(view: HintViewModel, d: Diagnosis): void {
  const panel = view.board;
  if (!panel) return;
  const id = d.rule?.id, i = view.layer - 1;
  view.why = panel.check.explanation;
  if (id === 'algebra.group_identity') {
    view.question = ['等号右边，⁻¹ 作用在哪一段上？','乘积取逆时，哪一项要先和自己的逆元相消？','展开末尾的逆元后，两边因子的顺序一样吗？'][i];
    view.nextStep = ['圈出右边最后一个括号，把里面的两个因子依次读出来。','在纸上把原乘积和它的逆元连起来，先让中间的一对相消。','用乘积取逆的规则展开右边末项。保持因子顺序，再用结合律对齐括号。'][i];
    view.text = '最后的逆号作用于整个乘积。分别取逆时，注意两项的顺序。';
  } else if (id === 'rw.distributive_side') {
    view.nextStep = ['把原式和当前规则放在一起看。两处括号外的因子在同一侧吗？','在编辑器里查看这条规则的类型。找到乘号，再看它要求括号放在哪边。','换用括号位置与原式相同的分配律。保留因子顺序，在尝试区只检查这一步。'][i];
    view.verification = '核对展开后的两个乘积，原来括号外的因子都应该在原来那一侧。再看 Lean 是否还留下目标。';
  } else if (id === 'rw.identity_side' || id === 'rw.orientation_mismatch') {
    const symbol = d.facts.targetIdentity === 'inv' ? '逆号 ⁻¹' : '零';
    view.nextStep = [`在原式和当前规则里各找一次${symbol}，比较它们在运算符的哪一边。`,
      `打开「查看目标和类型对照」，核对规则要找的式子里${symbol}在运算符哪边。`,
      `只换方括号里的规则，选一条${symbol}位置与原式一致的。保持原式的顺序。`][i];
    view.verification = '检查 Lean 是否找到了原式中的这一段，再看等号两边是否已经一致。';
  } else if (id === 'rw.reverse_direction' && d.facts.rwOnlyReplacementPresent) {
    const { left: { value: pattern }, right: { value: replacement } } = panel;
    const flip = d.facts.rwReverse === true ? '删掉' : '加上';
    view.question = [
      `目标里出现的是「${pattern}」还是「${replacement}」？`,
      `要把「${replacement}」换成「${pattern}」，Lean 应该先找哪个式子？`,
      `改写后，目标里原来写「${replacement}」的地方会变成什么？`,
    ][i];
    view.nextStep = [
      `在右侧「目标」里找「${replacement}」。当前改写的方向会去找「${pattern}」，所以匹配失败。`,
      `看左侧报错行的方括号。${flip}等式前的 ←，Lean 就会先找「${replacement}」。`,
      `点「在尝试区试一步」，粘贴报错行的命令，在方括号内${flip}等式前的 ←，再点「用 Lean 检查」。`,
    ][i];
    view.verification = `检查「修改后」里原来写「${replacement}」的位置是否变成「${pattern}」，或改写是否直接完成了目标。`;
  } else if (id === 'rw.reverse_direction' && d.facts.addGrouping) {
    view.nextStep = ['在等号左边补出省略的括号。连续三个数相加时，默认先算前两项。','看当前方向要找的那一组括号。把它和等号左边实际的分组对照。','只改变结合律的使用方向。再看括号移到了哪两项，是否还要调整项的顺序。'][i];
    view.verification = '对照改写前后，三项的顺序应该保持不变。再看等号两边还差哪一步。';
  }
}

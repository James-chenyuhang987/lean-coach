import { t } from '../i18n';

type Part = { code: string; text: string };
type Reading = { summary: string; parts: Part[]; example?: string; unknown?: boolean };
type Context = Record<string, string>;

// Keep slices of the original source for highlighting. Only divide at the outer
// level: e.g. the comma in a pair or the semicolon in a nested proof stays put.
function separators(s: string, pattern: RegExp) {
  const tokens = new RegExp(String.raw`"(?:\\.|[^"\\])*(?:"|$)|«[^»]*(?:»|$)|'(?:\\.|[^'\\])'|[()\[\]{}⟨⟩⦃⦄]|(${pattern.source})`, 'gu');
  const out: { at: number; op: string }[] = [];
  let level = 0;
  for (const m of s.matchAll(tokens)) {
    if (m[1]) {
      if (!level) out.push({ at: m.index!, op: m[0] });
    } else if ('([{⟨⦃'.includes(m[0])) level++;
    else if (')]}⟩⦄'.includes(m[0])) level--;
  }
  return out;
}

/** Offsets into a comment-masked statement. Keep the declaration and its
 * inline proof separate, but skip the operators when stepping through tactics. */
export function readingBreaks(code: string) {
  const stops = [0];
  if (!code.includes(';') && !code.includes('by')) return stops;
  for (const {at, op} of separators(code, /:=\s*by(?=\s)|<;>|;/)) {
    const start = at + op.length;
    const next = code.slice(start).search(/\S/u);
    if (next >= 0 && !/^(?:<;>|;)/.test(code.slice(start + next))) stops.push(start + next);
  }
  return stops;
}

function cut(s: string, pattern: RegExp) {
  const mark = separators(s, pattern).at(0);
  return mark && { ...mark, left: s.slice(0, mark.at).trim(), right: s.slice(mark.at + mark.op.length).trim() };
}

/** Position of the outer value, ignoring := in parameters, strings and attributes. */
export function proofBodyOffset(header:string) {
  const assignment=cut(header,/:=/);
  if(assignment)return header.length-assignment.right.length;
}

function split(s: string, pattern: RegExp) {
  const result: string[] = [];
  let start = 0;
  for (const { at, op } of separators(s, pattern)) {
    result.push(s.slice(start, at).trim());
    start = at + op.length;
  }
  return [...result, s.slice(start).trim()].filter(Boolean);
}

function typeName(s: string) {
  const names: Record<string, string> = {
    Nat: '自然数', 'ℕ': '自然数', Int: '整数', 'ℤ': '整数', Real: '实数', 'ℝ': '实数',
    Prop: '命题', Type: '类型', Bool: '布尔值', String: '字符串'
  };
  return Object.hasOwn(names, s) ? t(names[s], s) : s;
}

const relations: Record<string, [string, string]> = {
  '→': ['可以推出', 'implies'], '↔': ['当且仅当', 'if and only if'],
  '∧': ['并且', 'and'], '∨': ['或者', 'or'], '=': ['等于', 'equals'], '≠': ['不等于', 'is not equal to'],
  '<': ['小于', 'is less than'], '>': ['大于', 'is greater than'], '≤': ['小于或等于', 'is at most'],
  '≥': ['大于或等于', 'is at least'], '∈': ['属于', 'belongs to'], '∉': ['不属于', 'does not belong to'],
  '⊆': ['包含于', 'is a subset of'], '∣': ['整除', 'divides']
};
const dataType = /^(?:Nat|Int|Real|Bool|String|List|Type|Prop|ℕ|ℤ|ℝ)(?:\s|$)/;

// This is a short reading of common notation, never an inferred Lean type.
function say(s: string, depth = 0): string {
  if (depth > 6 || s.length > 500) return s;
  if (/^[∀∃]/.test(s)) {
    const q = cut(s.slice(1), /,/);
    if (q && q.left && q.right) {
      const b = cut(q.left, /:/);
      const x = b ? t(`${typeName(b.right)} ${b.left}`, q.left) : ' ' + q.left;
      const body = say(q.right, depth + 1);
      return s[0] === '∀' ? t(`对任意${x}，${body}`, `for every ${x}, ${body}`)
        : t(`存在${x}，使得${body}`, `there exists ${x} such that ${body}`);
    }
    return s;
  }
  const marks = separators(s, /→|↔|∨|∧|≠|≤|≥|∈|∉|⊆|∣|(?<![:=<>!])=(?![=>])|(?<![-=<>])[<>](?![=>])/);
  const mark = ['→','↔','∨','∧'].map(op => marks.find(m => m.op === op)).find(Boolean) ?? marks[0];
  if (s.startsWith('¬') && (!mark || !'→↔∨∧'.includes(mark.op)))
    return t(`「${say(s.slice(1).trim(), depth + 1)}」不成立`, `not (${say(s.slice(1).trim(), depth + 1)})`);
  if (mark) {
    const left = s.slice(0, mark.at).trim(), right = s.slice(mark.at + mark.op.length).trim();
    if (!left || !right) return s;
    if (mark.op === '→' && (dataType.test(left) || dataType.test(right)))
      return t(`接收 ${left}、返回 ${right} 的函数`, `a function from ${left} to ${right}`);
    return say(left, depth + 1) + ' ' + t(...relations[mark.op]) + ' ' + say(right, depth + 1);
  }
  const succ = /^(?:Nat\.succ\s+([^\s]+)|([\p{L}\p{N}_']+)\.succ)$/u.exec(s);
  if (succ) return t(`${succ[1] ?? succ[2]} 的后继（下一个自然数）`, `the successor of ${succ[1] ?? succ[2]}`);
  return typeName(s);
}

function read(code: string, env: Context, depth: number, activeTactic?:string): Reading {
  const parts: Part[] = [];
  const add = (code: string, text: string) => { if (code) parts.push({ code, text }); };
  const finish = (summary: string, example?: string): Reading => ({ summary, parts, ...(example ? { example } : {}) });
  const local = (name: string) => Object.hasOwn(env, name) ? env[name] : undefined;
  const nested = (s: string, context = env) => read(s, context, depth + 1, activeTactic);
  if (!code || depth > 8 || code.length > 8000)
    return finish(t('选中一条较短的 Lean 语句，可以逐段阅读。', 'Select a shorter Lean statement to read its parts.'));

  if (code.startsWith('·')) {
    add('·', t('只处理当前这一个分支。', 'Focus on one branch.'));
    const rest = code.slice(1).trim();
    if (!rest) return finish(parts[0].text);
    const body = nested(rest);
    parts.push(...body.parts);
    return finish(t('在这个分支里，', 'In this branch, ') + body.summary, body.example);
  }
  const words = split(code, /\s+/);
  const head = /^(rw|erw|rewrite|simp)(?=\[)/.exec(code)?.[1] || words[0];
  const rest = code.slice(head.length).trim();
  const args = head === words[0] ? words.slice(1) : split(rest,/\s+/);
  if (head === 'by' && rest) {
    const body = nested(rest);
    return { ...body, parts: [{ code: head, text: t('开始分步骤证明或构造一个值。','Start a tactic block.') }, ...body.parts] };
  }
  const branch = (head === '|' || head === 'case') ? cut(rest, /=>/) : undefined;
  if (branch?.left) {
    const summary = t(`这里单独处理 ${branch.left} 这一种情况。`, `Handle the case ${branch.left} separately.`);
    add(code.slice(0,code.length - rest.length + branch.at).trim(),summary);
    add('=>', t('后面是这个分支要做的事。','The body of this case follows.'));
    if (branch.right) {
      const body = nested(branch.right);
      parts.push(...body.parts);
      return finish(summary + ' ' + body.summary,body.example);
    }
    return finish(summary);
  }
  const declaration = /^(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|public|noncomputable|local)\s+)*(theorem|lemma|example|def|abbrev|variable|variables|have|let|suffices)(?=\s|[:({\[]|$)/.exec(code);
  // A semicolon following a local binding starts the next tactic. In a
  // declaration with an inline proof, it belongs to the body after "by".
  const chain = separators(code, /<;>|;/);
  if (declaration && !(chain.length && /^(have|let|suffices)$/.test(declaration[1]))) {
    const kind = declaration[1], tail = code.slice(declaration[0].length).trim();
    const value = cut(tail, /:=/);
    const signature = value ? value.left : tail;
    const typed = cut(signature, /:(?!:)/);
    const inputs = split(typed ? typed.left : signature, /\s+/);
    const vars = /^variables?$/.test(kind);
    const name = !vars && kind !== 'example' && inputs[0] && !/^[({\[⦃]/.test(inputs[0]) ? inputs.shift()! : '';
    const key = name ? code.slice(0, code.length - tail.length + name.length) : declaration[0];
    const goal = typed?.right ?? '', meaning = say(goal), rhs = value?.right ?? '';
    const label = name || t('这条结论', 'this result');
    const subject = goal ? t(`「${meaning}」`, meaning) : t('右边的内容', 'the supplied term');
    let summary: string;
    if (vars) summary = t('这里声明接下来会用到的变量或条件。', 'Declare variables or assumptions for the following declarations.');
    else if (kind === 'have' && name && goal && !dataType.test(goal))
      summary = t(`把${subject}的证明取名为 ${name}，后面可以直接用 ${name} 引用它。`, `Name the evidence for ${subject} ${name} so you can refer to it later.`);
    else if (kind === 'have') summary = name
      ? t(`把${subject}记作 ${name}，后面可以用这个名字引用它。`, `Give ${subject} the name ${name} to use later.`)
      : t(`在当前证明里补充${subject}。`, `Introduce ${subject} in this proof.`);
    else if (kind === 'let' || kind === 'def' || kind === 'abbrev')
      summary = t(`给${goal ? `类型为 ${meaning} 的` : ''}表达式取名 ${label}。`, `Define ${label}${goal ? ' with type ' + meaning : ''}.`);
    else if (kind === 'suffices') summary = t(`先说明有了${subject}就足够，再证明它。`, `Show that ${subject} suffices, then prove it.`);
    else if (kind === 'example' && dataType.test(goal) && !/[=≠<>≤≥∧∨↔∈∉⊆⊂∣]/.test(goal))
      summary = t(`这个例子要给出一个类型为 ${goal} 的值。`, `This example calls for a value of type ${goal}.`);
    else summary = t(`${kind === 'example' ? '这个例子' : '这条定理'}要证明${subject}。`, `The aim is to prove ${subject}.`);
    add(key, kind === 'have' || kind === 'let' ? (name
      ? t(`在这里引入一个局部名称 ${name}。`, `Introduce a local name, ${name}.`)
      : t('在这里引入一个局部值或结论。', 'Introduce a local value or result.'))
      : vars || kind === 'suffices' ? summary
      : name ? t(`声明一个叫 ${name} 的${/^(theorem|lemma)$/.test(kind) ? '定理' : '定义'}。`, `Name this declaration ${name}.`)
        : t('举一个不需要取名的例子。', 'Start an unnamed example.'));
    const context = { ...env };
    for (const input of inputs) {
      const binder = cut(input.replace(/^[({\[⦃]|[)}\]⦄]$/g, ''), /:/);
      if (binder) {
        for (const id of binder.left.split(/\s+/)) context[id] = binder.right;
        const names = binder.left.split(/\s+/).join('、');
        const desc = typeName(binder.right);
        const arrow = cut(binder.right, /→/);
        const assumption = context[binder.right] === 'Prop' || (arrow && context[arrow.left] === 'Prop' && context[arrow.right] === 'Prop') || /[=≠∧∨<>≥≤∈↔]/.test(binder.right);
        add(input, assumption ? t(`假设「${say(binder.right)}」成立，用 ${names} 指代相应的证据。`, `Assume ${say(binder.right)} with evidence named ${binder.left}.`)
          : t(`给定${desc === binder.right ? '类型为 ' + desc + ' 的参数' : desc} ${names}。`, `Take ${binder.left} of type ${binder.right}.`));
      } else if (input.startsWith('[')) add(input,t('让 Lean 自动寻找满足方括号里要求的实例。','Ask Lean to find an instance of this type class.'));
      else add(input, t(`这里给出参数或条件 ${input}。`, `Supply the parameter or assumption ${input}.`));
    }
    if (typed && goal) add(signature.slice(typed.at), /^(theorem|lemma)$/.test(kind)
      ? t(`需要证明${subject}。`, `The proposition to prove is ${meaning}.`)
      : t(`这里要求的类型或命题是${subject}。`, `The required type or proposition is ${meaning}.`));
    if (value) {
      const body = /^(by)(?=\s|$)/.test(rhs);
      add(body ? tail.slice(value.at, tail.length - rhs.length + 2) : ':=', body ? t('接下来分步骤构造证明或给出值。', 'Use tactics to construct the required term.')
        : t('右边给出具体的值或证明。', 'The value or proof follows.'));
      if (body && rhs.length > 2) parts.push(...nested(rhs.slice(2).trim(), context).parts);
      else if (rhs && !body) {
        const [fn, ...xs] = split(rhs, /\s+/);
        add(rhs, xs.length && /^[\p{L}_][\p{L}\p{N}_.']*$/u.test(fn) && xs.every(x => /^[\p{L}\p{N}_(⟨]/u.test(x))
          ? t(`把 ${xs.join('、')} 交给 ${fn}，用得到的结果。`, `Apply ${fn} to ${xs.join(', ')} and use the result.`)
          : t(`这里给出的是 ${rhs}。`, `Use ${rhs} here.`));
      }
    }
    return finish(summary);
  }

  if (chain.length) {
    const summaries: string[] = [];
    let start = 0;
    for (const { at, op } of [...chain, { at: code.length, op: '' }]) {
      const action = code.slice(start, at).trim();
      if (action) {
        // The live context belongs to one tactic. A preceding rewrite or
        // introduction can change the meaning of a name on the same line.
        const result = nested(action,activeTactic && activeTactic!==action ? {} : env);
        add(action, result.summary);
        summaries.push(result.summary);
      }
      if (!op) break;
      const each = op === '<;>';
      add(op, each ? t('对前一步产生的每个子目标都执行右边的操作。', 'Run the next tactic on each goal just produced.')
        : t('接着执行下一步。', 'Continue with the next step.'));
      summaries.push(each ? t('接下来对每个新目标做同一件事，', 'For each new goal, ') : t('然后，', 'Then, '));
      start = at + op.length;
    }
    return finish(summaries.join(''));
  }

  const equation = cut(code, /:=/);
  if (equation && cut(equation.left, /[=≠≤≥<>↔∣]/)) {
    const claim = say(equation.left).replace(/^_ /, t('上一步的结果 ', 'the previous result '));
    add(equation.left,t('这里写出这一步要得到的关系。','This is the relation to establish in this step.'));
    add(':=',t('右边给出这一步的依据。','The justification follows on the right.'));
    if (/^by(?:\s|$)/.test(equation.right)) parts.push(...nested(equation.right).parts);
    else add(equation.right,t(`用 ${equation.right} 说明这个关系成立。`,`Use ${equation.right} to justify this relation.`));
    return finish(t(`这一步要说明「${claim}」。`,`This step establishes that ${claim}.`));
  }

  if ((head === 'exact' || head === 'refine') && rest.startsWith('⟨') && rest.endsWith('⟩')) {
    const fields = split(rest.slice(1,-1), /,/);
    add(head,head === 'exact' ? t('把组合好的结果交给 Lean 核对。','Give Lean the combined term to check.')
      : t('先写出结构，留下的空位稍后补齐。','Provide the structure and leave holes for later.'));
    fields.forEach((field,i)=>{
      const type = local(field);
      add(field, /^(?:\?_?|_)$/.test(field) ? t('这里先留空，稍后再填。','Leave this part for later.')
        : t(`第 ${i+1} 部分用 ${field}${type ? '，它的类型是「'+say(type)+'」' : ''}。`,
          `Use ${field} for part ${i+1}${type ? ', of type '+say(type) : ''}.`));
    });
    return finish(t(`把尖括号里的 ${fields.length} 个部分依次组合起来，构造目标要求的结果。`,
      `Combine the ${fields.length} parts in angle brackets in order to build the required term.`));
  }

  if (head === 'rw' || head === 'rewrite' || head === 'erw') {
    const location = cut(rest, /\s+at\s+/);
    const target = !location ? t('目标', 'the goal') : location.right === '*' ? t('所有条件和目标', 'all hypotheses and the goal')
      : t('条件 ' + location.right, 'hypotheses ' + location.right);
    const list = location?.left ?? rest;
    const rules = split(list.replace(/^\[|\]$/g, ''), /,/);
    add(head, t('用等式或等价关系替换匹配的部分。', 'Rewrite matching expressions with an equality or equivalence.'));
    for (const rule of rules) {
      const name = rule.replace(/^(?:←|<-)\s*/, ''), reverse = rule !== name;
      const type = local(name);
      const eq = type && !cut(type, /→|∧|∨|∀|∃|¬/) && cut(type, /(?<![:=<>!])=(?![=>])|↔/);
      const [from, to] = eq ? (reverse ? [eq.right, eq.left] : [eq.left, eq.right]) : [];
      add(rule, from && to ? t(`把 ${from} 换成 ${to}。`, `Replace ${from} with ${to}.`)
        : reverse ? t(`反过来用 ${name}，从右往左替换。`, `Use ${name} from right to left.`)
          : t(`按 ${name} 从左往右替换。`, `Use ${name} from left to right.`));
    }
    if (location) add((location.op + location.right).trim(), t(`改写的位置是${target}。`, `Rewrite in ${target}.`));
    if (rules.length === 1) return finish(t(`在${target}${location && location.right !== '*' ? ' ' : ''}中，${parts[1].text}`, `In ${target}, ${parts[1].text}`));
    return finish(t(`在${target}中，按顺序用方括号里的规则替换匹配的部分。`,
      `Rewrite matching expressions in ${target} using ${rules.join(', ')}.`));
  }

  const kind = head === 'simp' && args[0] === 'only' ? 'simp only' : head;
  const item = local(rest);
  const meanings: Record<string, [string,string]> = {
    by: ['接下来用一连串步骤给出证明或构造值。','Use a sequence of tactics to construct a proof or value.'],
    intro: ['把要讨论的对象或前提引入证明，并给它们起名。','Introduce and name the next variables or assumptions.'],
    intros: ['把开头的变量和前提依次引入证明。','Introduce the initial variables and assumptions in order.'],
    exact: ['直接交出一个值或证明，让 Lean 核对它的类型是否符合当前目标。','Give Lean a term to check against the current goal.'],
    apply: ['从目标往回推，看看使用这条规则还需要哪些条件。','Work backwards from the goal to the premises of this rule.'],
    constructor: ['按目标的结构拆开证明，逐一补上需要的部分。','Try a constructor and work on its remaining requirements.'] as [string, string],
    trivial: ['让 Lean 尝试用简单规则或已有条件直接完成目标。','Try to close the goal using simple rules and assumptions.'],
    use: ['给出一个具体的例子，再检查它是否满足要求。','Supply a witness and check that it meets the requirements.'],
    obtain: ['从已有的证明中取出后面需要的对象或条件。','Extract values or facts from an existing proof.'],
    rcases: ['按写出的模式拆开已有条件，给各部分取名或分情况讨论。','Unpack the given evidence into named parts or cases.'],
    by_cases: ['把一个命题成立和不成立这两种情况分开证明。','Prove separate cases for a proposition and its negation.'],
    by_contra: ['用反证法，假设结论不成立，接下来要推出矛盾。','Assume the conclusion is false and derive a contradiction.'],
    contradiction: ['在当前条件里寻找互相矛盾的地方。','Look for a contradiction in the current assumptions.'],
    specialize: ['把具体参数代入一条已有的规则，用得到的特例替换它。','Apply a local rule to arguments and replace it with the resulting special case.'],
    change: ['把目标或条件换成按定义等价的写法。','Restate a goal or assumption in a definitionally equal form.'],
    revert: ['把指定的变量或条件从已知列表放回目标里。','Move local variables or assumptions back into the goal.'],
    unfold: ['按定义展开指定的名称。','Expand the named definitions.'],
    dsimp: ['按定义和计算规则化简表达式。','Simplify expressions by computation and definitional equality.'],
    simpa: ['化简后，尝试用现有证据直接证明目标。','Simplify and try to finish the goal with the available evidence.'],
    norm_num: ['计算式子中的数值，尝试解决剩下的数值关系。','Evaluate numerical expressions and try to settle the resulting relations.'],
    decide: ['让 Lean 计算这个命题的真假，并尝试用结果给出证明。','Try to prove the proposition by computing its decision procedure.'],
    admit: ['这里暂时跳过了证明，仍然需要补上。','This is a placeholder for a proof that still needs to be supplied.'],
    rfl: ['让 Lean 检查两边按定义计算后能否看作同一个式子。','Check whether the two sides agree by computation.'],
    assumption: ['在已有条件中找一条可以直接证明当前目标的证据。','Look for an assumption that proves the goal.'],
    ring: ['把两边整理成标准的多项式，尝试证明它们相等。','Normalize both sides as polynomials to try to prove equality.'],
    linarith: ['尝试把已有的等式和不等式按比例相加来推出结论。','Try to combine linear equalities and inequalities to prove the goal.'],
    omega: ['尝试自动解决自然数或整数的线性算术问题。','Try to solve a linear arithmetic problem over natural numbers or integers.'],
    aesop: ['让 Lean 自动搜索一系列能证明当前目标的步骤。','Search automatically for steps that prove the goal.'],
    simp: ['用常用的简化规则化简表达式。','Simplify expressions with the usual simplification rules.'],
    'simp only': ['只选用这里列出的简化规则，不自动加入默认引理。','Use the listed simplification rules without the default lemmas.'],
    cases: ['按给定对象可能的构造方式分类讨论。','Split into cases according to how the given object was constructed.'],
    induction: ['对给定对象做归纳，在递归的分支里可以使用归纳假设。','Use induction, with induction hypotheses in recursive cases.'],
    case: ['进入一个指定的证明分支。','Focus on a named case.'],
    show: ['换一个写法说明当前要证明的命题或需要的类型。','Restate the goal using the specified type.'],
    refine: ['先给出答案的结构，把暂时空下的部分留作小目标。','Supply the shape of a solution and leave holes as goals.'],
    left: ['选用第一个构造方式，例如证明“或”左边的命题。','Choose the first constructor, e.g. the left side of a disjunction.'],
    right: ['选用第二个构造方式，例如证明“或”右边的命题。','Choose the second constructor, e.g. the right side of a disjunction.'],
    sorry: ['这里暂时跳过了证明，仍然需要补上。','This is a placeholder for a proof that still needs to be supplied.'],
    calc: ['把一串等式或不等式接起来，逐步从起点推到终点。','Link a chain of relations, proving one step at a time.'],
    namespace: ['给接下来声明的名字加上共同的前缀。','Give subsequent declarations a common name prefix.'],
    section: ['开启一段可以共享变量或局部设置的代码。','Start a section with shared variables or local settings.'],
    end: ['结束当前的命名空间或代码区段。','Close a namespace or section.'],
    open: ['允许后面的代码省略命名空间前缀或使用局部记号。','Allow shorter names or scoped notation in subsequent code.'],
    import: ['载入模块，让后面的代码可以使用其中的定义和定理。','Import a module for use in later code.'],
    '#check': ['请 Lean 显示一个表达式的类型。','Ask Lean to display the type of an expression.'],
    '#eval': ['请 Lean 计算一个表达式的值。','Ask Lean to evaluate an expression.']
  };
  const known = Object.hasOwn(meanings, kind);
  let summary = known ? t(...meanings[kind]) : t(`这里使用了 ${head}。仅凭这段写法还不能确认它的具体作用。`,
    `This uses ${head}. Its precise effect is unclear from the syntax alone.`);
  add(kind === 'simp only' ? code.match(/^simp\s+only/)![0] : head, summary);
  if (head === 'show' && rest) {
    summary = t(`把当前目标写成「${say(rest)}」。`, `Restate the goal as ${say(rest)}.`);
    add(rest,say(rest));
  } else if (head === 'simpa' && /^using\s/.test(rest)) {
    const term = rest.slice(5).trim();
    summary = t(`把目标和 ${term} 的类型分别化简，再检查 ${term} 能否证明目标。`,
      `Simplify the goal and the type of ${term}, then check whether they match.`);
    add('using', t('指定用哪份证据来证明目标。','Specify the evidence to use.'));
    add(term, local(term) ? t(`${term} 的类型是「${say(local(term)!)}」。`, `${term} has type ${say(local(term)!)}.`)
      : t(`尝试使用 ${term}。`, `Try using ${term}.`));
  } else if (head === 'simp') {
    const actual = kind === 'simp only' ? rest.slice(4).trim() : rest;
    const at = cut(' '+actual,/\s+at\s+/);
    if (at?.left || (!at && actual)) add(at?.left || actual,t('这里指定化简时使用或排除的规则。','These entries customize the simplification rules.'));
    if (at) add((at.op + at.right).trim(),at.right === '*' ? t('尝试化简所有条件和目标。','Try to simplify all assumptions and the goal.')
      : t(`在 ${at.right} 处化简。`, `Simplify at ${at.right}.`));
  } else {
    if (head === 'exact' && rest) summary = item
      ? t(`把 ${rest} 直接交给 Lean，检查「${say(item)}」是否符合当前目标。`, `Offer ${rest} and check whether its type, ${say(item)}, fits the goal.`)
      : t(`把 ${rest} 直接交给 Lean，检查它能否完成当前目标。`, `Give Lean ${rest} to check against the goal.`);
    if (head === 'apply' && rest) {
      const arrow = item && !/^[∀∃]/.test(item) && cut(item, /→/);
      summary = arrow && !cut(arrow.right,/→/)
        ? t(`要用 ${rest} 得到「${say(arrow.right)}」，先要给出「${say(arrow.left)}」。`,
          `To use ${rest} to obtain ${say(arrow.right)}, first supply ${say(arrow.left)}.`)
        : t(`用 ${rest} 从当前目标往回推，把还缺的条件留作新目标。`, `Work backwards with ${rest}, leaving missing premises as goals.`);
    }
    if (/^intros?$/.test(head) && rest) summary = item && /^(Nat|ℕ|Int|ℤ|Real|ℝ)$/.test(item)
      ? t(`任取一个${typeName(item)}，叫作 ${rest}。`, `Take an arbitrary ${item} named ${rest}.`)
      : t(`引入接下来要用的对象或条件，依次叫作 ${args.join('、')}。`, `Introduce variables or assumptions named ${args.join(', ')}.`);
    if (head === 'use' && rest) summary = t(`选 ${rest} 作为具体的例子，再验证它是否满足要求。`, `Supply ${rest} as the witness and check the requirements.`);
    if (head === 'cases' && rest) summary = t(`把 ${args[0]} 可能的情况分开，逐一讨论。`, `Consider each possible case of ${args[0]} separately.`);
    if (head === 'induction' && rest) summary = t(`对 ${args[0]} 做归纳，遇到递归分支时可以用归纳假设。`, `Use induction on ${args[0]}, with induction hypotheses in recursive cases.`);
    for (const arg of args) {
      const type = local(arg);
      add(arg,arg === 'with' && (head === 'cases' || head === 'induction') ? t('接下来分别写出各个分支。','The individual branches follow.')
        : type ? t(`${arg} 的类型是「${say(type)}」。`, `${arg} has type ${say(type)}.`)
        : /^intros?$/.test(head) ? t(`把新引入的对象或条件叫作 ${arg}。`, `Name the new variable or assumption ${arg}.`)
          : t(`这里使用 ${arg}。`, `Use ${arg} here.`));
    }
  }
  if (!known) return { ...finish(summary), unknown: true };
  return finish(summary, head === 'constructor'
    ? t('例如，目标是 P ∧ Q 时，要分别证明 P 和 Q。','For example, for P ∧ Q, prove P and Q separately.')
    : head === 'rfl' ? t('例如，等式 2 + 1 = 3 的左边能算成右边。','For example, the left side of 2 + 1 = 3 computes to the right side.') : undefined);
}

export function readStatement(code: string, env: Context = {}, activeTactic?:string): Reading {
  return read(code.trim(), env, 0, activeTactic);
}

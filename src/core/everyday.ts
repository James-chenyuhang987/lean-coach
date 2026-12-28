import type { AnalysisSnapshot, BoxSpec, Diagnosis, EverydayExercise, EverydayStory } from './types';

type Question = EverydayExercise['transfer'];
type Lesson = Pick<EverydayExercise, 'story' | 'transfer'>;

function ask(setup: string, question: string, right: string, wrong: string, nudge: string, explanation: string): Question {
  return { setup, question, right, wrong, nudge, explanation };
}

function lesson(daily: Question, words: EverydayStory['words'], transfer: Question): Lesson {
  return { story: { ...daily, words }, transfer };
}

// Only the fixed premise and conclusion may be sent to request new vocabulary.
const rain: EverydayStory = {
  ...ask('我们先假设，只要刚才下过雨，现在地面就是湿的。', '你出门看见地面湿了。能肯定刚才下过雨吗？',
    '不一定', '肯定下过雨', '假如洒水车刚刚开过去，没下雨，地面会不会也湿？',
    '洒水车也能把地面弄湿。看见地湿了，还不能断定下过雨。'),
  words: ['如果', '刚才下过雨', '那么', '现在地面是湿的'],
};

function implication(d: Diagnosis, snapshot: AnalysisSnapshot): EverydayExercise | undefined {
  const { implicationInput: p, implicationOutput: q, implicationKind: kind } = d.facts;
  // Do not parse arbitrary arrow-shaped pretty printing or reintroduce a term name.
  const simpleName = (x: unknown): x is string => typeof x === 'string' && /^[\p{L}][\p{L}\p{N}_'₀-₉]{0,25}$/u.test(x);
  if (!simpleName(p) || !simpleName(q) || p === q) return;
  const converse = kind === 'converse' && d.inputIssue === 'implication_converse';
  if (!converse && !(kind === 'premise' && d.rule?.id === 'term.missing_arguments')) return;
  const rule = p + ' → ' + q;
  if (d.facts.subjectType !== rule || snapshot.goals[0]?.type !== (converse ? q + ' → ' + p : q)) return;
  // Point the learner to a type, without revealing the proof term that inhabits it.
  const hasPremise = snapshot.goals[0]?.hypotheses.some(h => h.type === p);
  const transfer = converse
    ? ask(`手里的规则是 ${rule}，目标却是 ${q} → ${p}。`, `只靠这条规则，能从 ${q} 推出 ${p} 吗？`,
      '还缺反方向的依据', '可以直接倒过来用', '刚才的例子里，同一个结果可能有几个原因。再看一眼箭头从哪边出发。',
      `试着在题目里找一条从 ${q} 出发、能得到 ${p} 的条件。读一遍冒号后面的话，两个位置都要对上。`)
    : ask(`已知 ${rule}，现在要证明 ${q}。`, '如果打算用这条规则，下一步得拿出哪一边的证据？',
      p, q, `${q} 是这条规则能给你的结果。要用它，得先满足哪个条件？`,
      hasPremise
        ? `看题目给的条件，哪一条的冒号后面正好是 ${p}？把这条证据交给规则，就能得到 ${q}。`
        : `这条规则还缺 ${p} 的证据。先用上规则，看看 Lean 留下的新目标是不是 ⊢ ${p}。接下来还得证明它。`);
  const opening = converse
    ? { right: q, wrong: p, nudge: '先看目标。箭头左边才是出发点。', explanation: `对，目标想从 ${q} 走到 ${p}。再读一遍你手里的规则。` }
    : { right: '一条规则', wrong: '已经得到的结果', nudge: '看看这句话中间有没有箭头。它还在等你给出什么？', explanation: '对。它告诉你满足条件后能得到什么，你还要拿出条件成立的证据。' };
  const story: EverydayStory = converse ? rain : {
    ...rain, question: '现在又告诉你，刚才确实下过雨。按约定，能确定什么？',
    right: '现在地面是湿的', wrong: '还不能确定地面湿不湿',
    nudge: '刚才下过雨，已经满足了“只要”后面的条件。接下来会怎样？',
    explanation: '我们有一条规则，也知道它的条件成立了。所以可以得到这条规则的结论。',
  };
  return { version: snapshot.documentVersion, story, transfer, opening, implication: { premise: p, conclusion: q },
    scope: '只用这个假设练习推理方向。回到原题，能用的条件要从题目里找。' };
}

function grouping(toRight: boolean): Lesson {
  const before = toRight ? '前两摞' : '后两摞';
  const after = toRight ? '后两摞' : '前两摞';
  return lesson(
    ask(`桌上从左到右摆着三摞书。原来先数${before}，现在想先数${after}。`,
      '要把书搬个位置吗？', '不用，换一组先数', '要把两摞书对调', `用手圈住${after}。你刚才移动了书吗？`,
      '书还在原位，变的只是先把哪两摞合在一起数。'),
    ['原来', '先数' + before, '现在', '先数' + after],
    ask('括号圈住哪两项，就先算哪两项。', '把括号往另一边移，接下来先算哪两项？',
      toRight ? '后两项' : '前两项', toRight ? '前两项' : '后两项',
      '先说一遍原来把哪两项放在了一起。换一组以后呢？',
      `把这条结合律换个方向用，看看是不是变成先算${toRight ? '后两项' : '前两项'}。三项的顺序应当不变。`));
}

const conjunction = lesson(
    ask('老师说交作业时要带练习本和试卷。', '只带了练习本，算带齐了吗？', '还差试卷', '算带齐了',
      '老师说的是“和”，还是“任选一样”？', '两样都带上，才满足这项要求。'),
    ['既要带', '练习本', '也要带', '试卷'],
    ask('目标中间的“且”把两个要求放在了一起。', '要满足整个目标，需要证明几边？', '两边都要', '任意一边就行',
      '读一遍“同时满足”这四个字。', '把目标分成两小问，逐个检查还缺哪一边。'));
const forall = lesson(
    ask('你想说明全班同学都到了。', '看到第一排坐满了就够了吗？', '还得检查其他同学', '第一排到了就够了',
      '后排如果有人请假呢？', '“所有”包含了每一个人。'),
    ['要说', '全班都到齐了', '就得确认', '每位同学都到了'],
    ask('目标开头的符号表示对任意对象都成立。', '可以只挑一个最方便的特例吗？', '要对任意对象说明', '一个特例就够',
      '只证明其中一个例子，其他情况也都证明了吗？', '先取一个任意的对象，再看接下来要证明什么。'));

function addingZero(focus: string, right: boolean): Lesson {
  const side = right ? '右边' : '左边';
  const other = right ? '左边' : '右边';
  return lesson(
    ask('两只盒子并排放，一只空着，另一只装着书。现在把两只盒子对调。', '哪样东西变了？',
      '空盒子的位置', '书的总数', '只移动盒子，有人拿走书吗？', '空盒子换了位置，书的总数没变。'),
    ['交换盒子后', '空盒子换了边', '两盒书的总数', '保持不变'],
    ask(`再看原式里的「${focus}」。`, '要直接匹配这一段，规则里的零要在加号哪边？', side, other,
      `把「${focus}」从左往右读，先读到零还是加号？`,
      `零在加号${side}。在编辑器里查看规则的类型，找一条零也在${side}的规则。`));
}

// The diagnosis alone never licenses an analogy. Require corroborating Lean
// structure, including the type of the addition and the selected expression.
export function everydayExercise(snapshot: AnalysisSnapshot, d: Diagnosis, box: BoxSpec): EverydayExercise | undefined {
  if (!box.target || d.verifiedRepair) return;
  const logical = implication(d, snapshot);
  if (logical) return logical;
  const version = snapshot.documentVersion;
  const f = d.facts, id = d.rule?.id;
  if (id === 'simp.remaining_conjunction' && f.andLeft && f.andRight) {
    return { version, ...conjunction, allowSwap: true, scope: '这里只练“两个要求都要满足”。每个要求怎么证明，还要分别看原题。' };
  }
  if (id === 'simp.remaining_forall' && f.forallNat === true) {
    return { version, ...forall, scope: '这里只练“每一个”的意思。自然数有无限多个，检查几个例子无法证明全称命题。' };
  }
  if (f.eqNat !== true || f.goalOperation !== 'add' || f.rwLocation !== 'goal' || !box.focus || box.focus !== f.eqLeft) return;
  if (id === 'rw.reverse_direction' && (f.rwTerm === 'Nat.add_assoc' || f.rwTerm === 'add_assoc')
      && ((f.addGrouping === 'left' && f.rwReverse === true) || (f.addGrouping === 'right' && f.rwReverse === false))) {
    const lesson = grouping(f.addGrouping === 'left');
    return { version, ...lesson, transfer: { ...lesson.transfer, setup: `看等号左边的「${box.focus}」。连续相加时，没写括号就先算前两项。` },
      scope: '数书只解释怎样换括号。要交换两项的顺序，还得另外说明理由。' };
  }
  if ((id === 'rw.orientation_mismatch' || id === 'rw.identity_side') && f.targetIdentity === 'zero'
      && f.literal === '0' && (f.position === '加号左边' || f.position === '加号右边')) {
    const lesson = addingZero(box.focus, f.position === '加号右边');
    const { right, wrong, nudge, explanation } = lesson.transfer;
    return { version, ...lesson, opening: { right, wrong, nudge, explanation },
      scope: '空盒子代表零。这里只比较写法中零的位置，两个加法算出的总数相同。' };
  }
}

import Mathlib.Data.Nat.Basic

-- 四道演示，每题用 3 到 5 步完成。按住 ⌘（Windows / Linux 用 Ctrl）点击报错行末的 ✦。
-- 若入口没出现，把光标放到那一行，按 Cmd+Shift+P，运行「Lean Coach：诊断报错」。
-- 点「在尝试区试一步」，输入一条指令，再点「用 Lean 检查」。通过后复制写法，
-- 按面板说明替换报错行或接在上一条指令下面。在 Lean InfoView 查看剩余目标。

-- 1. 核对两项用时限制
-- 上午用时 morning、下午用时 afternoon，系统记录的合计是 recorded。
-- 记录的用时不超过计划 plan，而计划严格低于上限 cap。
-- 用这三条已知条件，证明上午加下午既不超过计划，也严格低于上限。

example (morning afternoon recorded plan cap : Nat)
    (hRecorded : recorded = morning + afternoon)
    (hPlan : recorded ≤ plan) (hCap : plan < cap) :
    morning + afternoon ≤ plan ∧ morning + afternoon < cap := by
  rw [hRecorded] -- 演示起点

-- 1. hRecorded 是 recorded = morning + afternoon。目标里有 morning + afternoon，
--    所以在 hRecorded 前加 ←，把这两处加法都换成 recorded。
--    改完后，目标是 recorded ≤ plan ∧ recorded < cap。
-- 2. 拆开合取。用 constructor 把 ∧ 拆成两个目标。
--    Lean 会按顺序列出 recorded ≤ plan 和 recorded < cap。
-- 3. 输入 exact hPlan，证明第一个目标 recorded ≤ plan。
--    剩下的目标是 recorded < cap。
-- 4. 用 plan 连接两段不等式。Nat.lt_of_le_of_lt 把 a ≤ b 和 b < c
--    接成 a < c。输入 apply Nat.lt_of_le_of_lt hPlan，只留下 plan < cap。
-- 5. 输入 exact hCap，证明 plan < cap。InfoView 应显示没有剩余目标。
--
-- 参考写法。卡住时可以只看当前这一步。
--   rw [← hRecorded]
--   constructor
--   exact hPlan
--   apply Nat.lt_of_le_of_lt hPlan
--   exact hCap

-- 2. 两种入场方式
-- 有票（Ticket）或在名单上（OnList）都可以入场（CanEnter）。
-- 只知道至少满足其中一个条件时，怎样证明可以入场？

example (Ticket OnList CanEnter : Prop)
    (hTicket : Ticket → CanEnter) (hList : OnList → CanEnter) :
    Ticket ∨ OnList → CanEnter := by
  intro hRoute
  exact Or.elim hRoute -- 演示起点

-- 1. intro hRoute 已把 Ticket ∨ OnList 取名为 hRoute。此时目标是 CanEnter。
-- 2. 把报错行改成 apply Or.elim hRoute。Lean 会列出两个目标，
--    第一个是 Ticket → CanEnter，第二个是 OnList → CanEnter。
-- 3. 输入 exact hTicket，证明 Ticket → CanEnter。现在只剩 OnList → CanEnter。
-- 4. 输入 exact hList，证明 OnList → CanEnter。InfoView 应显示没有剩余目标。
--
-- 参考写法。第一行已经写在题目里。
--   intro hRoute
--   apply Or.elim hRoute
--   exact hTicket
--   exact hList

-- 3. 拆开批量订单的费用
-- 每单有基本费 base 和附加费 extra。记录里已经分别算出两类费用的合计。
-- 已知按每单合计算出的总费用不超过上限 cap，证明分别计费后的合计也满足上限。

example (base extra orders recordedBase recordedExtra cap : Nat)
    (hBase : base * orders = recordedBase) (hExtra : extra * orders = recordedExtra) :
    (base + extra) * orders ≤ cap → recordedBase + recordedExtra ≤ cap := by
  intro hTotal
  rw [hBase] at hTotal -- 演示起点

-- 1. intro hTotal 已给条件 (base + extra) * orders ≤ cap 取名 hTotal。
-- 2. 报错行的 at hTotal 指定了改写位置。先把这行改成 rw [Nat.add_mul] at hTotal，
--    让 hTotal 变为 base * orders + extra * orders ≤ cap。右侧目标依旧是 recordedBase + recordedExtra ≤ cap。
-- 3. 输入 rw [hBase, hExtra] at hTotal，把两项乘积换成记录值。
--    在 InfoView 的已知条件里，hTotal 应变为 recordedBase + recordedExtra ≤ cap。
-- 4. 输入 exact hTotal，提交类型和目标相同的条件 hTotal。
--
-- 参考写法。第一行已经写在题目里。
--   intro hTotal
--   rw [Nat.add_mul] at hTotal
--   rw [hBase, hExtra] at hTotal
--   exact hTotal

-- 4. 给每项任务加上固定用时
-- tasks 是各项任务的分钟数。每项再加 extra 分钟后，新总时长应等于
-- 原总时长加上任务数乘 extra。

example (tasks : List Nat) (extra : Nat) :
    (tasks.map (fun minutes => minutes + extra)).sum = tasks.sum + tasks.length * extra := by
  rw [List.map_cons] -- 演示起点

-- 1. List.map_cons 要找的是对 head :: tail 做 map 的式子。目标只写了 tasks，
--    所以先用 induction tasks，分成 tasks = [] 和 tasks = minutes :: rest 两种情况。
-- 2. 输入 case nil => simp。空清单的总时长和新增时长都是零。
-- 3. 写 case cons minutes rest ih =>，在缩进的下一行展开 map、sum 和 length。
--    等号左边会出现 minutes + extra 加上 rest 中每项补时后的总和。
-- 4. 输入 rw [ih, Nat.add_mul, Nat.one_mul]。ih 把尾部补时后的总和换成
--    rest.sum + rest.length * extra。分配律把右边的 (rest.length + 1) * extra 拆成两项。
-- 5. 输入 ac_rfl。两边现在都在加 minutes、extra、rest.sum 和 rest.length * extra。
--
-- 参考写法
--   induction tasks
--   case nil => simp
--   case cons minutes rest ih =>
--     simp only [List.map_cons, List.sum_cons, List.length_cons]
--     rw [ih, Nat.add_mul, Nat.one_mul]
--     ac_rfl

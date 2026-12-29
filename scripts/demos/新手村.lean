import Mathlib.Data.Nat.Basic

-- Lean Coach 新手村
-- 从第 1 关开始。按住 ⌘（Windows / Linux 用 Ctrl）点击报错行末的 ✦。
-- 每关最后一行故意写错了。改好这一关，再看下一关。

-- 1 / 4   exact · 交出已有的证据
-- 已知下雨了，也知道地湿了。哪条证据说明地湿了？
example (Rain Wet : Prop) (rain : Rain) (wet : Wet) : Wet := by
  exact rain -- 演示起点

-- 2 / 4   apply · 倒着想一步
-- 下雨就会地湿。要用这条规则，先得证明什么？
example (Rain Wet : Prop) (rain : Rain) (rule : Rain → Wet) : Wet := by
  exact rule -- 演示起点

-- 3 / 4   constructor · 拆成两个小目标
-- 要同时证明下雨和地湿。∧ 表示「并且」。
example (Rain Wet : Prop) (rain : Rain) (wet : Wet) : Rain ∧ Wet := by
  exact rain -- 演示起点

-- 4 / 4   rw · 换个写法
-- 已知 a 和 b 相等。把目标里的 b 换成 a，就能用上 ac。
example (a b c : Nat) (ab : a = b) (ac : a = c) : b = c := by
  rw [ab] -- 演示起点

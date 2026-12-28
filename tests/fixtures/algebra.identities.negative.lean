import Mathlib

example {G : Type*} [Group G] (a b : G) : a * b = b * a := by
  rfl

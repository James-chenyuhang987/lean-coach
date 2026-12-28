import Mathlib

example {G : Type*} [Group G] (a b : G) : a * b = 1 := by
  rw [inv_mul_cancel]

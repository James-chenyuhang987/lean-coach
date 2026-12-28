import Mathlib

example {R : Type*} [AddGroup R] (a b c : R) : a + -a = 0 := by
  rw [neg_add_cancel]

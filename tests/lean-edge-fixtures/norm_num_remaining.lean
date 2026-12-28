import Mathlib
example {R : Type*} [Ring R] (a b : R) : a + b = b + a := by
  norm_num

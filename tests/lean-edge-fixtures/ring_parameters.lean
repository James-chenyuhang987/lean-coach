import Mathlib
example {R : Type*} [Ring R] (a b c : R) : a + b = b + a := by
  rw [add_comm b c]

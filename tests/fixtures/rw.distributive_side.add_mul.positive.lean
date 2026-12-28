import Mathlib

example {R : Type*} [Ring R] (a b c : R) : a * (b + c) = a * b + a * c := by
  rw [add_mul]

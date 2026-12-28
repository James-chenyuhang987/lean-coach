import Mathlib

example {R : Type*} [Ring R] (a b c : R) : (a + b) * c = a * c + b * c + 1 := by
  rw [mul_add]

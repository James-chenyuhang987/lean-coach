import Mathlib

example {R : Type*} [Group R] (a b c : R) : 1 * a = a := by
  rw [mul_one]

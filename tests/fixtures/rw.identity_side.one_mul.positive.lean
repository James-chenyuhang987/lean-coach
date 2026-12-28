import Mathlib

example {R : Type*} [Group R] (a b c : R) : a * 1 = a := by
  rw [one_mul]

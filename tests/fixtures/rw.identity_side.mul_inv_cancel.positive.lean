import Mathlib

example {R : Type*} [Group R] (a b c : R) : a⁻¹ * a = 1 := by
  rw [mul_inv_cancel]

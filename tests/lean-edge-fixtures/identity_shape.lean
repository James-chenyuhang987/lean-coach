import Mathlib
example {G : Type*} [Group G] (a : G) : a * a⁻¹ = 1 := by
  rw [inv_mul_cancel]

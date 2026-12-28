import Mathlib

example {G : Type*} [Group G] (a b : G) : (a * b)⁻¹ = a⁻¹ * b⁻¹ := by
  rfl

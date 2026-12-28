import Mathlib

example {G : Type*} [Group G] (a b c : G) : a * b * c * b⁻¹ * a⁻¹ = (a * b) * c * (a * b)⁻¹ := by
  rfl

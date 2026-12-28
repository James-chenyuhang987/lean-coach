import Mathlib
namespace MyGroup
theorem reverse_inverse {G : Type*} [Group G] (a b : G) : (a * b)⁻¹ = b⁻¹ * a⁻¹ := by
  exact mul_inv_rev a b
example {G : Type*} [Group G] (a b c : G) : (a * b)⁻¹ = b⁻¹ * a⁻¹ := by
  rw [reverse_inverse b c]
end MyGroup

import Mathlib
namespace MyRing
theorem unfinished (a : ℕ) : a + 0 = a := by sorry
end MyRing
example (a : ℕ) : a + 0 = a := by
  rw [Nat.zero_add]

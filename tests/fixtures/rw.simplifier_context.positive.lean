import Mathlib

example (f : Nat → Nat) (h : ∀ n, f n = n) : (fun n => f n) = (fun n => n) := by
  rw [h]

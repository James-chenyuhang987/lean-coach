import Mathlib

example (f g : Nat → Nat) (h : ∀ n, f n = n) : (fun n => g n) = (fun n => n) := by
  rw [h]

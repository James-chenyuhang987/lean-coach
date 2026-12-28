import Mathlib

example (n m : Nat) (h : n + 3 ≤ m) : n + 1 ≤ m := by
  simp only

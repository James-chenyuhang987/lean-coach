import Mathlib

example (a b : Nat) (h : a ≤ b) : a < b := by
  exact h

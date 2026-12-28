import Mathlib

example (f : Nat → Nat) (a b c : Nat) (h : f a = b) (hc : f a = c) : b = c := by
  rw [h]
  exact hc

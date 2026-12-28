import Mathlib

example (f : Nat → Nat) (a b c d : Nat) (h : f a = b) (hc : d = c) : d = c := by
  rw [h]
  exact hc

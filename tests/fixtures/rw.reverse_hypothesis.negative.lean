import Mathlib

example (f : Nat → Nat) (a b c d : Nat) (h : f a = b) (hx : d = c) : f a = c := by
  rw [h] at hx
  exact hx

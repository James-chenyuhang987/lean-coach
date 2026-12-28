import Mathlib

example (f : Nat → Nat) (a b c : Nat) (h : f a = b) (hx : b = c) : f a = c := by
  rw [h] at hx
  exact hx

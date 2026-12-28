import Mathlib

example (a b : Nat) (h : a = b) : b = a := by
  exact h

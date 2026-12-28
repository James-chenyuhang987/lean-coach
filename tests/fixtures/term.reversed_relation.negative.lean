import Mathlib

example (a b c : Nat) (h : a = b) : c = a := by
  exact h

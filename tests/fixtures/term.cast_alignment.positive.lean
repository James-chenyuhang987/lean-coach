import Mathlib

example (a b c : Nat) (h : (a : Int) + (b : Int) = (c : Int)) : a + b = c := by
  exact h

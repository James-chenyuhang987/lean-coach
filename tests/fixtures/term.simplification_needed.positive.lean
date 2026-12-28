import Mathlib

example (P : Prop) (h : P ∧ True) : P := by
  exact h

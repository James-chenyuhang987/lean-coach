import Mathlib

example (P Q : Prop) (h : P ∨ Q) : P := by
  exact h

import Mathlib

example (P Q : Prop) (h : P) (hp : P) : Q := by
  exact h
  exact hp

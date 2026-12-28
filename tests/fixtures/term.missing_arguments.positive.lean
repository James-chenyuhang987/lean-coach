import Mathlib

example (P Q : Prop) (h : P → Q) (hp : P) : Q := by
  exact h
  exact hp

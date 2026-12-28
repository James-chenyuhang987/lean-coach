import Mathlib

structure Wrapper (P : Prop) where
  le : P
example (P : Prop) (h : Wrapper P) : P := by
  exact h

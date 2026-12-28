import Mathlib

example (xs ys : List Nat) : xs ++ [] = xs := by
  induction ys with
  | nil => rfl
  | cons x rest ih => simp only [List.cons_append, ih]

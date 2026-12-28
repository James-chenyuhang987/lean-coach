import Mathlib

example (a b c : ℝ) (h : b = c) : a ^ 2 = a * a := by
  rw [h]

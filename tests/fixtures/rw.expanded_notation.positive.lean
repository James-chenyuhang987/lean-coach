import Mathlib

example (a b : ℝ) (h : a * a = b) : a ^ 2 = b := by
  rw [h]

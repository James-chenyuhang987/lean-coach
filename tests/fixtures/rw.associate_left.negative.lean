import Mathlib

example (a b c d : ℝ) (h : a * b = d) : a * (c * b) = d * c := by
  rw [h]

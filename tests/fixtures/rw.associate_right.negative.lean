import Mathlib

example (a b c d e f : ℝ) (h : b * c = e * f) : a * b * d * c = a * e * f * d := by
  rw [h]

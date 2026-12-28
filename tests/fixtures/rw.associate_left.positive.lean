import Mathlib

example (a b c d : ℝ) (h : a * b = d) : a * (b * c) = d * c := by
  rw [h]

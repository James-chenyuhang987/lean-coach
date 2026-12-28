import Mathlib

example (a b c d e : ℝ) (h : d = e) : (a + b) * c = a * c + b * c := by
  rw [h]

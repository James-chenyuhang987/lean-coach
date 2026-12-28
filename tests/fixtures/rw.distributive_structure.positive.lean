import Mathlib

example (a b c e : ℝ) (h : a * c = e) : (a + b) * c = e + b * c := by
  rw [h]

import Mathlib

example (a b c d e f : ℝ) (h : b * c = e * f) : a * b * c * d = a * e * f * d := by
  rw [h]
  simp only [mul_assoc]

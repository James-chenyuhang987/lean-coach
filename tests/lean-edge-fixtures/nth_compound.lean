import Mathlib
example (a b c d e : ℕ) (h : a + b = c) (k : d = e) : (a + b) * (a + b) = a * c + b * c := by
  nth_rw 2 [h, k]
  rw [add_mul]

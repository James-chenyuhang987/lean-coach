import Mathlib

example (a b c d : ℝ) (hyp : c = d * a + b) : c = 2 * a * d := by
  ring

import Mathlib

example (a b c d : ℝ) (hyp : c = d * a + b) (hyp2 : b = a * d) : c = 2 * a * d := by
  ring

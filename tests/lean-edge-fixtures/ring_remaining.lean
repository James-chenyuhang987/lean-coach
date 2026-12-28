import Mathlib
example {R : Type*} [CommRing R] (a b : R) (h : a = b) : a + a = b + b := by
  ring

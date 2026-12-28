import Mathlib
example {R : Type*} [CommRing R] (a b : R) : a * b = b * a := by
  rw [(mul_comm a b)]

import Mathlib
example {R : Type*} [Ring R] (a b : R) : a + -b = a - b :=
  calc
    a + -b = a - b := sub_eq_add_neg a b

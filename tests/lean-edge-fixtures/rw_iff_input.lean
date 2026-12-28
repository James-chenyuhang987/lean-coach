import Mathlib
example (P Q : Prop) (h : P ↔ Q) : True := by
  rw [h]

import Mathlib

def WrappedAnd (P Q : Prop) : Prop := P ∧ Q
example (P : Prop) : WrappedAnd True P := by
  simp only [WrappedAnd, true_and]

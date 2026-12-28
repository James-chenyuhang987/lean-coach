import Mathlib

def WrappedAnd (P Q : Prop) : Prop := P ∧ Q
example (P Q : Prop) (hp : P) (hq : Q) : WrappedAnd P Q := by
  simp only
  exact ⟨hp, hq⟩

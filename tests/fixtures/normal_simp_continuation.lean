import Mathlib

-- Simplification makes progress and intentionally leaves a goal for the next step.
example (P : Prop) (hp : P) : P ∧ True := by
  simp only [and_true]
  exact hp

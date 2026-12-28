import Mathlib

def WrappedEq (a b : Nat) : Prop := a + 1 = b
example (a b : Nat) (h : a + 1 = b) : WrappedEq a b := by
  rw [h]

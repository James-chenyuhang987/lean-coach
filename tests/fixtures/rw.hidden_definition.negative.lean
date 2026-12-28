import Mathlib

def WrappedEq (a b : Nat) : Prop := a + 1 = b
example (a b c : Nat) (h : a + 2 = b) : WrappedEq a c := by
  rw [h]

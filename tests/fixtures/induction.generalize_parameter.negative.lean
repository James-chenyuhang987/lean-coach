import Mathlib

def acc : Nat → Nat → Nat
  | 0, m => m
  | n+1, m => acc n (m+1)
example (n m : Nat) : acc n m = n + m + 1 := by
  induction n with
  | zero => simp [acc]
  | succ n ih =>
    rw [acc, ih]
    omega

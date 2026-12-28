import Mathlib

def acc2 : Nat → Nat → Nat → Nat
  | 0, a, b => a + b
  | n+1, a, b => acc2 n (a+1) (b+2)
example (n a b : Nat) : acc2 n a b = a + b + 3*n + 1 := by
  induction n with
  | zero => rfl
  | succ n ih =>
    rw [acc2, ih]
    omega

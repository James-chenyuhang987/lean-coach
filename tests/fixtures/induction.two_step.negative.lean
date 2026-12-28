import Mathlib

def two : Nat → Nat
  | 0 => 0
  | 1 => 1
  | n+2 => two n + 2
example (n : Nat) : two n = n + 1 := by
  induction n <;> simp_all [two]

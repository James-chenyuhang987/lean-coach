import Mathlib

namespace DiagnosticCoverage
variable {R : Type*} [Ring R]

theorem neg_add_cancel_left (a b : R) : -a + (a + b) = b := by abel

-- Screenshot from C02S02 with its two explicit arguments exchanged.
example {a b c : R} (h : a + b = a + c) : b = c := by
  rw [← neg_add_cancel_left b a]
  rw [h]
  rw [neg_add_cancel_left]

example (a b : Nat) (h : a = b) : 0 = b := by
  rw [h] -- right-hand side

example (a b c : Nat) (eq : a = b) (h : c = 0) : c = 0 := by
  rw [eq] at h
  exact h

example (P Q : Prop) (hp : P) : Q := by
  exact hp -- wrong type

example (P Q S : Prop) (h : P → Q) : S := by
  apply h

example (n : Nat) : n + 0 = n := by
  exact Nat.add_zer n

example (P : Prop) : P → P := by
  intro hp

example (n : Nat) : n + 0 = n := by
  rw [Nat.zero_add]

example : 2 = 3 := by
  decide

example (n : Nat) : n + 0 = n := by
  skip
  rfl

example (P Q : Prop) (hp : P) (hq : Q) : P ∧ Q := by
  constructor

example (P Q : Prop) (hp : P) (h : P → Q) : Q := by
  apply h -- one remaining premise

end DiagnosticCoverage

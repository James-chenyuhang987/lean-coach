example (a b c : Nat) (h : a ≤ b) : c ≤ a := by
  apply Nat.le_trans h

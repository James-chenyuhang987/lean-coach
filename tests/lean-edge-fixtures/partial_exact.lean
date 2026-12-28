example (a b c : Nat) (h : a ≤ b) : a ≤ c := by
  exact Nat.le_trans h

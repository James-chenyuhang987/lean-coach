example (a b : Nat) (h : a = b + 0) : a = b := by
  rw [← h]

example (p : Prop) (a b : Nat) (h : a = b) : p := by
  simp only [← h]

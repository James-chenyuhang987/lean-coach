example (a b c : Nat) (h1 : a = b) (h2 : 0 + c = c) : a + c = b + c := by
  rw [h1, h2]

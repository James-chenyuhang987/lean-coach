example (a : Nat) (h : a + 0 = a) : True := by
  simp only [Nat.zero_add] at h
  trivial

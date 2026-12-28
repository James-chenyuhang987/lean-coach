def twice (a : Nat) := a + a
example (a : Nat) : twice a = a + a := by
  rw [Nat.zero_add]

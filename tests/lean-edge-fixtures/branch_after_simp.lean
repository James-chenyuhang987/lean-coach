example (p : Prop) : (p ∧ True) ∧ True := by
  constructor
  · simp only [and_true]
  · trivial

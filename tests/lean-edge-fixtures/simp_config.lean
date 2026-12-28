example (p : Prop) : p := by
  simp (config := { zeta := false }) only

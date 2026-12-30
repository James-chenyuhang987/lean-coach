import Lean

open Lean Meta Elab Server

namespace LeanCoach

structure PositionParams where
  pos : Lsp.Position
  deriving FromJson, ToJson

structure ExperimentParams extends PositionParams where
  code : String
  deriving FromJson, ToJson

structure NameParams extends PositionParams where
  name : String
  deriving FromJson, ToJson

structure ReadingNamesParams extends PositionParams where
  names : Array String
  deriving FromJson, ToJson

structure ReadingTrialParams extends PositionParams where
  action : String
  name : String
  args : Array String
  target : String
  deriving FromJson, ToJson

private def obj (xs : List (String × Json)) : Json := Json.mkObj xs
private def str (s : String) : Json := toJson s
private def pretty (e : Expr) : MetaM String := return (← ppExpr e).pretty

private def sourceText (fm : FileMap) (stx : Syntax) : String :=
  match stx.getPos?, stx.getTailPos? with
  | some a, some b => String.Pos.Raw.extract fm.source a b
  | _, _ => stx.reprint.getD ""

private def rangeJson (fm : FileMap) (stx : Syntax) : List (String × Json) :=
  match stx.getRange? with
  | some r => [("range", toJson (r.toLspRange fm))]
  | none => []

private def contains (stx : Syntax) (pos : String.Pos.Raw) : Bool :=
  match stx.getRange? with
  | some r => r.start ≤ pos && pos ≤ r.stop
  | none => false

private def spanSize (stx : Syntax) : Nat :=
  match stx.getRange? with
  | some r => r.stop.byteIdx - r.start.byteIdx
  | none => 1000000000

private def isWrapper (stx : Syntax) : Bool :=
  let k := stx.getKind.toString
  stx.isOfKind nullKind || k.endsWith "tacticSeq" || k.endsWith "tacticSeq1Indented" ||
    k.endsWith "tacticSeqBracketed" || k.endsWith "byTactic"

private def originalSyntax (stx : Syntax) : Bool :=
  match stx.getHeadInfo with
  | .original .. => true
  | _ => false

private def tacticAt (tree : InfoTree) (pos : String.Pos.Raw) (originalOnly := false) : Option (ContextInfo × TacticInfo) :=
  tree.foldInfo (fun ci info best =>
    match info with
    | .ofTacticInfo ti =>
      if contains ti.stx pos && !isWrapper ti.stx && (!originalOnly || originalSyntax ti.stx) then
        match best with
        | none => some (ci, ti)
        | some (_, old) =>
          -- `rw` expands to `rewrite; rfl?`; the generated reflexivity node can
          -- inherit the complete original range. Keep the real rewrite state.
          let priority (stx : Syntax) :=
            if stx.isOfKind ``Parser.Tactic.rwSeq then 2
            else if stx.isOfKind ``Parser.Tactic.rewriteSeq then 1 else 0
          if spanSize ti.stx < spanSize old.stx ||
              (spanSize ti.stx == spanSize old.stx && priority ti.stx ≥ priority old.stx)
            then some (ci, ti) else best
      else best
    | _ => best) none

private partial def diagnosticGoals : Widget.InteractiveMessage → Array MVarId
  | .text _ => #[]
  | .append parts => parts.flatMap diagnosticGoals
  | .tag (.goal goal) rest => #[goal.mvarId] ++ diagnosticGoals rest
  | .tag _ rest => diagnosticGoals rest

private structure TacticSelection where
  context : ContextInfo
  tactic : TacticInfo
  focus : Syntax
  afterState : Bool := false
  diagnostic? : Option Widget.InteractiveDiagnostic := none
  extraFacts : List (String × Json) := []

/-- Scope a composed induction to its actual `<;>` syntax, never the whole declaration. -/
private partial def inductionPipelineContains (stx ind : Syntax) (pos : String.Pos.Raw) : Bool :=
  (stx.getNumArgs == 3 && stx[1].getAtomVal == "<;>" &&
    stx[0].getRange? == ind.getRange? && contains stx pos) ||
  stx.getArgs.any (fun child => inductionPipelineContains child ind pos)

private def focusRewrite (tree : InfoTree) (fm : FileMap) (pos : String.Pos.Raw)
    (selection : TacticSelection) : TacticSelection := Id.run do
  let stx := selection.tactic.stx
  unless stx.isOfKind ``Parser.Tactic.rwSeq || stx.isOfKind ``Parser.Tactic.rewriteSeq do return selection
  let rules := stx[2][1].getArgs.filter (·.isOfKind ``Parser.Tactic.rwRule)
  let focusPos := selection.diagnostic?.map (fun d => fm.lspPosToUtf8Pos d.range.start) |>.getD pos
  let index := (rules.findIdx? (contains · focusPos)).getD 0
  let some rule := rules[index]? | return selection
  let inner := tree.foldInfo (fun ci info best =>
    match info with
    | .ofTacticInfo ti =>
      if ti.stx.isOfKind nullKind && ti.stx[0].isOfKind ``Parser.Tactic.rwRule &&
          ti.stx[0].getRange? == rule.getRange? then some (ci, ti) else best
    | _ => best) none
  let focus := stx.setArg 2 (stx[2].setArg 1 (mkNullNode #[rule]))
  let facts := [("rwRuleIndex", str (toString index)), ("rwRuleCount", str (toString rules.size))]
  let selection := {selection with focus, extraFacts := selection.extraFacts ++ facts}
  if rules.size ≤ 1 then return selection
  let some (ci, ti) := inner | return {selection with extraFacts := selection.extraFacts ++ [("compoundStateUnavailable", toJson true)]}
  return {selection with context := ci, tactic := {ti with stx}}

private def selectTactic (tree : InfoTree) (fm : FileMap) (pos : String.Pos.Raw)
    (diagnostics : Array Widget.InteractiveDiagnostic) : Option TacticSelection := Id.run do
  let base := tacticAt tree pos
  let relevant (d : Widget.InteractiveDiagnostic) : Bool :=
    let start := fm.lspPosToUtf8Pos d.range.start
    let stop := fm.lspPosToUtf8Pos d.range.end
    (start ≤ pos && pos ≤ stop) || (base.any fun (_, ti) => contains ti.stx start)
  let errors := diagnostics.filter (fun d => d.severity? == some Lsp.DiagnosticSeverity.error)
  let isUnsolved (d : Widget.InteractiveDiagnostic) := d.toDiagnostic.message.startsWith "unsolved goals"
  if let some d := errors.find? (fun d => relevant d && !isUnsolved d) then
    let target := (tacticAt tree (fm.lspPosToUtf8Pos d.range.start)).orElse (fun _ => base)
    if let some (ci, ti) := target then
      return some (focusRewrite tree fm pos { context := ci, tactic := ti, focus := ti.stx, diagnostic? := some d })
  for d in errors do
    if isUnsolved d then
      let ids := diagnosticGoals d.message
      if !ids.isEmpty && (relevant d || base.any (fun (_, ti) => ids.all ti.goalsAfter.contains)) then
        let owner := tree.foldInfo (fun ci info best =>
          match info with
          | .ofTacticInfo ti =>
            if !isWrapper ti.stx && ids.all ti.goalsAfter.contains then
              match best with
              | none => some (ci, ti)
              | some (_, old) => if ti.stx.getPos?.getD 0 ≥ old.stx.getPos?.getD 0 then some (ci, ti) else best
            else best
          | _ => best) none
        if let some (ci, ti) := owner then
          -- An unsolved-goal diagnostic belongs to the goals left by the
          -- tactic. Keeping the tactic's before-state here makes a valid
          -- follow-up such as `exact hp` look invalid after `intro hp`.
          return some { context := ci, tactic := ti, focus := ti.stx, afterState := true, diagnostic? := some d }
  if let some (ci, ti) := base then
    if ti.stx.isOfKind ``Parser.Tactic.induction then
      let associated := errors.find? fun d =>
        let errorPos := fm.lspPosToUtf8Pos d.range.start
        tree.foldInfo (fun _ info found => match info with
          | .ofTacticInfo candidate => found || inductionPipelineContains candidate.stx ti.stx errorPos
          | _ => found) false
      if let some d := associated then
        return some { context := ci, tactic := ti, focus := ti.stx, diagnostic? := some d, extraFacts := [("inductionFailure", toJson true)] }
  return base.map fun (ci, ti) => focusRewrite tree fm pos { context := ci, tactic := ti, focus := ti.stx }

private partial def identifiers (stx : Syntax) : Array Name := Id.run do
  if stx.isIdent then return #[stx.getId]
  let mut ns := #[]
  for child in stx.getArgs do
    for n in identifiers child do
      if !ns.contains n then ns := ns.push n
  return ns

-- Keep notation-sensitive facts before whnf unfolds e.g. a subset into a
-- quantifier or membership in a union into a disjunction.
private def form (e : Expr) : String :=
  let t := e.consumeMData
  if t.isForall then "forall" else t.getAppFn.constName?.map Name.toString |>.getD ""

private def courseFacts (raw : Expr) : List (String × Json) := Id.run do
  let t := raw.consumeMData
  let mut fields := [("goalForm", str (form t))]
  if t.isApp then
    fields := ("goalLastForm", str (form t.appArg!)) :: fields
    if t.appFn!.isApp then
      fields := ("goalPenultimateForm", str (form t.appFn!.appArg!)) :: fields
  if t.isAppOfArity ``Eq 3 then
    fields := ("equalityDomain", str (form t.getAppArgs[0]!)) :: fields
    if t.getUsedConstants.contains `Function.invFun then
      fields := ("usesInvFun", toJson true) :: fields
  return fields

private def goalJson (g : MVarId) : MetaM Json := g.withContext do
  let decl ← g.getDecl
  let mut hyps := #[]
  for h in decl.lctx do
    unless h.isImplementationDetail do
      let mut fields := [("name", str h.userName.toString), ("type", str (← pretty h.type)),
        ("form", str (form h.type))]
      if let some value := h.value? then fields := fields ++ [("value", str (← pretty value))]
      hyps := hyps.push (obj fields)
  return obj [("id", str g.name.toString), ("type", str (← pretty decl.type)),
    ("hypotheses", toJson hyps)]

private def goalsJson (gs : List MVarId) : MetaM Json :=
  return toJson (← gs.toArray.mapM goalJson)

private partial def levelShape : Level → Json
  | .zero => str "zero"
  | .succ l => toJson #[str "succ", levelShape l]
  | .max a b => toJson #[str "max", levelShape a, levelShape b]
  | .imax a b => toJson #[str "imax", levelShape a, levelShape b]
  | .param n => toJson #[str "param", str n.toString]
  | .mvar _ => str "level-metavariable"

/-- Ignore generated metavariable identities, binder names, and source metadata. -/
private partial def expressionShape : Expr → Json
  | .bvar i => toJson #[str "bound", toJson i]
  | .fvar _ => str "external-local"
  | .mvar _ => str "metavariable"
  | .sort l => toJson #[str "sort", levelShape l]
  | .const n levels => toJson #[str "constant", str n.toString, toJson (levels.map levelShape)]
  | .app f a => toJson #[str "app", expressionShape f, expressionShape a]
  | .lam _ t b _ => toJson #[str "lambda", expressionShape t, expressionShape b]
  | .forallE _ t b _ => toJson #[str "forall", expressionShape t, expressionShape b]
  | .letE _ t v b _ => toJson #[str "let", expressionShape t, expressionShape v, expressionShape b]
  | .lit value => toJson #[str "literal", str (reprStr value)]
  | .mdata _ e => expressionShape e
  | .proj n i e => toJson #[str "projection", str n.toString, toJson i, expressionShape e]

private def semanticGoalShape (g : MVarId) (reduceDefinitions : Bool := true) : MetaM Json := g.withContext do
  let decl ← g.getDecl
  let locals := decl.lctx.foldl (init := #[]) fun xs d => xs.push (mkFVar d.fvarId)
  let shape (e : Expr) : MetaM Json := do
    let reduced ← if reduceDefinitions then whnf e else pure e
    let normalized ← instantiateMVars reduced
    return expressionShape (normalized.abstract locals)
  let mut context := #[]
  for d in decl.lctx do
    unless d.isImplementationDetail do
      let value ← match d.value? with
        | none => pure Json.null
        | some e => shape e
      context := context.push (toJson #[← shape d.type, value])
  return obj [("target", ← shape decl.type), ("context", toJson context)]

private def semanticGoalsShape (gs : List MVarId) (reduceDefinitions : Bool := true) : MetaM Json :=
  return toJson (← gs.toArray.mapM (semanticGoalShape · reduceDefinitions))

private def hasSorryDependency (e : Expr) : MetaM Bool := do
  if e.hasSorry then return true
  for n in e.getUsedConstants do
    if (← collectAxioms n).contains ``sorryAx then return true
  return false

private def lemmaJson (name : String) (e : Expr) (isLocal : Bool) (unsafeLocal := false) : MetaM Json := do
  let type ← inferType e
  let typeText ← pretty type
  forallTelescope type fun xs conclusion => do
    let bs ← xs.mapM fun x => do
      let d ← x.fvarId!.getDecl
      let kind := if d.binderInfo.isInstImplicit then "instance"
        else if d.binderInfo.isExplicit then "explicit" else "implicit"
      return obj [("name", str d.userName.toString), ("kind", str kind), ("type", str (← pretty d.type))]
    let mut fields := [("name", str name), ("type", str typeText), ("binders", toJson bs),
      ("conclusion", str (← pretty conclusion)), ("local", toJson isLocal),
      ("hasSorry", toJson (unsafeLocal || (← hasSorryDependency e)))]
    if conclusion.isAppOfArity ``Eq 3 || conclusion.isAppOfArity ``Iff 2 then
      let args := conclusion.getAppArgs
      fields := fields ++ [("lhs", str (← pretty args[args.size - 2]!)),
        ("rhs", str (← pretty args[args.size - 1]!))]
    return obj fields

private def resolveExpr (name : Name) : MetaM (Option (Expr × Bool)) := do
  if let some (e, fields) ← resolveLocalName name then
    if fields.isEmpty then return some (e, true)
  try
    let n ← resolveGlobalConstNoOverloadCore name
    return some (← mkConstWithFreshMVarLevels n, false)
  catch _ => return none

private def inspectInGoal (g : MVarId) (name : Name) : MetaM Json := g.withContext do
  match ← resolveExpr name with
  | some (e, isLocal) => lemmaJson (if isLocal then name.toString else e.getAppFn.constName!.toString) e isLocal
  | none => return Json.null

private partial def simpArguments (fm : FileMap) (stx : Syntax) : Array String :=
  if stx.isOfKind ``Parser.Tactic.simpLemma || stx.isOfKind ``Parser.Tactic.simpStar ||
      stx.isOfKind ``Parser.Tactic.simpErase then #[(sourceText fm stx).trimAscii.toString]
  else stx.getArgs.flatMap (simpArguments fm)

private partial def hasSimpErase (stx : Syntax) : Bool :=
  stx.isOfKind ``Parser.Tactic.simpErase || stx.getArgs.any hasSimpErase

/-- Only the exact positive-occurrence config can be replayed by the fixed templates. -/
private def rewriteConfigFacts (config : Syntax) : List (String × Json) := Id.run do
  let items := config[0].getArgs
  if items.isEmpty then return [("rwCanReplay", toJson true), ("rwOccurrences", toJson (#[] : Array String))]
  if items.size == 1 then
    let value := items[0]![0]
    if value.isOfKind ``Parser.Tactic.valConfigItem && value[1].getId.eraseMacroScopes == `occs then
      let expression := value[3]
      if expression.isOfKind ``Parser.Term.app && expression[0].isOfKind ``Parser.Term.dotIdent &&
          expression[0][1].getId.eraseMacroScopes == `pos && expression[1].getNumArgs == 1 then
        let list := expression[1][0]
        if list.getKind == `«term[_]» then
          let entries := list[1].getArgs
          if !entries.isEmpty && entries.all (fun entry => entry.isNatLit?.isSome || entry.getAtomVal == ",") then
            let occurrences := entries.filterMap Syntax.isNatLit?
            if occurrences.all (· > 0) then
              return [("rwCanReplay", toJson true), ("rwOccurrences", toJson (occurrences.map toString))]
  return [("rwCanReplay", toJson false), ("rwOccurrences", toJson (#[] : Array String))]

private def syntaxFacts (fm : FileMap) (stx : Syntax) : List (String × Json) := Id.run do
  let k := stx.getKind
  let source := (sourceText fm stx).trimAscii.toString
  let sourceHead := (source.takeWhile fun c => !c.isWhitespace).toString
  let rewrite := k == ``Parser.Tactic.rwSeq || k == ``Parser.Tactic.rewriteSeq
  let kind := if ["ring", "ring!", "ring_nf", "norm_num", "norm_num1", "rfl"].contains sourceHead then sourceHead
    else if rewrite then
      if source.startsWith "nth_rw " || source.startsWith "nth_rw\n" then "nth_rw"
      else if source.startsWith "nth_rewrite " then "nth_rw" else "rw"
    else if k == ``Parser.Tactic.exact then "exact"
    else if k == ``Parser.Tactic.apply then "apply"
    else if k == ``Parser.Tactic.induction then "induction"
    else if k == ``Parser.Tactic.simp then "simp"
    else if k == ``Parser.Tactic.simpAll then "simp_all"
    else if k == ``Parser.Tactic.simpa then "simpa"
    else source.splitOn " " |>.head!
  let mut fields := [("tacticKind", str kind)]
  if rewrite then
    fields := fields ++ rewriteConfigFacts stx[1] ++ [("rwOriginalKind", str kind)]
    let rules := stx[2][1].getArgs
    if rules.size == 1 then
      fields := fields ++ [("rwTerm", str (sourceText fm rules[0]![1])),
        ("rwReverse", toJson (!rules[0]![0].isNone))]
    match Tactic.expandOptLocation stx[3] with
    | .targets #[] true => fields := fields ++ [("rwLocation", str "goal")]
    | .targets #[h] false =>
      if h.isIdent then fields := fields ++ [("rwLocation", str "hypothesis"),
        ("rwHypothesis", str h.getId.toString)]
    | _ => fields := fields ++ [("rwLocation", str "multiple")]
  if kind == "exact" || kind == "apply" then
    fields := fields ++ [("subjectTerm", str (sourceText fm stx[1]))]
  if kind == "simp" then
    fields := fields ++ [("simpOnly", toJson (!stx[3].isNone)),
      ("simpArguments", toJson (simpArguments fm stx[4])),
      ("simpCanReplay", toJson ((sourceText fm stx[1]).trimAscii.isEmpty &&
        stx[2].isNone && !hasSimpErase stx[4]))]
    match Tactic.expandOptLocation stx[5] with
    | .targets #[] true => fields := fields ++ [("simpLocation", str "goal")]
    | .targets #[h] false =>
      if h.isIdent then fields := fields ++ [("simpLocation", str "hypothesis"),
        ("simpHypothesis", str h.getId.toString)]
    | _ => fields := fields ++ [("simpLocation", str "multiple")]
  else if kind == "simp_all" || kind == "simpa" then
    fields := fields ++ [("simpCanReplay", toJson false)]
  return fields

private def operationHead (e : Expr) : Option String :=
  let n := e.getAppFn.constName?.getD .anonymous
  if n == ``HAdd.hAdd || n == ``Add.add || n == ``Nat.add then some "add"
  else if n == ``HMul.hMul || n == ``Mul.mul || n == ``Nat.mul then some "mul"
  else if n == ``HSub.hSub || n == ``Sub.sub || n == ``Nat.sub then some "sub"
  else if n == ``HPow.hPow || n == ``Pow.pow || n == ``Nat.pow then some "pow"
  else if n == ``Neg.neg then some "neg"
  else if n == `Inv.inv then some "inv"
  else none

private partial def operationsOf (e : Expr) : Array String := Id.run do
  let mut operations := (operationHead e).toArray
  for arg in e.getAppArgs do
    for op in operationsOf arg do
      unless operations.contains op do operations := operations.push op
  return operations

private partial def operationOf (e : Expr) : Option String :=
  (operationHead e).orElse fun _ => e.getAppArgs.findSome? operationOf

private def declarationValue (ci : ContextInfo) : Option Expr := do
  let n ← ci.parentDecl?
  let env := ci.cmdEnv?.getD ci.env
  let c ← env.find? n
  c.value?

private def finalDeclarationFacts (tree : InfoTree) (name : Option Name) : IO (List (String × Json)) := do
  let result := tree.foldInfo (fun ci info prior =>
    match info with
    | .ofTermInfo t =>
      if t.expr.constName? == name && name.isSome then
        match declarationValue {ci with parentDecl? := name, cmdEnv? := none} with
        | some value => some (ci, value)
        | none => prior
      else prior
    | _ => prior) none
  let some (ci, value) := result | return []
  ci.runMetaM {} do
    let hasSorry ← hasSorryDependency value
    return [("declarationHasSorry", toJson hasSorry),
      ("declarationComplete", toJson (!hasSorry && !value.hasExprMVar))]

private def isZero (e : Expr) : Bool :=
  e.rawNatLit? == some 0 ||
    (e.isAppOfArity ``OfNat.ofNat 3 && e.getAppArgs[1]!.rawNatLit? == some 0)

private def isOne (e : Expr) : Bool :=
  e.rawNatLit? == some 1 ||
    (e.isAppOfArity ``OfNat.ofNat 3 && e.getAppArgs[1]!.rawNatLit? == some 1)

private def binaryArgs? (e : Expr) : Option (Expr × Expr) :=
  if (operationHead e).any (["add", "mul", "sub", "pow"].contains ·) then
    let args := e.getAppArgs
    if args.size ≥ 2 then some (args[args.size - 2]!, args[args.size - 1]!) else none
  else none

private def identityFamily (lhs rhs : Expr) : Option String := do
  let (left, right) ← binaryArgs? lhs
  let op ← operationHead lhs
  let unaryOf (name : String) (value target : Expr) : Bool :=
    operationHead value == some name && value.getAppArgs.back? == some target
  if op == "add" then
    if (isZero left && right == rhs) || (isZero right && left == rhs) then return "zero"
    if isZero rhs && (unaryOf "neg" left right || unaryOf "neg" right left) then return "neg"
  if op == "mul" then
    if isZero rhs && (isZero left || isZero right) then return "zero"
    if (isOne left && right == rhs) || (isOne right && left == rhs) then return "one"
    if isOne rhs && (unaryOf "inv" left right || unaryOf "inv" right left) then return "inv"
  none

private def distributiveFamily (lhs rhs : Expr) : Option String := do
  if operationHead lhs != some "mul" then none else do
    let (a, b) ← binaryArgs? lhs
    let family ← operationHead rhs
    if family != "add" && family != "sub" then none else do
      let (first, second) ← binaryArgs? rhs
      if operationHead first != some "mul" || operationHead second != some "mul" then none else do
        let (x, y) ← binaryArgs? first
        let (u, v) ← binaryArgs? second
        if operationHead b == some family then
          let (left, right) ← binaryArgs? b
          if x == a && u == a && y == left && v == right then return family
        if operationHead a == some family then
          let (left, right) ← binaryArgs? a
          if x == left && u == right && y == b && v == b then return family
        none

private def finalInverseFactors? (rhs : Expr) : Option (Expr × Expr) := do
  guard (operationHead rhs == some "mul")
  let (_, last) ← binaryArgs? rhs
  guard (operationHead last == some "inv")
  let product ← last.getAppArgs.back?
  guard (operationHead product == some "mul")
  let (x, y) ← binaryArgs? product
  guard (x.isFVar && y.isFVar && x != y)
  return (x, y)

-- Use elaborated subexpressions for the board. In particular a printed '+'
-- need not be Nat addition, and an implication is not a dependent binder.
private def teachingFacts (target : Expr) : MetaM (List (String × Json)) := do
  let t := (← instantiateMVars target).consumeMData
  if t.isAppOfArity ``And 2 then
    let args := t.getAppArgs
    return [("andLeft", str (← pretty args[0]!)), ("andRight", str (← pretty args[1]!))]
  if let .forallE _ domain body .default := t then
    if body.hasLooseBVars && domain.isConstOf ``Nat then
      return [("forallNat", toJson true)]
  unless t.isAppOfArity ``Eq 3 do return []
  let args := t.getAppArgs
  let lhs := args[1]!.consumeMData
  let rhs := args[2]!.consumeMData
  let mut facts := [("eqLeft", str (← pretty lhs)), ("eqRight", str (← pretty rhs)),
    ("eqNat", toJson (args[0]!.isConstOf ``Nat))]
  let identity := identityFamily lhs rhs
  if let some family := identity then
    facts := facts ++ [("targetIdentity", str family)]
  let some (left, right) := binaryArgs? lhs | return facts
  if identity == some "inv" && (operationHead left == some "inv") != (operationHead right == some "inv") then
    let side := if operationHead left == some "inv" && left.getAppArgs.back? == some right then "left" else "right"
    facts := facts ++ [("inverseSide", str side)]
  -- An inverse of a product at the end of the RHS. Only show this exercise
  -- for a real product, with distinguishable factors, under the group rule.
  if let some (x, y) := finalInverseFactors? rhs then
    facts := facts ++ [("inverseFirst", str (← pretty x)), ("inverseLast", str (← pretty y))]
  if operationHead lhs == some "add" then
    let groupedL := operationHead left == some "add"
    let groupedR := operationHead right == some "add"
    if groupedL != groupedR then
      let some (x, y) := binaryArgs? (if groupedL then left else right) | return facts
      if operationHead x != some "add" && operationHead y != some "add" then
        facts := facts ++ [("addGrouping", str (if groupedL then "left" else "right"))]
  if let some family := distributiveFamily lhs rhs then
    let isLeft := operationHead left == some family
    let isRight := operationHead right == some family
    if isLeft != isRight then
      let factor := if isLeft then right else left
      let some (x, y) := binaryArgs? (if isLeft then left else right) | return facts
      -- Repeated factors make the two answer choices ambiguous.
      if factor != x && factor != y then
        facts := facts ++ [("distributedFactor", str (← pretty factor)),
          ("factorSide", str (if isLeft then "right" else "left"))]
  return facts

private partial def hasExplicitApplication (term : Syntax) : Bool :=
  term.isOfKind ``Parser.Term.app ||
    ((term.isOfKind ``Parser.Term.paren || term.isOfKind ``Parser.Term.typeAscription) &&
      term.getArgs.any hasExplicitApplication)

private def selectedTarget (g : MVarId) (stx : Syntax) : MetaM Expr := g.withContext do
  let location := if stx.isOfKind ``Parser.Tactic.rwSeq || stx.isOfKind ``Parser.Tactic.rewriteSeq then stx[3]
    else if stx.isOfKind ``Parser.Tactic.simp then stx[5] else Syntax.missing
  match Tactic.expandOptLocation location with
  | .targets #[h] false =>
    if let some (e, _) ← resolveExpr h.getId then return ← inferType e
    else g.getType
  | _ => g.getType

private def rewriteTypeFacts (g : MVarId) (stx : Syntax) : MetaM (List (String × Json)) := g.withContext do
  unless stx.isOfKind ``Parser.Tactic.rwSeq || stx.isOfKind ``Parser.Tactic.rewriteSeq do return []
  let rules := stx[2][1].getArgs
  unless rules.size == 1 do return []
  let saved ← saveState
  let facts ← try
    let term := rules[0]![1]
    let e ← Term.TermElabM.run' (Term.elabTerm term none)
    if ← hasSorryDependency e then return []
    let root := e.getAppFn
    let rootName ← if root.isFVar then pure (← root.fvarId!.getDecl).userName.toString
      else pure (root.constName?.map Name.toString |>.getD "")
    let rootFacts := if rootName.isEmpty then [] else
      [("rwHeadName", str rootName), ("rwHasExplicitArgs", toJson (hasExplicitApplication term))]
    let type ← instantiateMVars (← inferType e)
    -- Match the rewrite tactic's telescope reduction, including reducible aliases
    -- and lemmas whose remaining arguments have not been supplied yet.
    let (_, _, conclusion) ← forallMetaTelescopeReducing type
    let conclusion ← whnf conclusion
    let equality := conclusion.isAppOfArity ``Eq 3
    let equivalence := conclusion.isAppOfArity ``Iff 2
    let kind := if equality then "equality" else if equivalence then "iff" else "non_rewrite"
    -- A bare definition name can also be rewritten via its equation theorems.
    -- Do not label such an input invalid merely because its value is not a proof.
    let definitionName? := match term with
      | `($id:ident) => some id.getId
      | `(@$id:ident) => some id.getId
      | _ => none
    let definitionInput ← match definitionName?, root.constName? with
      | some _, some name => do pure (← getEqnsFor? name).isSome
      | _, _ => pure false
    let typeText ← pretty type
    let inputFacts := if e.hasExprMVar || conclusion.getAppFn.isMVar || definitionInput then [] else
      [("rwInputKind", str kind), ("rwInputType", str typeText)]
    unless equality || equivalence do return rootFacts ++ inputFacts
    let args := conclusion.getAppArgs
    let lhs := args[args.size - 2]!
    let rhs := args[args.size - 1]!
    let (pattern, replacement) := if rules[0]![0].isNone then (lhs, rhs) else (rhs, lhs)
    -- A concrete local equality can be compared with the full target even
    -- when the latter is a conjunction, inequality, or another proposition.
    let target ← selectedTarget g stx
    let orientation := if equality && e.isFVar && !conclusion.hasExprMVar &&
        (target.find? (· == replacement)).isSome && (target.find? (· == pattern)).isNone then
      [("rwOnlyReplacementPresent", toJson true)] else []
    let locals ← if pattern.isFVar then do
      let patternType ← inferType pattern
      let targetLocals := (← getLCtx).foldl (init := #[]) fun ns d =>
        if !d.isImplementationDetail && d.type == patternType && target.containsFVar d.fvarId
          then ns.push d.userName.toString else ns
      pure [("rwPatternLocal", str (← pattern.fvarId!.getDecl).userName.toString),
        ("rwTargetLocals", toJson targetLocals)]
      else pure []
    let identity := (identityFamily lhs rhs).toList.map fun family => ("rwIdentityFamily", str family)
    let distribution := (distributiveFamily lhs rhs).toList.map fun family => ("rwDistributiveFamily", str family)
    return rootFacts ++ inputFacts ++ identity ++ distribution ++ locals ++ orientation ++
      [("rwPattern", str (← pretty pattern)), ("rwReplacement", str (← pretty replacement))]
  catch _ => pure []
  saved.restore
  return facts

private def explicitCoercion (e : Expr) : Bool :=
  e.getUsedConstants.any fun n =>
    [`Coe.coe, `CoeTC.coe, `CoeHTCT.coe, `CoeDep.coe, `Nat.cast, `Int.cast,
     `NatCast.natCast, `IntCast.intCast, `Int.ofNat].contains n

private def diagramFacts (g : MVarId) (stx : Syntax) : MetaM (List (String × Json)) := g.withContext do
  unless stx.isOfKind ``Parser.Tactic.rwSeq || stx.isOfKind ``Parser.Tactic.rewriteSeq do return []
  let rules := stx[2][1].getArgs
  unless rules.size == 1 do return []
  let saved ← saveState
  let facts ← try
    let term := rules[0]![1]
    let e ← Term.TermElabM.run' (Term.elabTerm term none)
    let (_, _, conclusion) ← forallMetaTelescope (← inferType e)
    unless conclusion.isAppOfArity ``Eq 3 do return []
    let cargs := conclusion.getAppArgs
    let pattern := if rules[0]![0].isNone then cargs[1]! else cargs[2]!
    let goal ← selectedTarget g stx
    unless goal.isAppOfArity ``Eq 3 do return []
    let target := goal.getAppArgs[1]!
    let some op := operationHead target | return []
    let targetText ← pretty target
    let (label, firstLabel, secondLabel) := match op with
      | "add" => ("加法", "第一个加数", "第二个加数")
      | "mul" => ("乘法", "第一个因子", "第二个因子")
      | "sub" => ("减法", "被减数", "减数")
      | "pow" => ("乘方", "底数", "指数")
      | "neg" => ("取负", "取负的对象", "")
      | "inv" => ("取逆", "取逆的对象", "")
      | _ => (op, "第一部分", "第二部分")
    let mut facts := [("goal_subterm", str targetText), ("needed_shape", str targetText),
      ("operation", str label), ("modelLimitNote", str s!"这里只对照等式左侧{label}项的结构；诊断依据是 Lean 候选实验，并非完整的合一过程，也不表示目标中其他位置没有匹配。")]
    let some (left, right) := binaryArgs? target | return facts
    let some (pLeft, pRight) := binaryArgs? pattern | return facts
    unless operationHead pattern == some op do return facts
    if op == "add" then
      if isZero left then facts := facts ++ [("literal", str "0"), ("position", str "加号左边")]
      else if isZero right then facts := facts ++ [("literal", str "0"), ("position", str "加号右边")]
    let firstSaved ← saveState
    let leftMatches ← isDefEq pLeft left
    firstSaved.restore
    let secondSaved ← saveState
    let rightMatches ← isDefEq pRight right
    secondSaved.restore
    if !leftMatches then
      facts := facts ++ [("matchStatus", str "mismatch"),
        ("mismatchDetail", str s!"{firstLabel}：引理模式是 {← pretty pLeft}，目标中是 {← pretty left}。")]
    else if !rightMatches then
      facts := facts ++ [("matchStatus", str "mismatch"),
        ("mismatchDetail", str s!"{secondLabel}：引理模式是 {← pretty pRight}，目标中是 {← pretty right}。")]
    else if ← isDefEq pattern target then facts := facts ++ [("matchStatus", str "matched")]
    return facts
  catch _ => pure []
  saved.restore
  return facts

-- Use local proposition identities, never the printed spelling of an arrow.
-- In particular, a function between data types is not a logical implication.
private def simpleImplicationFacts (source target : Expr) : MetaM (List (String × Json)) := do
  let .forallE _ p q .default := source.consumeMData | return []
  unless p.isFVar && q.isFVar && p != q do return []
  unless (← isProp p) && (← isProp q) do return []
  let goal := target.consumeMData
  let converse := match goal with
    | .forallE _ a b .default => a == q && b == p
    | _ => false
  unless converse || goal == q do return []
  return [("implicationKind", str (if converse then "converse" else "premise")),
          ("implicationInput", str (← pretty p)), ("implicationOutput", str (← pretty q))]

private def termMatchFacts (g : MVarId) (stx : Syntax) : MetaM (List (String × Json)) := g.withContext do
  let isApply := stx.isOfKind ``Parser.Tactic.apply
  let isExact := stx.isOfKind ``Parser.Tactic.exact
  unless isApply || isExact do return []
  let saved ← saveState
  let facts ← try
    let target ← g.getType
    let e ← Term.TermElabM.run' (Term.elabTerm stx[1] none)
    if e.hasSorry then return []
    let type ← inferType e
    let subjectHead := if type.isForall then "forall"
      else type.consumeMData.getAppFn.constName?.map Name.toString |>.getD ""
    let sourceType ← pretty type
    let (mvars, _, conclusion) ← if isApply then forallMetaTelescope type
      else pure (#[], #[], type)
    let implication ← if isExact then simpleImplicationFacts type target else pure []
    let basicFacts := implication ++ [("subjectType", str sourceType), ("subjectConclusion", str (← pretty conclusion)),
      ("subjectTypeHead", str subjectHead), ("subjectRelation", str subjectHead),
      ("hasCoercion", toJson (explicitCoercion e || explicitCoercion type || explicitCoercion target))]
    unless ← isDefEq conclusion target do
      return basicFacts ++ [("matchStatus", str "mismatch"),
        ("modelLimitNote", str "Lean 未能完成这次类型匹配；此图不推断实例搜索、定义展开或隐式参数的具体失败位置。")]
    let mut assignments := []
    -- Include arguments already supplied by the student, preserving real binder names.
    let mut fnType ← inferType e.getAppFn
    for arg in e.getAppArgs do
      fnType ← whnf fnType
      if let .forallE name domain body _ := fnType then
        let value ← instantiateMVars arg
        unless name.isAnonymous || value.hasExprMVar || (← isProp domain) do
          assignments := assignments ++ [(name.toString, str (← pretty value))]
        fnType := body.instantiate1 arg
    -- Applying a theorem can additionally infer its remaining data/type parameters.
    for mvar in mvars do
      let decl ← mvar.mvarId!.getDecl
      let value ← instantiateMVars mvar
      unless decl.userName.isAnonymous || value.hasExprMVar || (← isProp decl.type) do
        if !assignments.any (fun (name, _) => name == decl.userName.toString) then
          assignments := assignments ++ [(decl.userName.toString, str (← pretty value))]
    return basicFacts ++ [("matchStatus", str "matched"), ("matchAssignments", str (obj assignments).compress)]
  catch _ => pure [("modelLimitNote", str "无法可靠提取这次应用的参数匹配；仅显示当前目标和真实类型。")]
  saved.restore
  return facts

private def inductionInfoAt (tree : InfoTree) (pos : String.Pos.Raw) : Option (ContextInfo × TacticInfo) :=
  tree.foldInfo (fun ci info best =>
    match info with
    | .ofTacticInfo ti =>
      if contains ti.stx pos && ti.stx.isOfKind ``Parser.Tactic.induction then
        match best with
        | none => some (ci, ti)
        | some (_, old) => if spanSize ti.stx < spanSize old.stx then some (ci, ti) else best
      else best
    | _ => best) none

private def proofInfoAt (tree : InfoTree) (pos : String.Pos.Raw) : Option (ContextInfo × TermInfo) :=
  tree.foldInfo (fun ci info best =>
    match info with
    | .ofTermInfo ti =>
      if contains ti.stx pos && ti.stx.isOfKind ``Parser.Term.byTactic then
        match best with
        | none => some (ci, ti)
        | some (_, old) => if spanSize ti.stx > spanSize old.stx then some (ci, ti) else best
      else best
    | _ => best) none

private def usesNatIH (g : MVarId) (used : Array Name)
    (indCtx : ContextInfo) (ind : TacticInfo) : MetaM Bool := g.withContext do
  let some oldGoal := ind.goalsBefore.head? | return false
  let some oldDecl := indCtx.mctx.findDecl? oldGoal | return false
  let some varName := (identifiers ind.stx[1])[0]? | return false
  let some oldVar := oldDecl.lctx.findFromUserName? varName | return false
  unless oldVar.type.isConstOf ``Nat do return false
  let generalizedNames := identifiers ind.stx[3]
  for localDecl in (← getLCtx) do
    if used.contains localDecl.userName && (oldDecl.lctx.find? localDecl.fvarId).isNone then
      if ← isProp localDecl.type then
        let saved ← saveState
        let didMatch ← try
          let mut vars := #[mkFVar oldVar.fvarId]
          let mut values := #[← mkFreshExprMVar oldVar.type]
          for n in generalizedNames do
            if let some d := oldDecl.lctx.findFromUserName? n then
              vars := vars.push (mkFVar d.fvarId)
              values := values.push (← mkFreshExprMVar d.type)
          let expected := oldDecl.type.replaceFVars vars values
          let (_, _, body) ← forallMetaTelescopeReducing localDecl.type
          isDefEq expected body
        catch _ => pure false
        saved.restore
        if didMatch then return true
  return false

private def selectDirectProof (tree : InfoTree) (fm : FileMap) (pos : String.Pos.Raw)
    (diagnostics : Array Widget.InteractiveDiagnostic) : IO (Option TacticSelection) := do
  let terms := tree.foldInfo (fun ci info terms =>
    let candidate := match info with
      | .ofTermInfo term => some (term.stx, term.lctx, term.expectedType?)
      | .ofPartialTermInfo term => some (term.stx, term.lctx, term.expectedType?)
      | _ => none
    match candidate with
    | some (stx, lctx, some expected) =>
      if ci.parentDecl?.isSome && contains stx pos && !stx.isOfKind ``Parser.Term.byTactic then
        terms.push (ci, stx, lctx, expected)
      else terms
    | _ => terms) (#[] : Array (ContextInfo × Syntax × LocalContext × Expr))
  for (ci, stx, lctx, expected) in terms.qsort (fun a b => spanSize a.2.1 < spanSize b.2.1) do
    let diagnostic := diagnostics.find? fun d =>
      d.severity? == some Lsp.DiagnosticSeverity.error &&
        contains stx (fm.lspPosToUtf8Pos d.range.start) &&
        contains stx (fm.lspPosToUtf8Pos d.range.end) &&
        (d.toDiagnostic.message.startsWith "Type mismatch" || d.toDiagnostic.message.startsWith "Application type mismatch")
    if let some d := diagnostic then
      let selected ← ci.runMetaM lctx <| withLocalInstances
          (lctx.foldr (fun decl instances => if decl.binderInfo.isInstImplicit then decl :: instances else instances) []) do
        let expected ← instantiateMVars expected
        unless ← isProp expected do return none
        if expected.hasExprMVar then return none
        let goal ← mkFreshExprMVar expected
        let mctx ← getMCtx
        let ngen ← getNGen
        let sourceInfo := SourceInfo.synthetic (stx.getPos?.getD pos) (stx.getTailPos?.getD pos) false
        let exactSyntax := Syntax.node sourceInfo ``Parser.Tactic.exact #[mkAtom "exact", stx]
        let tactic : TacticInfo := {
          elaborator := .anonymous
          stx := exactSyntax
          mctxBefore := mctx
          mctxAfter := mctx
          goalsBefore := [goal.mvarId!]
          goalsAfter := [goal.mvarId!]
        }
        return some ({
          context := {ci with mctx, ngen}
          tactic
          focus := exactSyntax
          diagnostic? := some d
          extraFacts := [("directTermProof", toJson true)]
        } : TacticSelection)
      if selected.isSome then return selected
  return none

private def selectProofState (tree : InfoTree) (fm : FileMap) (pos : String.Pos.Raw)
    (diagnostics : Array Widget.InteractiveDiagnostic) : IO (Option TacticSelection) := do
  match selectTactic tree fm pos diagnostics with
  | some selected => return some selected
  | none => selectDirectProof tree fm pos diagnostics

private def snapshotCore (fm : FileMap) (cmd : Syntax) (tree : InfoTree)
    (pos : String.Pos.Raw) (diagnostics : Array Widget.InteractiveDiagnostic) : IO Json := do
  let some selected ← selectProofState tree fm pos diagnostics
    | do
      let declarationName := tree.foldInfo (fun ci _ prior => prior.orElse (fun _ => ci.parentDecl?)) none
      let facts ← finalDeclarationFacts tree declarationName
      let mut fields := [("goals", toJson (#[] : Array Json)), ("tactic", str ""),
        ("lemmas", toJson (#[] : Array Json)), ("facts", obj (facts ++ [("diagnosticAssociated", toJson false)]))]
      if let some r := cmd.getRange? then fields := fields ++ [("declarationRange", toJson (r.toLspRange fm))]
      if let some n := declarationName then fields := fields ++ [("declarationName", str n.toString)]
      return obj fields
  if selected.extraFacts.contains ("compoundStateUnavailable", toJson true) then
    return obj [("goals", toJson (#[] : Array Json)), ("tactic", str ""),
      ("lemmas", toJson (#[] : Array Json)), ("facts", obj [("diagnosticAssociated", toJson false),
        ("compoundStateUnavailable", toJson true)])]
  let ti := selected.tactic
  let ci := selected.context
  let ci := {ci with mctx := ti.mctxBefore}
  let proofFacts ← match proofInfoAt tree (ti.stx.getPos?.getD pos) with
    | none => finalDeclarationFacts tree ci.parentDecl?
    | some (proofCtx, proofInfo) => proofCtx.runMetaM proofInfo.lctx do
      let e ← instantiateMVars proofInfo.expr
      let hasSorry ← hasSorryDependency e
      return [("declarationHasSorry", toJson hasSorry),
        ("declarationComplete", toJson (!hasSorry && !e.hasExprMVar))]
  let (tacticFacts, goalsAfter) ← ({ci with mctx := ti.mctxAfter}).runMetaM {} do
    let unresolved ← ti.goalsAfter.filterM fun (g : MVarId) => return !(← g.isAssigned)
    let mut closed := false
    let mut tacticHasSorry := false
    let mut originalAssigned := false
    if let some g := ti.goalsBefore.head? then
      originalAssigned ← g.isAssigned
      let e ← instantiateMVars (mkMVar g)
      tacticHasSorry ← hasSorryDependency e
      closed := !e.hasExprMVar && !tacticHasSorry
    let localError := diagnostics.any fun d =>
      d.severity? == some Lsp.DiagnosticSeverity.error && contains ti.stx (fm.lspPosToUtf8Pos d.range.start)
    let before ← ci.runMetaM {} (goalsJson ti.goalsBefore)
    let after ← goalsJson unresolved
    let beforeShape ← ci.runMetaM {} (semanticGoalsShape ti.goalsBefore)
    let afterShape ← semanticGoalsShape unresolved
    let succeeded := !localError && !tacticHasSorry
    return ([("tacticChanged", toJson (before != after)), ("tacticClosed", toJson closed),
      ("afterGoalCount", str (toString unresolved.length)),
      ("tacticOriginalGoalAssigned", toJson originalAssigned),
      ("tacticStructuralProgress", toJson (originalAssigned && beforeShape != afterShape)),
      ("tacticHasSorry", toJson tacticHasSorry), ("tacticSucceeded", toJson succeeded)],
      if succeeded then some after else none)
  let activeGoals := if selected.afterState then ti.goalsAfter else ti.goalsBefore
  let activeContext := if selected.afterState then {ci with mctx := ti.mctxAfter} else ci
  activeContext.runMetaM {} do
    let (lemmas, facts) ← if let some g := activeGoals.head? then
      g.withContext do
        let mut lemmas := #[]
        for n in identifiers selected.focus do
          if let some (e, isLocal) ← resolveExpr n then
            if ← isProp (← inferType e) then
              let lemma ← lemmaJson (if isLocal then n.toString else e.getAppFn.constName!.toString) e isLocal
              unless lemmas.contains lemma do lemmas := lemmas.push lemma
        let rawType ← g.getType
        let type ← whnf rawType
        let rawHead := rawType.consumeMData.getAppFn.constName?.map Name.toString |>.getD ""
        let head := if rawHead == "LT.lt" || rawHead == "LE.le" then rawHead
          else if type.isForall then "forall"
          else type.getAppFn.constName?.map Name.toString |>.getD ""
        let mut facts := [("goalHead", str head), ("goal_head", str head),
          ("goalShape", str (← pretty type)), ("targetKind", str head), ("goalRelation", str rawHead)]
        facts := courseFacts rawType ++ facts
        let target ← selectedTarget g selected.focus
        facts := facts ++ (← teachingFacts target)
        facts := facts ++ [("goalOperations", toJson (operationsOf target))]
        if let some op := operationOf target then facts := facts ++ [("goalOperation", str op)]
        let env ← getEnv
        for n in rawType.getUsedConstants do
          if (env.getModuleIdxFor? n).isNone then
            if let some (.defnInfo _) := env.find? n then
              facts := facts ++ [("goalDefinition", str n.toString)]
              break
        let names := (← getLCtx).foldl (init := #[]) fun ns d =>
          if d.isImplementationDetail then ns else ns.push d.userName.toString
        return (lemmas, facts ++ [("hypothesisNames", toJson names)] ++
          (← rewriteTypeFacts g selected.focus) ++ (← diagramFacts g selected.focus) ++
          (← termMatchFacts g selected.focus))
      else pure (#[], [])
    let mut facts := facts ++ syntaxFacts fm selected.focus ++ proofFacts ++ tacticFacts ++ selected.extraFacts ++
      [("diagnosticAssociated", toJson selected.diagnostic?.isSome),
       ("stateSelection", str (if selected.afterState then "after-unsolved" else "before"))]
    if let some d := selected.diagnostic? then
      facts := facts ++ [("diagnosticRangeJson", str (toJson d.range).compress)]
    let induction := inductionInfoAt tree (ti.stx.getPos?.getD pos)
    if let some (indCtx, ind) := induction then
      let stx := ind.stx
      let vars := identifiers stx[1]
      if let some n := vars[0]? then facts := facts ++ [("inductionVariable", str n.toString)]
      facts := facts ++ [("generalizingVariables", toJson ((identifiers stx[3]).map Name.toString))]
      if let some oldGoal := ind.goalsBefore.head? then
        if let some oldDecl := ind.mctxBefore.findDecl? oldGoal then
          if let some variableName := vars[0]? then
            if let some inductionDecl := oldDecl.lctx.findFromUserName? variableName then
              facts := facts ++ [("inductionVariableType", str (← pretty inductionDecl.type))]
              let mut candidates := #[]
              let mut alternatives := #[]
              for d in oldDecl.lctx do
                if d.fvarId != inductionDecl.fvarId && !d.isImplementationDetail &&
                    !(identifiers stx[3]).contains d.userName && oldDecl.type.containsFVar d.fvarId then
                  unless ← isProp d.type do
                    candidates := candidates.push d.userName.toString
                    let saved ← saveState
                    let sameType ← isDefEq d.type inductionDecl.type
                    saved.restore
                    if sameType then alternatives := alternatives.push d.userName.toString
              facts := facts ++ [("generalizationCandidates", toJson candidates)]
              if let some alternative := alternatives[0]? then
                facts := facts ++ [("alternativeInductionVariable", str alternative)]
      if let some g := ti.goalsBefore.head? then
        facts := facts ++ [("usesInductionHypothesis", toJson (← usesNatIH g (identifiers ti.stx)
          {indCtx with mctx := ind.mctxBefore} ind))]
    let mut fields := [("goals", ← goalsJson activeGoals),
      ("tactic", str (sourceText fm ti.stx)), ("lemmas", toJson lemmas), ("facts", obj facts)]
    if let some goals := goalsAfter then fields := fields ++ [("goalsAfter", goals)]
    if let some r := ti.stx.getRange? then fields := fields ++ [("tacticRange", toJson (r.toLspRange fm))]
    if let some r := cmd.getRange? then fields := fields ++ [("declarationRange", toJson (r.toLspRange fm))]
    if let some n := ci.parentDecl? then fields := fields ++ [("declarationName", str n.toString)]
    if let some (_, ind) := induction then
      let stx := ind.stx
      fields := fields ++ [("inductionText", str (sourceText fm stx))]
      if let some r := stx.getRange? then fields := fields ++ [("inductionRange", toJson (r.toLspRange fm))]
    return obj fields

private def fullCommandAt (doc : FileWorker.EditableDocument) (pos : String.Pos.Raw) :
    ServerTask (Option (Syntax × InfoTree)) :=
  RequestM.findCmdParsedSnap doc pos |>.bindCheap fun
    | none => .pure none
    | some parsed => parsed.elabSnap.infoTreeSnap.task.asServerTask.mapCheap fun snap =>
      snap.infoTree?.map fun tree => (parsed.stx, tree)

private def withTactic (pos : Lsp.Position)
    (f : ContextInfo → TacticInfo → IO Json) : RequestM (RequestTask Json) := do
  let doc ← RequestM.readDoc
  let p := doc.meta.text.lspPosToUtf8Pos pos
  RequestM.mapTaskCostly (fullCommandAt doc p) fun
    | none => return Json.null
    | some (_, tree) => do
      match ← selectProofState tree doc.meta.text p (← doc.diagnosticsRef.get) with
      | none => return Json.null
      | some selected =>
        if selected.extraFacts.contains ("compoundStateUnavailable", toJson true) then return Json.null
        let ti := selected.tactic
        let ti := if selected.afterState then {ti with mctxBefore := ti.mctxAfter, goalsBefore := ti.goalsAfter} else ti
        f {selected.context with mctx := ti.mctxBefore} ti

@[server_rpc_method]
def snapshot (p : PositionParams) : RequestM (RequestTask Json) := do
  let doc ← RequestM.readDoc
  let pos := doc.meta.text.lspPosToUtf8Pos p.pos
  RequestM.mapTaskCostly (fullCommandAt doc pos) fun
    | none => return Json.null
    | some (cmd, tree) => do snapshotCore doc.meta.text cmd tree pos (← doc.diagnosticsRef.get)

/- Reading follows the cursor, even in a correct file. Do not select a nearby
   diagnostic, run candidates, or interpret a recovery term as a proof. -/
private def readingCore (fm : FileMap) (cmd : Syntax) (tree : InfoTree)
    (pos : String.Pos.Raw) (diagnostics : Array Widget.InteractiveDiagnostic) : IO Json := do
  let term := tree.foldInfo (fun ci info best =>
    match info with
    | .ofTermInfo ti =>
      if contains ti.stx pos && originalSyntax ti.stx && !ti.stx.isOfKind ``Parser.Term.byTactic then
        match best with
        | none => some (ci, ti)
        | some (_, old) => if spanSize ti.stx < spanSize old.stx then some (ci, ti) else best
      else best
    | _ => best) none
  let mut facts := []
  if let some (ci, ti) := term then
    let text := sourceText fm ti.stx
    if !text.isEmpty && text.length ≤ 120 then
      facts ← ci.runMetaM ti.lctx do
        try
          let ty ← instantiateMVars (← inferType ti.expr)
          if ty.hasExprMVar || ti.expr.hasSorry then return []
          return [("readingTerm", str text), ("readingType", str (← pretty ty))]
        catch _ => return []
  let mut fields := [("lemmas", toJson (#[] : Array Json))]
  if let some r := cmd.getRange? then fields := fields ++ [("declarationRange", toJson (r.toLspRange fm))]
  -- Several generated steps may carry the same range as the original
  -- command, e.g. the trailing rotate_right in the expansion of have.
  let some (ci, ti) := tacticAt tree pos true
    | return obj (fields ++ [("goals", toJson (#[] : Array Json)), ("tactic", str ""), ("facts", obj facts)])
  let before ← ({ci with mctx := ti.mctxBefore}).runMetaM {} (goalsJson ti.goalsBefore)
  fields := fields ++ [("goals", before), ("tactic", str (sourceText fm ti.stx))]
  if let some r := ti.stx.getRange? then fields := fields ++ [("tacticRange", toJson (r.toLspRange fm))]
  let failed := diagnostics.any fun d => d.severity? == some Lsp.DiagnosticSeverity.error &&
    contains ti.stx (fm.lspPosToUtf8Pos d.range.start)
  if failed then
    facts := ("readingError", toJson true) :: facts
  else
    let after ← ({ci with mctx := ti.mctxAfter}).runMetaM {} do
      for g in ti.goalsBefore do
        if (← instantiateMVars (mkMVar g)).hasSorry then return none
      let unresolved ← ti.goalsAfter.filterM fun (g : MVarId) => return !(← g.isAssigned)
      return some (← goalsJson unresolved)
    if let some gs := after then fields := fields ++ [("goalsAfter", gs)]
  return obj (fields ++ [("facts", obj facts)])

private def withReadingTree (position : Lsp.Position)
    (f : FileMap → Syntax → InfoTree → String.Pos.Raw → Array Widget.InteractiveDiagnostic → IO Json) :
    RequestM (RequestTask Json) := do
  let doc ← RequestM.readDoc
  let pos := doc.meta.text.lspPosToUtf8Pos position
  RequestM.mapTaskCostly (fullCommandAt doc pos) fun
    | none => return Json.null
    | some (cmd, tree) => do f doc.meta.text cmd tree pos (← doc.diagnosticsRef.get)

@[server_rpc_method]
def readStep (p : PositionParams) : RequestM (RequestTask Json) :=
  withReadingTree p.pos readingCore

private def describeProofTerm (value expected : Expr) : MetaM Json := do
  let target ← instantiateMVars expected
  let proof ← instantiateMVars value
  if target.hasExprMVar || proof.hasExprMVar || !(← isProp target) then return Json.null
  if (← hasSorryDependency proof) || (← hasSorryDependency target) then
    return obj [("status", str "admitted")]
  let actual ← instantiateMVars (← inferType proof)
  if actual.hasExprMVar || !(← isDefEq actual target) then return Json.null
  let body ← withOptions (fun o => (o.setBool `pp.proofs true).set `pp.maxSteps (1500 : Nat)) (pretty proof)
  let expectedText ← pretty target
  let actualText ← pretty actual
  if expectedText.length > 2400 || actualText.length > 2400 then return Json.null
  let fields := [("status", str "matched"), ("expected", str expectedText), ("actual", str actualText)]
  if body.length > 3000 then return obj fields
  let mut references := #[]
  for n in proof.getUsedConstants do
    if references.size >= 64 then break
    let name := n.toString
    if name.length <= 180 then references := references.push name
  return obj (("term", str body) :: ("references", toJson references) :: fields)

-- The reader points at the first token after the declaration's :=. Never
-- substitute a nested 'have' proof for a missing outer term.
@[server_rpc_method]
def readProofTerm (p : PositionParams) : RequestM (RequestTask Json) :=
  withReadingTree p.pos fun fm cmd tree pos diagnostics => do
    if diagnostics.any (fun d => d.severity? == some Lsp.DiagnosticSeverity.error &&
        contains cmd (fm.lspPosToUtf8Pos d.range.start)) then
      return obj [("status", str "error")]
    let whole (stx : Syntax) := originalSyntax stx && stx.getPos? == some pos &&
      stx.getTailPos? == cmd.getTailPos?
    let block := tree.foldInfo (fun ci info best => match info with
      | .ofTacticInfo ti =>
        if whole ti.stx && ti.stx.isOfKind ``Parser.Term.byTactic
        then some (ci, ti) else best
      | _ => best) none
    if let some (ci, ti) := block then
      let [goal] := ti.goalsBefore | return Json.null
      let some decl := ti.mctxBefore.findDecl? goal | return Json.null
      return ← ({ci with mctx := ti.mctxAfter}).runMetaM decl.lctx do
        describeProofTerm (mkMVar goal) decl.type
    let term := tree.foldInfo (fun ci info best =>
      match info with
      | .ofTermInfo ti =>
        if whole ti.stx && ti.expectedType?.isSome && best.isNone then some (ci, ti) else best
      | _ => best) none
    let some (ci, ti) := term | return Json.null
    ci.runMetaM ti.lctx do
      let some expected := ti.expectedType? | return Json.null
      describeProofTerm ti.expr expected

-- A local proof introduced by "have" is stored as a free variable, even
-- when its value was sorry. Track the corresponding earlier assignments
-- by local identity so shadowing or an unrelated later sorry is harmless.
private def admittedLocals (tree : InfoTree) (pos : String.Pos.Raw) : MetaM (Array FVarId) := do
  let context ← getLCtx
  let earlier := tree.foldInfo (fun _ info steps => match info with
    | .ofTacticInfo ti =>
      if originalSyntax ti.stx && !isWrapper ti.stx && ti.stx.getTailPos?.any (· ≤ pos) then
        steps.push ti
      else steps
    | _ => steps) (#[] : Array TacticInfo)
  let mut admitted := #[]
  for ti in earlier do
    let some old := ti.goalsBefore.head? | continue
    let some prev := ti.mctxBefore.findDecl? old | continue
    for g in ti.goalsAfter do
      let some next := ti.mctxAfter.findDecl? g | continue
      let added := next.lctx.foldl (init := #[]) fun ids d =>
        if !d.isImplementationDetail && (context.find? d.fvarId).isSome && (prev.lctx.find? d.fvarId).isNone
        then ids.push d.fvarId else ids
      if !added.isEmpty then
        let proof ← withMCtx ti.mctxAfter (instantiateMVars (mkMVar old))
        if admitted.any (proof.containsFVar ·) || (← hasSorryDependency proof) then
          admitted := admitted ++ added
  return admitted

private def resolveReadingExpr (name : Name) : MetaM (Option (Expr × Bool)) := do
  let some (e, isLocal) ← resolveExpr name | return none
  if isLocal then
    -- Lean includes the recursive declaration itself among implementation
    -- locals. Using it here would "prove" any theorem by referring to itself.
    let .fvar id := e | return none
    if (← id.getDecl).isImplementationDetail then return none
  return some (e, isLocal)

private def readingNames (p : ReadingNamesParams) (admitted : Array FVarId) : MetaM Json := do
  let mut found := #[]
  for name in p.names do
    try
      if let some (e, localName) ← resolveReadingExpr name.toName then
        found := found.push (← lemmaJson name e localName (admitted.any (e.containsFVar ·)))
    catch _ => continue
  return toJson found

@[server_rpc_method]
def inspectReadingNames (p : ReadingNamesParams) : RequestM (RequestTask Json) :=
  withReadingTree p.pos fun _ _ tree pos _ => do
    if let some (ci, ti) := tacticAt tree pos true then
      if let some g := ti.goalsBefore.head? then
        return ← ({ci with mctx := ti.mctxBefore}).runMetaM {} do
          g.withContext do readingNames p (← admittedLocals tree pos)
    -- A declaration header has no tactic goal. Look up imported names in
    -- its command environment without borrowing hypotheses from nearby steps.
    let some ci := tree.foldInfo (fun ci _ found => found.orElse (fun _ => some ci)) none
      | return Json.null
    ci.runMetaM {} (readingNames p #[])

@[server_rpc_method]
def inspectName (p : NameParams) : RequestM (RequestTask Json) :=
  withTactic p.pos fun ci ti => ci.runMetaM {} do
    let some g := ti.goalsBefore.head? | return Json.null
    inspectInGoal g p.name.toName

private def runExperiment (p : ExperimentParams) (ci : ContextInfo) (ti : TacticInfo)
    (prepare : MetaM Syntax) : IO Json :=
  ci.runMetaM {} do
    let some g := ti.goalsBefore.head?
      | return obj [("candidate", str p.code), ("status", str "error"), ("changed", toJson false),
          ("closed", toJson false), ("remainingGoals", toJson (#[] : Array Json)),
          ("message", str "No goal at this position"), ("durationMs", toJson (0 : Nat))]
    g.withContext do
      let before ← goalsJson ti.goalsBefore
      let beforeShape ← semanticGoalsShape ti.goalsBefore false
      try
        let parsed ← prepare
        -- A tactic may log an elaboration error and still return goals.
        -- Only count the messages of this trial, never the student's error.
        Core.setMessageLog {}
        let (generated, _) ← Elab.runTactic g parsed { errToSorry := false }
        if let some err := (← getThe Core.State).messages.toList.find? (·.severity == .error) then
          throwError "{err.data}"
        let remaining := generated ++ ti.goalsBefore.tail!
        let after ← goalsJson remaining
        let proof ← instantiateMVars (mkMVar g)
        if ← hasSorryDependency proof then
          return obj [("candidate", str p.code), ("status", str "rejected"), ("changed", toJson false),
            ("closed", toJson false), ("remainingGoals", before),
            ("message", str "候选依赖尚未完成的证明，不能作为诊断证据。"), ("durationMs", toJson (0 : Nat))]
        let closed := generated.isEmpty && !proof.hasExprMVar
        if generated.isEmpty && !closed then
          throwError "仍有未确定的证明项。"
        let afterShape ← semanticGoalsShape remaining false
        return obj [("candidate", str p.code), ("status", str "accepted"),
          ("changed", toJson (beforeShape != afterShape)), ("closed", toJson closed),
          ("remainingGoals", after), ("durationMs", toJson (0 : Nat))]
      catch e =>
        return obj [("candidate", str p.code), ("status", str "rejected"), ("changed", toJson false),
          ("closed", toJson false), ("remainingGoals", before),
          ("message", str (← e.toMessageData.toString)), ("durationMs", toJson (0 : Nat))]

@[server_rpc_method]
def experiment (p : ExperimentParams) : RequestM (RequestTask Json) :=
  withTactic p.pos fun ci ti => runExperiment p ci ti do
    -- Debug candidates may contain a complete tactic sequence.
    let wrapped := "by\n  " ++ p.code.replace "\n" "\n  "
    match Parser.runParserCategory (← getEnv) `term wrapped with
    | .ok stx => pure stx[1]
    | .error msg => throwError "{msg}"

-- Reader trial input never goes through the Lean parser. Splice only
-- resolved identifiers into the fixed syntax of the supported actions.
private def readingSyntax (p : ReadingTrialParams) (admitted : Array FVarId) : MetaM Syntax := do
  let check (s : String) (mustBeLocal : Bool) : MetaM Ident := do
    let some (e, isLocal) ← resolveReadingExpr s.toName | throwError "Unknown identifier {s}"
    if mustBeLocal && !isLocal then throwError "Not a local hypothesis: {s}"
    if admitted.any (e.containsFVar ·) || (← hasSorryDependency e) then
      throwError "Cannot use {s}: depends on sorry"
    return mkIdent s.toName
  let f ← check p.name false
  if p.action == "apply" then return (← `(tactic| apply $f:ident)).raw
  if p.action == "exact" then
    let xs ← p.args.mapM (check · true)
    if xs.isEmpty then return (← `(tactic| exact $f:ident)).raw
    return (← `(tactic| exact $f:ident $xs:ident*)).raw
  unless p.action == "rewrite" || p.action == "reverse" do throwError "Unknown action"
  if p.target.isEmpty then
    if p.action == "reverse" then return (← `(tactic| rw [← $f:ident])).raw
    return (← `(tactic| rw [$f:ident])).raw
  let dst ← check p.target true
  if p.action == "reverse" then return (← `(tactic| rw [← $f:ident] at $dst:ident)).raw
  return (← `(tactic| rw [$f:ident] at $dst:ident)).raw

@[server_rpc_method]
def tryReadingStep (p : ReadingTrialParams) : RequestM (RequestTask Json) :=
  withReadingTree p.pos fun _ _ tree pos _ => do
    let some (ci, ti) := tacticAt tree pos true | return Json.null
    runExperiment {pos := p.pos, code := p.name} {ci with mctx := ti.mctxBefore} ti do
      readingSyntax p (← admittedLocals tree pos)

end LeanCoach

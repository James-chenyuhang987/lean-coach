export interface Position { line: number; character: number }
export interface Range { start: Position; end: Position }
export interface Diagnostic { range: Range; message: string; severity?: number; fullRange?: Range }
export type ErrorFamily = 'rw_failure' | 'apply_exact_type_mismatch' | 'simp_unsolved_goals' | 'induction_weak_hypothesis' | 'algebra_failure';
export interface Hypothesis { name: string; type: string; value?: string; form?: string }
export interface Goal { id: string; type: string; hypotheses: Hypothesis[] }
export type ProofTerm =
  | {status:'matched'; expected:string; actual:string; term?:string; references?:string[]}
  | {status:'error'|'admitted'|'unavailable'};
export interface Binder { name: string; kind: 'explicit' | 'implicit' | 'instance'; type: string }
export interface LemmaInfo { name: string; type: string; binders: Binder[]; conclusion: string; lhs?: string; rhs?: string; local: boolean; hasSorry?: boolean }
export interface LeanSnapshot {
  goals: Goal[];
  goalsAfter?: Goal[];
  tactic: string;
  tacticRange?: Range;
  declarationRange?: Range;
  declarationName?: string;
  inductionRange?: Range;
  inductionText?: string;
  lemmas: LemmaInfo[];
  facts: Record<string, string | boolean | string[]>;
}
export interface AnalysisSnapshot extends LeanSnapshot {
  uri: string; projectRoot: string; documentVersion: number; source: string;
  position: Position; diagnostic: Diagnostic; environmentFingerprint: string;
  relatedDiagnostic?: Diagnostic;
}
export interface ErrorSignature {
  id: string; family: ErrorFamily; error_kind: string; tactic: string;
  coarse_id?: string;
  goal_head: string; lemma_pattern_head: string;
  flags: { implicit: boolean; instance: boolean; coercion: boolean };
}
export interface Candidate {
  id: string; code: string;
  replacement?: { range: Range; text: string };
}
export interface ExperimentResult {
  candidate: string;
  status: 'accepted' | 'rejected' | 'timeout' | 'error';
  changed: boolean;
  closed: boolean;
  remainingGoals: Goal[];
  message?: string;
  durationMs: number;
  declarationPassed?: boolean;
}
export interface Rule {
  id: string; family: ErrorFamily; diagnosis: string;
  trigger: Record<string, string | boolean>;
  evidence_required: Array<{ candidate: string; status?: ExperimentResult['status']; changed?: boolean; closed?: boolean; declarationPassed?: boolean }>;
  hints: { L1: string; L2: string; L3: string };
  next_steps?: { L1: string; L2: string; L3: string };
  tests: { positive: string; negative: string };
}
export type VerifiedRepair = 'rw_swap_arguments' | 'rw_replace_argument' | 'rw_reverse_rhs';
export interface Diagnosis { signature: ErrorSignature; rule?: Rule; evidence: ExperimentResult[]; facts: Record<string, string | boolean | string[]>; reason?: string; inputIssue?: 'rewrite_non_equality' | 'implication_converse'; verifiedRepair?: VerifiedRepair }
export interface BoxSpec {
  usage: 'rw' | 'apply' | 'exact' | 'goal'; name?: string; realSignature?: string;
  inputs: Binder[]; pattern?: string; output: string; target: string;
  targetLabel?: string;
  highlight?: { target?: string; pattern?: string };
  focus?: string;
  comparison?: string; assigned: Record<string, string>; modelLimitNote?: string;
  occurrenceNote?: string;
  courseSections?: string[];
}
export interface GoalComparison {
  before: Goal[];
  after: Goal[];
}
export interface CompletedTrial {
  id: string;
  code: string;
  status: 'done';
  message: string;
  nextStep: string;
  canCopy: boolean;
  diagnostic?: string;
  comparison?: GoalComparison;
}
export type StepTrial = { status: 'running'; code: string } | CompletedTrial;
export interface EverydayStory {
  setup: string;
  question: string;
  right: string;
  wrong: string;
  nudge: string;
  explanation: string;
  words: [string, string, string, string];
}
export interface EverydayExercise {
  version: number;
  scope: string;
  story: EverydayStory;
  opening?: Pick<EverydayStory, 'right' | 'wrong' | 'nudge' | 'explanation'>;
  allowSwap?: boolean;
  // The transfer question and its answer always come from the local lesson.
  transfer: Omit<EverydayStory, 'words'>;
  implication?: { premise: string; conclusion: string };
}
export interface ReasoningBoard {
  title: string;
  left: { label: string; value: string };
  right: { label: string; value: string };
  relation: string;
  pattern?: string;
  check: Omit<EverydayStory, 'words' | 'setup'>;
}
export type StoryRequest =
  | { status: 'loading' }
  | { status: 'error'; text: string }
  | { status: 'ready'; story: EverydayStory; id: string };
export interface HintContent {
  title: string;
  question: string;
  nextStep: string;
  text: string;
  why: string;
  verification: string;
}
export type CoachMode = 'beginner' | 'debug' | 'engineer';
export interface HintViewModel {
  leanVersion?: string;
  mode?: CoachMode;
  debug?: import("./debug").DebugInfo;
  canApply?: boolean;
  checks?: Array<ExperimentResult & {code: string; block: boolean}>;
  beforeGoals?: Goal[];
  currentTactic?: string;
  lesson?: import('./lesson').Lesson;
  sessionId: string; status: 'idle' | 'analyzing' | 'hint' | 'unknown' | 'resolved' | 'cancelled' | 'error';
  layer: number; title: string; text: string; question?: string; nextStep?: string; why?: string; verification?: string; box?: BoxSpec;
  evidence?: Array<{ label: string; result: string }>;
  originalDiagnostic?: string; canAdvance: boolean; proofCompleted?: boolean;
  guidanceSource?: 'model' | 'lean-diagnostic' | 'lean-experiment';
  leanObservation?: string;
  /** Stable across edits only if the current teaching context was revalidated. */
  lessonVersion?: number;
  guidanceRequest?: { status: 'loading' } | { status: 'error'; text: string };
  canRequestGuidance?: boolean;
  history?: Array<{ layer: number; title: string; text: string; question?: string; nextStep?: string; why?: string; verification?: string; guidanceSource?: HintViewModel['guidanceSource'] }>;
  source?: { label: string; line: number };
  canRetry?: boolean; canRevealSource?: boolean; notice?: string;
  canAskModel?: boolean;
  comparison?: GoalComparison;
  trialVersion?: number;
  trialAfter?: number;
  trial?: StepTrial;
  previousTrial?: CompletedTrial;
  modelSuggestion?: { status: 'loading' | 'ready' | 'error'; text?: string };
  everyday?: EverydayExercise;
  board?: ReasoningBoard;
  storyRequest?: StoryRequest;
}
export interface SessionOutcome {
  timestamp: string; family?: ErrorFamily; signature_id?: string; rule_id?: string;
  signature_coarse_id?: string;
  max_layer: number; stuck_point_resolved: boolean; proof_completed: boolean;
  duration_ms: number; diagram_viewed: boolean;
  experiments?: number; experiment_timeouts?: number; experiment_errors?: number; experiment_rejections?: number;
  hint_redactions?: number;
  end_reason: 'resolved' | 'cancelled' | 'unknown' | 'closed' | 'replaced' | 'error';
}
export interface CoachSettings { maxCandidates: number; candidateTimeoutMs: number; initializationTimeoutMs: number; editDebounceMs: number; loggingEnabled: boolean }
export interface ExperimentPort {
  experiment(snapshot: AnalysisSnapshot, candidate: Candidate, signal?: AbortSignal): Promise<ExperimentResult>;
  inspectName(snapshot: AnalysisSnapshot, name: string, signal?: AbortSignal): Promise<LemmaInfo | undefined>;
  recordHintRedaction?(reason: string): void;
}

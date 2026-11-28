import type { LegalDocumentCategoryValue } from './legalDocumentTypes.ts';

export type UserRole = 'ADMIN' | 'LEGAL_REVIEWER' | 'USER';

export type ProviderId = 'gemini' | 'groq' | 'openrouter' | 'ollama';

export type RoutingPolicy =
  | 'balanced'
  | 'accuracy_optimized'
  | 'cost_optimized'
  | 'privacy_optimized';

export type SelectionMode = 'auto' | 'manual';

export type RiskCategory =
  | 'Legal Risk'
  | 'Financial Risk'
  | 'Operational Risk'
  | 'Compliance Risk'
  | 'Privacy Risk'
  | 'Contractual Risk';

export type RiskSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFORMATIONAL';

export type VerificationStatus =
  | 'FULL_AGREEMENT'
  | 'PARTIAL_AGREEMENT'
  | 'DISAGREEMENT'
  | 'EVIDENCE_MISMATCH'
  | 'UNVERIFIABLE'
  | 'UNVERIFIED_UNIQUE'
  | 'UNSUPPORTED'
  | 'PRIMARY_ONLY';

export type ExecutionType = 'sequential' | 'parallel' | 'conditional' | 'combined';

export type OrchestrationStageType =
  | 'INTAKE'
  | 'COMPLETENESS_SCREENING'
  | 'CLARIFICATION_GATE'
  | 'CONTRACT_CLASSIFICATION'
  | 'CLAUSE_EXTRACTION'
  | 'OBLIGATION_EXTRACTION'
  | 'MISSING_CLAUSE_DETECTION'
  | 'RISK_ANALYSIS'
  | 'DEEP_CLAUSE_REVIEW'
  | 'MULTI_MODEL_VERIFICATION'
  | 'THIRD_MODEL_ADJUDICATION'
  | 'DETERMINISTIC_SCORING'
  | 'HUMAN_REVIEW_GATE'
  | 'PERSISTENCE_AUDIT';

export type WorkflowStageName =
  | 'USER_INPUT'
  | 'PREPROCESSING'
  | 'MODEL_SELECTION'
  | 'PROMPT_ENGINEERING'
  | 'LLM_PROCESSING'
  | 'STRUCTURED_OUTPUT'
  | 'SCHEMA_VALIDATION'
  | 'MULTI_MODEL_VERIFICATION'
  | 'BUSINESS_RULES'
  | 'AUTHORIZATION'
  | 'DATABASE_ACTION'
  | 'AUDIT_LOG'
  | 'FRONTEND_CONFIRMATION';

export type StageStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'SKIPPED'
  | 'AWAITING_AUTH'
  | 'AWAITING_CLARIFICATION';

export type ContractCategory = LegalDocumentCategoryValue;

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  themePreference: 'light' | 'dark' | 'system';
  notificationsEnabled: boolean;
  defaultRoutingPolicy: RoutingPolicy;
  defaultAiMode: SelectionMode;
  monthlyBudgetUsd: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPage {
  pageNumber: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface DocumentChunk {
  chunkIndex: number;
  heading: string;
  pageStart: number;
  pageEnd: number;
  startOffset: number;
  endOffset: number;
  text: string;
  tokenEstimate: number;
}

export interface DocumentRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  extension: 'pdf' | 'docx' | 'txt';
  sizeBytes: number;
  sha256: string;
  category: ContractCategory;
  extractedText: string;
  pageCount: number;
  pages: DocumentPage[];
  chunks: DocumentChunk[];
  wordCount: number;
  status: 'UPLOADED' | 'PROCESSING' | 'ANALYZED' | 'FAILED';
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedClause {
  clauseId: string;
  title: string;
  clauseType: string;
  sectionRef: string;
  pageNumber: number | null;
  summary: string;
  sourceQuote: string;
  evidenceVerified: boolean;
}

export interface FieldDifference {
  field:
    | 'findingExists'
    | 'category'
    | 'severity'
    | 'evidenceVerified'
    | 'explanation'
    | 'recommendation'
    | 'missingInformation';
  primaryValue: string;
  secondaryValue: string;
  matches: boolean;
  significance: 'HIGH' | 'MEDIUM' | 'LOW';
  note: string;
}

export interface RiskFinding {
  findingId: string;
  category: RiskCategory;
  severity: RiskSeverity;
  title: string;
  explanation: string;
  sourceQuote: string;
  pageNumber: number | null;
  clauseReference: string;
  confidence: number;
  recommendation: string;
  primaryModel: string;
  primaryProvider: ProviderId;
  verifierModel?: string | null;
  verifierProvider?: ProviderId | null;
  verifierSeverity?: RiskSeverity | null;
  verifierCategory?: RiskCategory | null;
  verifierExplanation?: string | null;
  verifierRecommendation?: string | null;
  verifierMissingInformation?: string | null;
  adjudicatorModel?: string | null;
  adjudicatorProvider?: ProviderId | null;
  adjudicatorDecision?: string | null;
  fieldDifferences?: FieldDifference[];
  evidenceVerified: boolean;
  verificationStatus: VerificationStatus;
  reviewStatus: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'SEVERITY_MODIFIED' | 'OVERRIDDEN' | 'NONE';
  reviewPriority?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  assignedReviewer?: string | null;
  reviewedBy?: string | null;
  reviewNotes?: string | null;
  includedInVerifiedScore: boolean;
}

export interface ContractObligation {
  obligationId: string;
  party: string;
  description: string;
  dueDateOrCadence: string;
  clauseReference: string;
  sourceQuote: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  evidenceVerified: boolean;
}

export interface MissingClauseItem {
  clauseName: string;
  importance: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  rationale: string;
  suggestedLanguage: string;
}

export interface ExtractedContractMetadata {
  contractTitle: string;
  contractType: string;
  parties: string[];
  effectiveDate: string | null;
  expirationDate: string | null;
  financialTerms: string[];
  paymentTerms: string | null;
  jurisdiction: string | null;
  terminationConditions: string | null;
  confidentialitySummary: string | null;
  indemnificationSummary: string | null;
  limitationOfLiabilitySummary: string | null;
  intellectualPropertySummary: string | null;
  disputeResolutionSummary: string | null;
}

export interface RiskScoringSummary {
  verifiedRiskScore: number;
  unverifiedRiskScore: number;
  riskBand: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  formulaDescription: string;
  severityWeights: Record<RiskSeverity, number>;
  excludedFindingCount: number;
  categoryScores: Record<RiskCategory, number>;
}

export interface ChunkProgress {
  totalChunks: number;
  completedChunks: number;
  failedChunks: number;
  remainingChunks: number;
  partialStatus: 'COMPLETE' | 'PARTIAL' | 'FAILED' | 'NOT_STARTED';
}

export interface ClarificationQuestion {
  questionId: string;
  field: string;
  prompt: string;
  reason: string;
  required: boolean;
  answer?: string | null;
}

export interface ClarificationRequest {
  id: string;
  analysisId: string;
  workflowId: string;
  reason: string;
  detectedGaps: string[];
  questions: ClarificationQuestion[];
  status: 'PENDING' | 'ANSWERED' | 'BYPASSED';
  answeredAt?: string | null;
  createdAt: string;
}

export interface ContractAnalysisRecord {
  id: string;
  documentId: string;
  ownerId: string;
  workflowId: string;
  status:
    | 'PENDING'
    | 'RUNNING'
    | 'COMPLETED'
    | 'PARTIAL'
    | 'FAILED'
    | 'AWAITING_BUDGET_AUTHORIZATION'
    | 'AWAITING_CLARIFICATION';
  routingPolicy: RoutingPolicy;
  selectionMode: SelectionMode;
  primaryProvider: ProviderId | null;
  primaryModel: string | null;
  verifierProvider: ProviderId | null;
  verifierModel: string | null;
  adjudicatorProvider: ProviderId | null;
  adjudicatorModel: string | null;
  independentVerificationAvailable: boolean;
  verificationNotice: string;
  legalDisclaimer: string;
  extractedMetadata: ExtractedContractMetadata | null;
  clauses: ExtractedClause[];
  findings: RiskFinding[];
  obligations: ContractObligation[];
  missingClauses: MissingClauseItem[];
  riskScoring: RiskScoringSummary;
  chunkProgress: ChunkProgress;
  clarificationRequest?: ClarificationRequest | null;
  errorMessage?: string | null;
  budgetCheck?: {
    estimatedCostUsd: number;
    remainingMonthlyBudgetUsd: number;
    requiresAuthorization: boolean;
    authorizedBy?: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ConditionalRuleTrace {
  ruleCode: 'CONDITION_A' | 'CONDITION_B' | 'CONDITION_C' | 'CONDITION_D' | 'CONDITION_E' | 'CONDITION_F';
  ruleName: string;
  triggered: boolean;
  reason: string;
  actionTaken: string;
  evaluatedAt: string;
}

export interface OrchestrationNodeRecord {
  stageId: string;
  stageType: OrchestrationStageType;
  label: string;
  executionType: ExecutionType;
  parallelGroup?: string | null;
  dependencies: string[];
  conditionalRule?: string | null;
  status: StageStatus;
  selectedProvider?: ProviderId | null;
  selectedModel?: string | null;
  inputSummary?: string;
  outputSummary?: string;
  validationStatus: 'NOT_APPLICABLE' | 'PENDING' | 'VALID' | 'REPAIRED' | 'FAILED';
  retryCount: number;
  timeoutMs: number;
  startTime?: string | null;
  endTime?: string | null;
  durationMs?: number | null;
  tokensUsed?: number | null;
  estimatedCostUsd?: number | null;
  errorDetails?: string | null;
}

export interface WorkflowStageRecord {
  stepNumber: number;
  taskId: string;
  stage: WorkflowStageName;
  dependencies: WorkflowStageName[];
  executionType?: ExecutionType;
  status: StageStatus;
  provider?: ProviderId | null;
  model?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  durationMs?: number | null;
  retryCount: number;
  validationStatus: 'NOT_APPLICABLE' | 'PENDING' | 'VALID' | 'REPAIRED' | 'FAILED';
  details?: string;
  errorDetails?: string | null;
}

export interface AIWorkflowRecord {
  id: string;
  analysisId: string;
  documentId: string;
  ownerId: string;
  currentStage: WorkflowStageName;
  overallStatus:
    | 'RUNNING'
    | 'COMPLETED'
    | 'PARTIAL'
    | 'FAILED'
    | 'AWAITING_AUTHORIZATION'
    | 'AWAITING_CLARIFICATION';
  executionPattern?: ExecutionType;
  stages: WorkflowStageRecord[];
  orchestrationNodes?: OrchestrationNodeRecord[];
  conditionalTraces?: ConditionalRuleTrace[];
  clarificationRequest?: ClarificationRequest | null;
  metrics?: {
    totalDurationMs: number;
    totalTokens: number;
    estimatedCostUsd: number;
    completedNodes: number;
    totalNodes: number;
  };
  routingDecision?: {
    selectedProvider: ProviderId;
    selectedModel: string;
    selectionReason: string;
    rejectedAlternatives: Array<{ provider: ProviderId; model: string; reason: string }>;
    estimatedTokens: number;
    estimatedCostUsd: number | null;
    routingPolicyVersion: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface DisagreementRecord {
  id: string;
  analysisId: string;
  documentId: string;
  findingId: string;
  title: string;
  clauseReference: string;
  sourceQuote: string;
  verificationStatus: VerificationStatus;
  primaryOutput: {
    provider: ProviderId;
    model: string;
    category: RiskCategory;
    severity: RiskSeverity;
    explanation: string;
    recommendation: string;
    confidence: number;
    evidenceVerified: boolean;
  };
  secondaryOutput: {
    provider: ProviderId | null;
    model: string | null;
    agreesWithFinding: boolean | null;
    category: RiskCategory | null;
    severity: RiskSeverity | null;
    explanation: string | null;
    recommendation: string | null;
    missingInformation: string | null;
    evidenceQuoteValid: boolean | null;
  };
  thirdModelOutput?: {
    provider: ProviderId;
    model: string;
    assessedSeverity: RiskSeverity;
    assessedCategory?: RiskCategory;
    supportsPrimary: boolean;
    supportsSecondary: boolean;
    summary: string;
    requiresHumanReview: boolean;
    checkedAt: string;
  } | null;
  fieldDifferences: FieldDifference[];
  resolutionStatus:
    | 'OPEN'
    | 'RECHECKED'
    | 'APPROVED_PRIMARY'
    | 'APPROVED_SECONDARY'
    | 'MODIFIED'
    | 'UNRESOLVED'
    | 'ESCALATED_HUMAN';
  resolvedBy?: string | null;
  resolutionNotes?: string | null;
  finalSeverity?: RiskSeverity | null;
  finalExplanation?: string | null;
  finalRecommendation?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationResultRecord {
  id: string;
  analysisId: string;
  documentId: string;
  primaryProvider: ProviderId | null;
  primaryModel: string | null;
  verifierProvider: ProviderId | null;
  verifierModel: string | null;
  adjudicatorProvider: ProviderId | null;
  adjudicatorModel: string | null;
  independentVerificationAvailable: boolean;
  notice: string;
  legalWarning: string;
  agreementPercentage: number | null;
  counts: {
    fullAgreement: number;
    partialAgreement: number;
    disagreement: number;
    evidenceMismatch: number;
    unverifiable: number;
    unverifiedUnique: number;
    unsupported: number;
  };
  disputes: Array<{
    findingId: string;
    title: string;
    primarySeverity: RiskSeverity;
    verifierSeverity: RiskSeverity | null;
    status: VerificationStatus;
    reason: string;
    fieldDifferences?: FieldDifference[];
    adjudicatorResolution?: string | null;
    requiresHumanReview: boolean;
  }>;
  createdAt: string;
}

export interface ReviewRecord {
  id: string;
  analysisId: string;
  findingId: string;
  documentId: string;
  documentOwnerId: string;
  reviewerId: string;
  reviewerName: string;
  decision: 'APPROVED' | 'REJECTED' | 'SEVERITY_MODIFIED' | 'OVERRIDDEN' | 'REQUEST_MORE_ANALYSIS';
  previousSeverity: RiskSeverity;
  newSeverity: RiskSeverity;
  comment: string;
  justification: string;
  humanConfirmed: boolean;
  createdAt: string;
}

export interface ModelMetadata {
  provider: ProviderId;
  modelId: string;
  displayName: string;
  family: string;
  contextWindow: number;
  maxOutputTokens: number;
  capabilities: string[];
  roleSuitability: Array<'PRIMARY' | 'VERIFIER' | 'ADJUDICATOR'>;
  privacyClassification: 'CLOUD_API' | 'SELF_HOSTED_LOCAL';
  pricingKnown: boolean;
  inputCostPer1MTokensUsd: number | null;
  outputCostPer1MTokensUsd: number | null;
  configured: boolean;
  availability: 'READY' | 'NOT_CONFIGURED' | 'UNREACHABLE' | 'ERROR';
  avgLatencyMs: number | null;
}

export interface UsageRecord {
  id: string;
  userId: string;
  analysisId?: string | null;
  provider: ProviderId;
  model: string;
  operation: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedTokens: number;
  tokenSource: 'REPORTED' | 'UNKNOWN';
  estimatedCostUsd: number | null;
  reportedCostUsd: number | null;
  pricingVersion: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: 'SUCCESS' | 'DENIED' | 'FAILED';
  details: string;
  ipAddress?: string;
  createdAt: string;
}

export interface EvaluationScenarioResult {
  scenarioNumber: number;
  scenarioKey: string;
  title: string;
  description: string;
  exactInput: string;
  expectedBehavior: string;
  actualOutput: string;
  status: 'PASS' | 'FAIL' | 'NOT RUN';
  explanation: string;
  provider: ProviderId | 'DETERMINISTIC_ENGINE' | null;
  model: string | null;
  executionId: string;
  databaseEvidence: string;
  timestamp: string;
}

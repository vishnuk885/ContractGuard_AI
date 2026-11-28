import mongoose, { Schema } from 'mongoose';

// 1. User
const UserSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['ADMIN', 'LEGAL_REVIEWER', 'USER'], default: 'USER', index: true },
    themePreference: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
    notificationsEnabled: { type: Boolean, default: true },
    defaultRoutingPolicy: {
      type: String,
      enum: ['balanced', 'accuracy_optimized', 'cost_optimized', 'privacy_optimized'],
      default: 'balanced',
    },
    defaultAiMode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
    monthlyBudgetUsd: { type: Number, default: 50, min: 0 },
  },
  { timestamps: true }
);

// 2. Document
const DocumentSchema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    ownerName: { type: String, required: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true },
    mimeType: { type: String, required: true },
    extension: { type: String, enum: ['pdf', 'docx', 'txt'], required: true },
    sizeBytes: { type: Number, required: true },
    sha256: { type: String, required: true, index: true },
    category: { type: String, required: true },
    extractedText: { type: String, required: true },
    pageCount: { type: Number, required: true },
    pages: { type: Schema.Types.Mixed, default: [] },
    chunks: { type: Schema.Types.Mixed, default: [] },
    wordCount: { type: Number, required: true },
    status: { type: String, enum: ['UPLOADED', 'PROCESSING', 'ANALYZED', 'FAILED'], default: 'UPLOADED' },
  },
  { timestamps: true }
);

// 3. ContractAnalysis
const ContractAnalysisSchema = new Schema(
  {
    _id: { type: String, required: true },
    documentId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    workflowId: { type: String, required: true },
    status: {
      type: String,
      enum: [
        'PENDING',
        'RUNNING',
        'COMPLETED',
        'PARTIAL',
        'FAILED',
        'AWAITING_BUDGET_AUTHORIZATION',
        'AWAITING_CLARIFICATION',
      ],
      required: true,
      index: true,
    },
    routingPolicy: { type: String, required: true },
    selectionMode: { type: String, required: true },
    primaryProvider: { type: String, default: null },
    primaryModel: { type: String, default: null },
    verifierProvider: { type: String, default: null },
    verifierModel: { type: String, default: null },
    adjudicatorProvider: { type: String, default: null },
    adjudicatorModel: { type: String, default: null },
    independentVerificationAvailable: { type: Boolean, default: false },
    verificationNotice: { type: String, required: true },
    legalDisclaimer: { type: String, required: true },
    extractedMetadata: { type: Schema.Types.Mixed, default: null },
    clauses: { type: Schema.Types.Mixed, default: [] },
    findings: { type: Schema.Types.Mixed, default: [] },
    obligations: { type: Schema.Types.Mixed, default: [] },
    missingClauses: { type: Schema.Types.Mixed, default: [] },
    riskScoring: { type: Schema.Types.Mixed, required: true },
    chunkProgress: { type: Schema.Types.Mixed, required: true },
    clarificationRequest: { type: Schema.Types.Mixed, default: null },
    errorMessage: { type: String, default: null },
    budgetCheck: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

// 4. AIWorkflow
const AIWorkflowSchema = new Schema(
  {
    _id: { type: String, required: true },
    analysisId: { type: String, required: true, index: true },
    documentId: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    currentStage: { type: String, required: true },
    overallStatus: { type: String, required: true },
    executionPattern: { type: String, default: 'combined' },
    stages: { type: Schema.Types.Mixed, default: [] },
    orchestrationNodes: { type: Schema.Types.Mixed, default: [] },
    conditionalTraces: { type: Schema.Types.Mixed, default: [] },
    clarificationRequest: { type: Schema.Types.Mixed, default: null },
    metrics: { type: Schema.Types.Mixed, default: null },
    routingDecision: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

// 5. AIExecution
const AIExecutionSchema = new Schema(
  {
    _id: { type: String, required: true },
    workflowId: { type: String, index: true },
    analysisId: { type: String, index: true },
    provider: { type: String, required: true, index: true },
    model: { type: String, required: true },
    operation: { type: String, required: true },
    role: { type: String, enum: ['PRIMARY', 'VERIFIER', 'ADJUDICATOR', 'COMPARE', 'EVAL'], required: true },
    status: { type: String, enum: ['SUCCESS', 'FAILED', 'TIMEOUT', 'VALIDATION_FAILED'], required: true },
    latencyMs: { type: Number, required: true },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
    totalTokens: { type: Number, default: null },
    estimatedCostUsd: { type: Number, default: null },
    retryCount: { type: Number, default: 0 },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    isEvaluation: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// 6. VerificationResult
const VerificationResultSchema = new Schema(
  {
    _id: { type: String, required: true },
    analysisId: { type: String, required: true, unique: true, index: true },
    documentId: { type: String, required: true },
    primaryProvider: { type: String, default: null },
    primaryModel: { type: String, default: null },
    verifierProvider: { type: String, default: null },
    verifierModel: { type: String, default: null },
    adjudicatorProvider: { type: String, default: null },
    adjudicatorModel: { type: String, default: null },
    independentVerificationAvailable: { type: Boolean, required: true },
    notice: { type: String, required: true },
    legalWarning: { type: String, required: true },
    agreementPercentage: { type: Number, default: null },
    counts: { type: Schema.Types.Mixed, required: true },
    disputes: { type: Schema.Types.Mixed, default: [] },
  },
  { timestamps: true }
);

// 7. Review
const ReviewSchema = new Schema(
  {
    _id: { type: String, required: true },
    analysisId: { type: String, required: true, index: true },
    findingId: { type: String, required: true, index: true },
    documentId: { type: String, required: true },
    documentOwnerId: { type: String, required: true },
    reviewerId: { type: String, required: true, index: true },
    reviewerName: { type: String, required: true },
    decision: { type: String, required: true },
    previousSeverity: { type: String, required: true },
    newSeverity: { type: String, required: true },
    comment: { type: String, required: true },
    justification: { type: String, required: true },
    humanConfirmed: { type: Boolean, required: true },
  },
  { timestamps: true }
);

// 8. Report
const ReportSchema = new Schema(
  {
    _id: { type: String, required: true },
    analysisId: { type: String, required: true, index: true },
    documentId: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    reportType: { type: String, required: true },
    title: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

// 9. Usage
const UsageSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    analysisId: { type: String, default: null, index: true },
    provider: { type: String, required: true, index: true },
    model: { type: String, required: true },
    operation: { type: String, required: true },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
    totalTokens: { type: Number, default: null },
    estimatedTokens: { type: Number, required: true },
    tokenSource: { type: String, enum: ['REPORTED', 'UNKNOWN'], required: true },
    estimatedCostUsd: { type: Number, default: null },
    reportedCostUsd: { type: Number, default: null },
    pricingVersion: { type: String, required: true },
  },
  { timestamps: true }
);

// 10. AuditLog
const AuditLogSchema = new Schema(
  {
    _id: { type: String, required: true },
    actorId: { type: String, default: null, index: true },
    actorEmail: { type: String, default: null },
    actorRole: { type: String, required: true },
    action: { type: String, required: true, index: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: null },
    status: { type: String, enum: ['SUCCESS', 'DENIED', 'FAILED'], required: true },
    details: { type: String, required: true },
    ipAddress: { type: String, default: '' },
  },
  { timestamps: true }
);

// 11. EvaluationRun
const EvaluationRunSchema = new Schema(
  {
    _id: { type: String, required: true },
    runByUserId: { type: String, required: true },
    scenarios: { type: Schema.Types.Mixed, default: [] },
    summary: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

// 12. ModelComparison
const ModelComparisonSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    promptExcerpt: { type: String, required: true },
    results: { type: Schema.Types.Mixed, default: [] },
  },
  { timestamps: true }
);

// 13. PromptVersion
const PromptVersionSchema = new Schema(
  {
    _id: { type: String, required: true },
    promptKey: { type: String, required: true, index: true },
    version: { type: String, required: true },
    sha256: { type: String, required: true },
    systemTemplate: { type: String, required: true },
  },
  { timestamps: true }
);

// 14. CacheEntry
const CacheEntrySchema = new Schema(
  {
    _id: { type: String, required: true },
    cacheKey: { type: String, required: true, unique: true, index: true },
    value: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true }
);

// 15. DisagreementRecord
const DisagreementSchema = new Schema(
  {
    _id: { type: String, required: true },
    analysisId: { type: String, required: true, index: true },
    documentId: { type: String, required: true, index: true },
    findingId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    clauseReference: { type: String, required: true },
    sourceQuote: { type: String, required: true },
    verificationStatus: { type: String, required: true },
    primaryOutput: { type: Schema.Types.Mixed, required: true },
    secondaryOutput: { type: Schema.Types.Mixed, required: true },
    thirdModelOutput: { type: Schema.Types.Mixed, default: null },
    fieldDifferences: { type: Schema.Types.Mixed, default: [] },
    resolutionStatus: { type: String, default: 'OPEN', index: true },
    resolvedBy: { type: String, default: null },
    resolutionNotes: { type: String, default: null },
    finalSeverity: { type: String, default: null },
    finalExplanation: { type: String, default: null },
    finalRecommendation: { type: String, default: null },
    resolvedAt: { type: String, default: null },
  },
  { timestamps: true }
);

export const MongooseModels = {
  User: mongoose.models.User || mongoose.model('User', UserSchema),
  Document: mongoose.models.Document || mongoose.model('Document', DocumentSchema),
  ContractAnalysis:
    mongoose.models.ContractAnalysis || mongoose.model('ContractAnalysis', ContractAnalysisSchema),
  AIWorkflow: mongoose.models.AIWorkflow || mongoose.model('AIWorkflow', AIWorkflowSchema),
  AIExecution: mongoose.models.AIExecution || mongoose.model('AIExecution', AIExecutionSchema),
  VerificationResult:
    mongoose.models.VerificationResult || mongoose.model('VerificationResult', VerificationResultSchema),
  Disagreement: mongoose.models.Disagreement || mongoose.model('Disagreement', DisagreementSchema),
  Review: mongoose.models.Review || mongoose.model('Review', ReviewSchema),
  Report: mongoose.models.Report || mongoose.model('Report', ReportSchema),
  Usage: mongoose.models.Usage || mongoose.model('Usage', UsageSchema),
  AuditLog: mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema),
  EvaluationRun: mongoose.models.EvaluationRun || mongoose.model('EvaluationRun', EvaluationRunSchema),
  ModelComparison:
    mongoose.models.ModelComparison || mongoose.model('ModelComparison', ModelComparisonSchema),
  PromptVersion: mongoose.models.PromptVersion || mongoose.model('PromptVersion', PromptVersionSchema),
  CacheEntry: mongoose.models.CacheEntry || mongoose.model('CacheEntry', CacheEntrySchema),
};

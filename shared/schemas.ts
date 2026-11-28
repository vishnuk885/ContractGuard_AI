import { z } from 'zod';
import { LEGAL_DOCUMENT_TYPE_VALUES } from './legalDocumentTypes.ts';

export const RiskCategoryEnum = z.enum([
  'Legal Risk',
  'Financial Risk',
  'Operational Risk',
  'Compliance Risk',
  'Privacy Risk',
  'Contractual Risk',
]);

export const RiskSeverityEnum = z.enum([
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'LOW',
  'INFORMATIONAL',
]);

export const ContractCategoryEnum = z.enum(LEGAL_DOCUMENT_TYPE_VALUES);

export const RoutingPolicyEnum = z.enum([
  'balanced',
  'accuracy_optimized',
  'cost_optimized',
  'privacy_optimized',
]);

const CoercedNullablePageNumber = z.preprocess((val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'string' ? Number(val) : val;
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) return null;
  return Math.trunc(num);
}, z.number().int().positive().nullable().default(null));

const OptionalNullableString = z.string().nullable().optional().default(null);

export const ExtractedMetadataSchema = z.object({
  contractTitle: z.string().min(1).default('Untitled Legal Document'),
  contractType: z.string().min(1).default('Legal Agreement'),
  parties: z.array(z.string()).optional().default([]),
  effectiveDate: OptionalNullableString,
  expirationDate: OptionalNullableString,
  financialTerms: z.array(z.string()).optional().default([]),
  paymentTerms: OptionalNullableString,
  jurisdiction: OptionalNullableString,
  terminationConditions: OptionalNullableString,
  confidentialitySummary: OptionalNullableString,
  indemnificationSummary: OptionalNullableString,
  limitationOfLiabilitySummary: OptionalNullableString,
  intellectualPropertySummary: OptionalNullableString,
  disputeResolutionSummary: OptionalNullableString,
});

export const ExtractedClauseSchema = z.object({
  clauseId: z.string().min(1),
  title: z.string().min(1),
  clauseType: z.string().min(1),
  sectionRef: z.string().min(1).default('General'),
  pageNumber: CoercedNullablePageNumber,
  summary: z.string().min(1),
  sourceQuote: z.string().min(1),
});

export const RawFindingSchema = z.object({
  findingId: z.string().min(1),
  category: RiskCategoryEnum,
  severity: RiskSeverityEnum,
  title: z.string().min(1),
  explanation: z.string().min(1),
  sourceQuote: z.string().min(1),
  pageNumber: CoercedNullablePageNumber,
  clauseReference: z.string().min(1).default('General'),
  confidence: z.number().min(0).max(1),
  recommendation: z.string().min(1),
});

export const ObligationSchema = z.object({
  obligationId: z.string().min(1),
  party: z.string().min(1),
  description: z.string().min(1),
  dueDateOrCadence: z.string().min(1).default('As specified'),
  clauseReference: z.string().min(1).default('General'),
  sourceQuote: z.string().min(1),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
});

export const MissingClauseSchema = z.object({
  clauseName: z.string().min(1),
  importance: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
  rationale: z.string().min(1),
  suggestedLanguage: z.string().min(1),
});

export const ChunkAnalysisOutputSchema = z.object({
  metadata: ExtractedMetadataSchema.optional(),
  clauses: z.array(ExtractedClauseSchema),
  findings: z.array(RawFindingSchema),
  obligations: z.array(ObligationSchema).optional().default([]),
  missingClauses: z.array(MissingClauseSchema).optional().default([]),
});

export const ClassificationStageOutputSchema = z.object({
  metadata: ExtractedMetadataSchema,
  documentCompleteness: z
    .enum(['COMPLETE', 'PARTIAL_DRAFT', 'AMBIGUOUS'])
    .optional()
    .default('COMPLETE'),
  missingEssentialTerms: z.array(z.string()).optional().default([]),
});

export const ClauseExtractionStageOutputSchema = z.object({
  clauses: z.array(ExtractedClauseSchema),
});

export const ObligationExtractionStageOutputSchema = z.object({
  obligations: z.array(ObligationSchema),
});

export const MissingClauseStageOutputSchema = z.object({
  missingClauses: z.array(MissingClauseSchema),
});

export const VerifierOutputSchema = z.object({
  assessments: z.array(
    z.object({
      findingId: z.string().min(1),
      agreesWithFinding: z.boolean(),
      assessedSeverity: RiskSeverityEnum,
      assessedCategory: RiskCategoryEnum.optional(),
      evidenceQuoteValid: z.boolean(),
      rationale: z.string().min(1),
      assessedRecommendation: z.string().optional(),
      missingInformation: z.string().nullable().optional(),
      severityDeltaReason: z.string().nullable().optional(),
    })
  ),
  additionalFindings: z.array(RawFindingSchema).default([]),
});

export const AdjudicatorOutputSchema = z.object({
  resolutions: z.array(
    z.object({
      findingId: z.string().min(1),
      recommendedSeverity: RiskSeverityEnum,
      assessedCategory: RiskCategoryEnum.optional(),
      supportsPrimary: z.boolean().optional().default(false),
      supportsSecondary: z.boolean().optional().default(false),
      resolutionSummary: z.string().min(1),
      requiresHumanEscalation: z.boolean(),
    })
  ),
});

export const RegisterInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

export const LoginInputSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

export const ReviewDecisionInputSchema = z.object({
  analysisId: z.string().min(1),
  decision: z.enum([
    'APPROVED',
    'REJECTED',
    'SEVERITY_MODIFIED',
    'OVERRIDDEN',
    'REQUEST_MORE_ANALYSIS',
  ]),
  newSeverity: RiskSeverityEnum,
  comment: z.string().trim().min(3).max(2000),
  justification: z.string().trim().min(5).max(2000),
  humanConfirmed: z.boolean(),
});

export const DisagreementResolutionInputSchema = z.object({
  analysisId: z.string().min(1),
  action: z.enum([
    'APPROVE_PRIMARY',
    'APPROVE_SECONDARY',
    'MODIFY_FINAL',
    'MARK_UNRESOLVED',
    'SEND_HUMAN_REVIEW',
  ]),
  finalSeverity: RiskSeverityEnum.optional(),
  finalExplanation: z.string().trim().max(4000).optional(),
  finalRecommendation: z.string().trim().max(2000).optional(),
  notes: z.string().trim().min(3).max(2000),
  humanConfirmed: z.boolean().optional().default(false),
});

export const ClarificationAnswerInputSchema = z.object({
  answers: z.record(z.string(), z.string().trim().max(2000)).default({}),
  proceedAnyway: z.boolean().optional().default(false),
});

export const RoutingConfigInputSchema = z.object({
  routingPolicy: RoutingPolicyEnum.default('balanced'),
  selectionMode: z.enum(['auto', 'manual']).default('auto'),
  primaryProvider: z.string().nullable().optional(),
  primaryModel: z.string().nullable().optional(),
  verifierProvider: z.string().nullable().optional(),
  verifierModel: z.string().nullable().optional(),
});


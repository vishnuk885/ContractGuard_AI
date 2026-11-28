import crypto from 'crypto';
import {
  ChunkAnalysisOutputSchema,
  ClassificationStageOutputSchema,
  MissingClauseStageOutputSchema,
  ObligationExtractionStageOutputSchema,
} from '../../../../shared/schemas.ts';
import {
  AIWorkflowRecord,
  ContractAnalysisRecord,
  DocumentRecord,
  ExecutionType,
  ModelMetadata,
  OrchestrationNodeRecord,
  ProviderId,
  RoutingPolicy,
  SelectionMode,
  UserDTO,
  WorkflowStageRecord,
} from '../../../../shared/types.ts';
import { verifyQuoteAgainstDocument } from '../../analysis/EvidenceVerifier.ts';
import { computeDeterministicRiskScore } from '../../analysis/RiskScorer.ts';
import { BusinessRuleEngine } from '../../business-rules/BusinessRuleEngine.ts';
import { db } from '../../db/store.ts';
import { recordAuditLog } from '../../services/auditService.ts';
import { aiGateway } from '../gateway/AIGateway.ts';
import { PromptRegistry } from '../prompts/PromptRegistry.ts';
import { ModelRegistry } from '../registry/ModelRegistry.ts';
import { ModelRouter, RoutingSelection } from '../routing/ModelRouter.ts';
import {
  LEGAL_WARNING,
  SINGLE_MODEL_NOTICE,
  VerificationEngine,
  parseJsonSafe,
  runWithSchemaRepair,
} from '../verification/VerificationEngine.ts';
import { ClarificationManager } from './ClarificationManager.ts';
import { CombinedExecutor } from './CombinedExecutor.ts';
import { ConditionalExecutor } from './ConditionalExecutor.ts';
import { ContextManager } from './ContextManager.ts';
import { HumanReviewManager } from './HumanReviewManager.ts';
import { WorkflowManager, createInitialStages } from './WorkflowManager.ts';
import {
  DecomposedTask,
  OrchestrationContext,
  OrchestrationRunResult,
  StageExecutionOutput,
  StageRunnerFn,
} from './WorkflowTypes.ts';
import { WorkflowPlanner } from './WorkflowPlanner.ts';
import { IntermediateResultManager, WorkflowValidator } from './WorkflowValidator.ts';
import { z } from 'zod';

const DeepClauseReviewSchema = z.object({
  notes: z.array(z.string()).default([]),
  adjustedSeverities: z
    .array(
      z.object({
        findingId: z.string(),
        confidenceAdjustment: z.number().min(-0.3).max(0.3).optional(),
        rationale: z.string(),
      })
    )
    .default([]),
});

export interface StartAnalysisParams {
  user: UserDTO;
  document: DocumentRecord;
  routingPolicy: RoutingPolicy;
  selectionMode: SelectionMode;
  executionPattern?: ExecutionType;
  manualPrimary?: { provider: ProviderId; model: string };
  manualVerifier?: { provider: ProviderId; model: string };
  budgetAuthorized?: boolean;
  skipClarification?: boolean;
  async?: boolean;
  idempotencyKey?: string;
  ipAddress?: string;
}

export class OrchestrationEngine {
  static async startAnalysis(params: StartAnalysisParams): Promise<OrchestrationRunResult> {
    const {
      user,
      document,
      routingPolicy,
      selectionMode,
      executionPattern = 'combined',
      manualPrimary,
      manualVerifier,
      budgetAuthorized,
      skipClarification,
      async: runAsync = false,
      idempotencyKey,
      ipAddress,
    } = params;

    const analysisId = db.newId();
    const workflowId = db.newId();
    const stages = createInitialStages();
    const { plan, initialNodes } = WorkflowPlanner.createPlan({
      workflowId,
      analysisId,
      document,
      routingPolicy,
      executionPattern,
    });

    const initialScore = computeDeterministicRiskScore([]);
    const analysis = await db.insert('analyses', {
      id: analysisId,
      documentId: document.id,
      ownerId: user.id,
      workflowId,
      status: 'RUNNING',
      routingPolicy,
      selectionMode,
      primaryProvider: null,
      primaryModel: null,
      verifierProvider: null,
      verifierModel: null,
      adjudicatorProvider: null,
      adjudicatorModel: null,
      independentVerificationAvailable: false,
      verificationNotice: SINGLE_MODEL_NOTICE,
      legalDisclaimer: LEGAL_WARNING,
      extractedMetadata: null,
      clauses: [],
      findings: [],
      obligations: [],
      missingClauses: [],
      riskScoring: initialScore,
      chunkProgress: {
        totalChunks: document.chunks.length,
        completedChunks: 0,
        failedChunks: 0,
        remainingChunks: document.chunks.length,
        partialStatus: 'NOT_STARTED',
      },
      clarificationRequest: null,
    });

    const workflow = await db.insert('workflows', {
      id: workflowId,
      analysisId,
      documentId: document.id,
      ownerId: user.id,
      currentStage: 'USER_INPUT',
      overallStatus: 'RUNNING',
      executionPattern,
      stages,
      orchestrationNodes: initialNodes,
      conditionalTraces: [],
      clarificationRequest: null,
      metrics: {
        totalDurationMs: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        completedNodes: 0,
        totalNodes: initialNodes.length,
      },
    });

    if (runAsync) {
      void this.executePreparedWorkflow({
        user,
        document,
        analysisId,
        workflowId,
        routingPolicy,
        selectionMode,
        planTasks: plan.tasks,
        nodes: initialNodes,
        stages,
        manualPrimary,
        manualVerifier,
        budgetAuthorized,
        skipClarification,
        idempotencyKey,
        ipAddress,
      }).catch(async (err) => {
        const msg = err instanceof Error ? err.message : 'Background orchestration error';
        await db.updateById('workflows', workflowId, { overallStatus: 'FAILED' });
        await db.updateById('analyses', analysisId, { status: 'FAILED', errorMessage: msg });
      });
      return { analysis, workflow };
    }

    return await this.executePreparedWorkflow({
      user,
      document,
      analysisId,
      workflowId,
      routingPolicy,
      selectionMode,
      planTasks: plan.tasks,
      nodes: initialNodes,
      stages,
      manualPrimary,
      manualVerifier,
      budgetAuthorized,
      skipClarification,
      idempotencyKey,
      ipAddress,
    });
  }

  static async resumeAfterClarification(params: {
    user: UserDTO;
    analysisId: string;
    answers: Record<string, string>;
    proceedAnyway?: boolean;
    ipAddress?: string;
  }): Promise<OrchestrationRunResult> {
    const analysis = await db.findById('analyses', params.analysisId);
    if (!analysis) throw new Error('Analysis not found');

    const workflow = await db.findById('workflows', analysis.workflowId);
    if (!workflow) throw new Error('Workflow not found');

    const document = await db.findById('documents', analysis.documentId);
    if (!document) throw new Error('Document not found');

    const updatedClarification = analysis.clarificationRequest
      ? ClarificationManager.applyAnswers(
          analysis.clarificationRequest,
          params.answers,
          params.proceedAnyway === true
        )
      : null;

    const { plan, initialNodes } = WorkflowPlanner.createPlan({
      workflowId: workflow.id,
      analysisId: analysis.id,
      document,
      routingPolicy: analysis.routingPolicy,
      executionPattern: workflow.executionPattern || 'combined',
    });

    // Preserve completed state of intake/screening and mark clarification_gate COMPLETED
    const nodes: OrchestrationNodeRecord[] =
      workflow.orchestrationNodes && workflow.orchestrationNodes.length > 0
        ? workflow.orchestrationNodes.map((n) => {
            if (n.stageId === 'clarification_gate') {
              return {
                ...n,
                status: 'COMPLETED',
                validationStatus: 'VALID',
                endTime: new Date().toISOString(),
                outputSummary: params.proceedAnyway
                  ? 'User bypassed clarification and authorized analysis continuation.'
                  : 'User provided clarification responses.',
              };
            }
            if (n.status === 'AWAITING_CLARIFICATION') {
              return { ...n, status: 'PENDING', validationStatus: 'PENDING' };
            }
            return { ...n };
          })
        : initialNodes;

    const stages = workflow.stages.length > 0 ? [...workflow.stages] : createInitialStages();

    await db.updateById('analyses', analysis.id, {
      status: 'RUNNING',
      clarificationRequest: updatedClarification,
    });
    await db.updateById('workflows', workflow.id, {
      overallStatus: 'RUNNING',
      clarificationRequest: updatedClarification,
      orchestrationNodes: nodes,
    });

    await recordAuditLog({
      actor: params.user,
      action: 'CLARIFICATION_SUBMITTED',
      resourceType: 'ContractAnalysis',
      resourceId: analysis.id,
      status: 'SUCCESS',
      details: params.proceedAnyway
        ? 'Clarification bypassed by user to proceed with draft analysis.'
        : `Clarification answers submitted for ${Object.keys(params.answers).length} field(s).`,
      ipAddress: params.ipAddress,
    });

    const manualPrimary =
      analysis.selectionMode === 'manual' && analysis.primaryProvider && analysis.primaryModel
        ? { provider: analysis.primaryProvider, model: analysis.primaryModel }
        : undefined;
    const manualVerifier =
      analysis.selectionMode === 'manual' && analysis.verifierProvider && analysis.verifierModel
        ? { provider: analysis.verifierProvider, model: analysis.verifierModel }
        : undefined;

    return await this.executePreparedWorkflow({
      user: params.user,
      document,
      analysisId: analysis.id,
      workflowId: workflow.id,
      routingPolicy: analysis.routingPolicy,
      selectionMode: analysis.selectionMode,
      planTasks: plan.tasks,
      nodes,
      stages,
      manualPrimary,
      manualVerifier,
      budgetAuthorized: true,
      skipClarification: true,
      clarificationRequest: updatedClarification,
      clarificationAnswers: params.answers,
      ipAddress: params.ipAddress,
      resumedFromClarification: true,
    });
  }

  private static async executePreparedWorkflow(params: {
    user: UserDTO;
    document: DocumentRecord;
    analysisId: string;
    workflowId: string;
    routingPolicy: RoutingPolicy;
    selectionMode: SelectionMode;
    planTasks: DecomposedTask[];
    nodes: OrchestrationNodeRecord[];
    stages: WorkflowStageRecord[];
    manualPrimary?: { provider: ProviderId; model: string };
    manualVerifier?: { provider: ProviderId; model: string };
    budgetAuthorized?: boolean;
    skipClarification?: boolean;
    clarificationRequest?: ContractAnalysisRecord['clarificationRequest'];
    clarificationAnswers?: Record<string, string>;
    idempotencyKey?: string;
    ipAddress?: string;
    resumedFromClarification?: boolean;
  }): Promise<OrchestrationRunResult> {
    const workflowStartMs = Date.now();
    const {
      user,
      document,
      analysisId,
      workflowId,
      routingPolicy,
      selectionMode,
      planTasks,
      nodes,
      stages,
      manualPrimary,
      manualVerifier,
      budgetAuthorized,
      skipClarification,
      clarificationRequest,
      clarificationAnswers,
      idempotencyKey,
      ipAddress,
      resumedFromClarification,
    } = params;

    const ctx: OrchestrationContext = {
      user,
      document,
      analysisId,
      workflowId,
      routingPolicy,
      selectionMode,
      models: [],
      primaryProvider: null,
      primaryModel: null,
      verifierProvider: null,
      verifierModel: null,
      adjudicatorProvider: null,
      adjudicatorModel: null,
      budgetAuthorized,
      skipClarification,
      clarificationAnswers,
      ipAddress,
      idempotencyKey,
      metadata: null,
      clauses: [],
      findings: [],
      obligations: [],
      missingClauses: [],
      deepReviewNotes: [],
      completedChunks: 0,
      failedChunks: 0,
      chunkErrors: [],
      totalRepairRetries: 0,
      totalTokensUsed: 0,
      estimatedCostUsd: 0,
      conditionalTraces: [],
      clarificationRequest: clarificationRequest ?? null,
      nodes,
      pages: document.pages,
      chunks: document.chunks,
      providerFailures: [],
    };

    let routing: RoutingSelection | null = null;
    let verificationRecord: Awaited<ReturnType<typeof VerificationEngine.verifyFindings>>['verificationRecord'] | null =
      null;
    let reviewEval: Awaited<ReturnType<typeof HumanReviewManager.evaluateAndAssign>> | null = null;
    let riskScoring = computeDeterministicRiskScore([]);

    const onNodeUpdate = async (_node: OrchestrationNodeRecord) => {
      await WorkflowManager.syncNodes(workflowId, ctx, workflowStartMs, ctx.conditionalTraces);
    };

    // Determine remaining tasks if resuming after clarification
    const activeTasks = resumedFromClarification
      ? planTasks.filter(
          (t) => !['intake_preprocessing', 'completeness_screening', 'clarification_gate'].includes(t.stageId)
        )
      : planTasks;

    // Pre-populate models & routing if resuming past completeness_screening
    const resolveRoutingAndModels = async () => {
      const configuredMap = aiGateway.getConfiguredMap();
      const [routingHealth, modelOverrides] = await Promise.all([
        aiGateway.getRoutingHealthMap(),
        aiGateway.getResolvedDefaultModels(),
      ]);
      const models = await ModelRegistry.listModels(configuredMap, routingHealth, modelOverrides);
      const totalEstimatedInputTokens = document.chunks.reduce((sum, c) => sum + c.tokenEstimate, 0);
      const sel = ModelRouter.selectModels({
        models,
        policy: routingPolicy,
        mode: selectionMode,
        estimatedInputTokens: totalEstimatedInputTokens,
        manualPrimary,
        manualVerifier,
      });
      ctx.models = models;
      ctx.primaryProvider = sel.primary?.provider ?? null;
      ctx.primaryModel = sel.primary?.modelId ?? null;
      ctx.verifierProvider = sel.verifier?.provider ?? null;
      ctx.verifierModel = sel.verifier?.modelId ?? null;
      ctx.adjudicatorProvider = sel.adjudicator?.provider ?? null;
      ctx.adjudicatorModel = sel.adjudicator?.modelId ?? null;
      routing = sel;
      return { models, sel };
    };

    if (resumedFromClarification) {
      await resolveRoutingAndModels();
    }

    const runners: Record<string, StageRunnerFn> = {
      intake_preprocessing: async (task) => {
        const s1Start = Date.now();
        await WorkflowManager.updateClassicStage(workflowId, stages, 'USER_INPUT', {
          status: 'COMPLETED',
          startTime: new Date(s1Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s1Start,
          validationStatus: 'VALID',
          details: `Validated request for ${document.originalName} (${document.category}) under ${routingPolicy} policy.`,
        });

        const s2Start = Date.now();
        await WorkflowManager.updateClassicStage(workflowId, stages, 'PREPROCESSING', {
          status: 'COMPLETED',
          startTime: new Date(s2Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s2Start,
          validationStatus: 'VALID',
          details: `Extracted ${document.wordCount} words across ${document.pageCount} page(s) and ${document.chunks.length} chunk(s). SHA-256: ${document.sha256.slice(0, 16)}...`,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          model: 'document-processor',
          retryCount: 0,
          durationMs: Date.now() - s1Start,
          validationStatus: 'VALID',
          inputSummary: `${document.originalName} (${document.extension.toUpperCase()})`,
          outputSummary: `${document.wordCount} words, ${document.pageCount} page(s), ${document.chunks.length} chunk(s)`,
        };
      },

      completeness_screening: async (task) => {
        const s3Start = Date.now();
        const { sel } = await resolveRoutingAndModels();

        await db.updateById('workflows', workflowId, {
          routingDecision: sel.primary
            ? {
                selectedProvider: sel.primary.provider,
                selectedModel: sel.primary.modelId,
                selectionReason: sel.selectionReason,
                rejectedAlternatives: sel.rejectedAlternatives,
                estimatedTokens: sel.estimatedTokens,
                estimatedCostUsd: sel.estimatedCostUsd,
                routingPolicyVersion: sel.routingPolicyVersion,
              }
            : undefined,
        });

        if (!sel.primary) {
          const errMsg =
            'No configured AI provider available. Configure GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or OLLAMA_BASE_URL in server environment.';
          await WorkflowManager.updateClassicStage(workflowId, stages, 'MODEL_SELECTION', {
            status: 'FAILED',
            startTime: new Date(s3Start).toISOString(),
            endTime: new Date().toISOString(),
            durationMs: Date.now() - s3Start,
            validationStatus: 'FAILED',
            errorDetails: errMsg,
          });
          await recordAuditLog({
            actor: user,
            action: 'ANALYSIS_FAILED_NO_PROVIDER',
            resourceType: 'ContractAnalysis',
            resourceId: analysisId,
            status: 'FAILED',
            details: errMsg,
            ipAddress,
          });
          return {
            stageId: task.stageId,
            status: 'FAILED',
            retryCount: 0,
            durationMs: Date.now() - s3Start,
            validationStatus: 'FAILED',
            errorDetails: errMsg,
          };
        }

        const budgetCheck = await BusinessRuleEngine.checkMonthlyBudget({
          user,
          estimatedCostUsd: sel.estimatedCostUsd ?? 0,
          budgetAuthorized,
        });

        if (!budgetCheck.allowed) {
          await WorkflowManager.updateClassicStage(workflowId, stages, 'MODEL_SELECTION', {
            status: 'AWAITING_AUTH',
            startTime: new Date(s3Start).toISOString(),
            endTime: new Date().toISOString(),
            durationMs: Date.now() - s3Start,
            provider: sel.primary.provider,
            model: sel.primary.modelId,
            validationStatus: 'PENDING',
            errorDetails: budgetCheck.reason,
          });
          await db.updateById('workflows', workflowId, { overallStatus: 'AWAITING_AUTHORIZATION' });
          await db.updateById('analyses', analysisId, {
            status: 'AWAITING_BUDGET_AUTHORIZATION',
            primaryProvider: sel.primary.provider,
            primaryModel: sel.primary.modelId,
            errorMessage: budgetCheck.reason,
            budgetCheck: {
              estimatedCostUsd: sel.estimatedCostUsd ?? 0,
              remainingMonthlyBudgetUsd: budgetCheck.remainingUsd,
              requiresAuthorization: true,
            },
          });
          return {
            stageId: task.stageId,
            status: 'AWAITING_AUTH',
            provider: sel.primary.provider,
            model: sel.primary.modelId,
            retryCount: 0,
            durationMs: Date.now() - s3Start,
            validationStatus: 'PENDING',
            errorDetails: budgetCheck.reason,
          };
        }

        await WorkflowManager.updateClassicStage(workflowId, stages, 'MODEL_SELECTION', {
          status: 'COMPLETED',
          startTime: new Date(s3Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s3Start,
          provider: sel.primary.provider,
          model: sel.primary.modelId,
          validationStatus: 'VALID',
          details: sel.selectionReason,
        });

        const s4Start = Date.now();
        const promptDef = PromptRegistry.getPrompt('risk_analysis');
        await PromptRegistry.syncToDatabase();
        await WorkflowManager.updateClassicStage(workflowId, stages, 'PROMPT_ENGINEERING', {
          status: 'COMPLETED',
          startTime: new Date(s4Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s4Start,
          provider: sel.primary.provider,
          model: sel.primary.modelId,
          validationStatus: 'VALID',
          details: `Prompt ${promptDef.key}@${promptDef.version} (${promptDef.sha256.slice(0, 12)}) with <UNTRUSTED_CONTRACT_DATA> boundary`,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: sel.primary.provider,
          model: sel.primary.modelId,
          retryCount: 0,
          durationMs: Date.now() - s3Start,
          validationStatus: 'VALID',
          outputSummary: sel.selectionReason,
        };
      },

      clarification_gate: async (task) => {
        const start = Date.now();
        const clarity = ClarificationManager.evaluateDocument({
          document,
          analysisId,
          workflowId,
          skipClarification,
        });
        ConditionalExecutor.evaluateConditions(ctx);

        if (clarity.needsClarification && clarity.clarificationRequest) {
          ctx.clarificationRequest = clarity.clarificationRequest;
          return {
            stageId: task.stageId,
            status: 'AWAITING_CLARIFICATION',
            retryCount: 0,
            durationMs: Date.now() - start,
            validationStatus: 'PENDING',
            outputSummary: clarity.clarificationRequest.reason,
            data: clarity.clarificationRequest,
          };
        }

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          model: 'clarification-gate',
          retryCount: 0,
          durationMs: Date.now() - start,
          validationStatus: 'VALID',
          outputSummary: 'Completeness threshold satisfied; proceeding to extraction fan-out.',
        };
      },

      contract_classification: async (task) => {
        const start = Date.now();
        if (!routing || !routing.primary) {
          return {
            stageId: task.stageId,
            status: 'FAILED',
            retryCount: 0,
            durationMs: 0,
            validationStatus: 'FAILED',
            errorDetails: 'No model selected',
          };
        }

        const modelChoice = WorkflowPlanner.selectModelForTask({
          task,
          routing,
          models: ctx.models,
          routingPolicy,
          selectionMode,
        });
        const prov = modelChoice.provider || routing.primary.provider;
        const mod = modelChoice.model || routing.primary.modelId;

        const scoped = ContextManager.buildStageContext({
          stageId: task.stageId,
          ctx,
          maxChars: 3500,
        });
        const promptDef = PromptRegistry.getPrompt('contract_classification');

        try {
          const res = await runWithSchemaRepair({
            userId: user.id,
            provider: prov,
            model: mod,
            systemInstruction: promptDef.systemTemplate,
            userContent: `${scoped.scopedText}\n\nReturn strict JSON matching { "metadata": { contractTitle, contractType, parties, effectiveDate, expirationDate, financialTerms, paymentTerms, jurisdiction, terminationConditions, confidentialitySummary, indemnificationSummary, limitationOfLiabilitySummary, intellectualPropertySummary, disputeResolutionSummary }, "documentCompleteness": "COMPLETE|PARTIAL_DRAFT|AMBIGUOUS", "missingEssentialTerms": [] }.`,
            schema: ClassificationStageOutputSchema,
            operation: 'contract_classification',
            role: 'PRIMARY',
            workflowId,
            analysisId,
          });
          ctx.totalRepairRetries += res.retryCount;
          if (!ctx.metadata) {
            ctx.metadata = res.data.metadata;
          }
          return {
            stageId: task.stageId,
            status: 'COMPLETED',
            provider: res.servedProvider,
            model: res.servedModel,
            retryCount: res.retryCount,
            durationMs: Date.now() - start,
            validationStatus: res.repaired ? 'REPAIRED' : 'VALID',
            inputSummary: scoped.summaryHeader,
            outputSummary: `Classified as ${res.data.metadata.contractType} (${res.data.documentCompleteness}).`,
          };
        } catch (err) {
          ctx.providerFailures.push({
            provider: prov,
            stageId: task.stageId,
            reason: err instanceof Error ? err.message : 'Classification failed',
          });
          // Non-fatal branch: clause_extraction also extracts metadata so sibling failure preserves resilience
          return {
            stageId: task.stageId,
            status: 'FAILED',
            provider: prov,
            model: mod,
            retryCount: 0,
            durationMs: Date.now() - start,
            validationStatus: 'FAILED',
            errorDetails: err instanceof Error ? err.message : 'Classification branch failed',
          };
        }
      },

      clause_extraction: async (task) => {
        const s5Start = Date.now();
        if (!routing || !routing.primary) {
          return {
            stageId: task.stageId,
            status: 'FAILED',
            retryCount: 0,
            durationMs: 0,
            validationStatus: 'FAILED',
            errorDetails: 'No primary model available',
          };
        }

        await WorkflowManager.updateClassicStage(workflowId, stages, 'LLM_PROCESSING', {
          status: 'RUNNING',
          startTime: new Date(s5Start).toISOString(),
          provider: routing.primary.provider,
          model: routing.primary.modelId,
        });

        const promptDef = PromptRegistry.getPrompt('risk_analysis');
        let actualPrimaryProvider: ProviderId = routing.primary.provider;
        let actualPrimaryModel: string = routing.primary.modelId;

        // Bounded parallel chunk worker pool (concurrency = 2)
        let cursor = 0;
        const processChunk = async () => {
          while (cursor < ctx.chunks.length) {
            const idx = cursor;
            cursor += 1;
            const chunk = ctx.chunks[idx];
            const scoped = ContextManager.buildStageContext({
              stageId: task.stageId,
              ctx,
              chunk,
              maxChars: 14000,
            });
            const userContent = `${scoped.scopedText}\n\nReturn JSON with fields: { "metadata": { contractTitle, contractType, parties, effectiveDate, expirationDate, financialTerms, paymentTerms, jurisdiction, terminationConditions, confidentialitySummary, indemnificationSummary, limitationOfLiabilitySummary, intellectualPropertySummary, disputeResolutionSummary }, "clauses": [{ clauseId, title, clauseType, sectionRef, pageNumber, summary, sourceQuote }], "findings": [{ findingId, category, severity, title, explanation, sourceQuote, pageNumber, clauseReference, confidence, recommendation }], "obligations": [{ obligationId, party, description, dueDateOrCadence, clauseReference, sourceQuote, priority }], "missingClauses": [{ clauseName, importance, rationale, suggestedLanguage }] }.`;

            try {
              const validatedChunk = await runWithSchemaRepair({
                userId: user.id,
                provider: routing!.primary!.provider,
                model: routing!.primary!.modelId,
                systemInstruction: promptDef.systemTemplate,
                userContent,
                schema: ChunkAnalysisOutputSchema,
                operation: `contract_chunk_${chunk.chunkIndex + 1}`,
                role: 'PRIMARY',
                workflowId,
                analysisId,
              });

              ctx.completedChunks += 1;
              ctx.totalRepairRetries += validatedChunk.retryCount;
              actualPrimaryProvider = validatedChunk.servedProvider;
              actualPrimaryModel = validatedChunk.servedModel;
              ctx.primaryProvider = actualPrimaryProvider;
              ctx.primaryModel = actualPrimaryModel;

              if (validatedChunk.data.metadata && !ctx.metadata) {
                ctx.metadata = validatedChunk.data.metadata;
              }

              for (const c of validatedChunk.data.clauses) {
                const ev = verifyQuoteAgainstDocument(c.sourceQuote, document.extractedText, document.pages);
                ctx.clauses.push({
                  ...c,
                  clauseId: `C-${chunk.chunkIndex + 1}-${c.clauseId}`,
                  pageNumber: c.pageNumber ?? ev.matchedPage,
                  evidenceVerified: ev.verified,
                });
              }

              for (const f of validatedChunk.data.findings) {
                ctx.findings.push({
                  ...f,
                  findingId: `F-${chunk.chunkIndex + 1}-${f.findingId}-${crypto.randomUUID().slice(0, 4)}`,
                  primaryModel: validatedChunk.servedModel,
                  primaryProvider: validatedChunk.servedProvider,
                  evidenceVerified: false,
                  verificationStatus: 'PRIMARY_ONLY',
                  reviewStatus: 'NONE',
                  includedInVerifiedScore: true,
                });
              }

              for (const o of validatedChunk.data.obligations) {
                const ev = verifyQuoteAgainstDocument(o.sourceQuote, document.extractedText, document.pages);
                ctx.obligations.push({
                  ...o,
                  obligationId: `O-${chunk.chunkIndex + 1}-${o.obligationId}`,
                  evidenceVerified: ev.verified,
                });
              }

              for (const m of validatedChunk.data.missingClauses) {
                if (
                  !ctx.missingClauses.some(
                    (existing) => existing.clauseName.toLowerCase() === m.clauseName.toLowerCase()
                  )
                ) {
                  ctx.missingClauses.push(m);
                }
              }
            } catch (err) {
              ctx.failedChunks += 1;
              const msg = err instanceof Error ? err.message : 'Chunk processing failed';
              ctx.chunkErrors.push(`Chunk ${chunk.chunkIndex + 1}: ${msg}`);
              ctx.providerFailures.push({
                provider: routing!.primary!.provider,
                stageId: task.stageId,
                reason: msg,
              });
            }
          }
        };

        const workers = Math.max(1, Math.min(2, ctx.chunks.length));
        await Promise.all(Array.from({ length: workers }, () => processChunk()));

        const s5End = Date.now();
        if (ctx.completedChunks === 0) {
          const failMsg = ctx.chunkErrors.join(' | ') || 'All document chunks failed LLM processing.';
          await WorkflowManager.updateClassicStage(workflowId, stages, 'LLM_PROCESSING', {
            status: 'FAILED',
            endTime: new Date(s5End).toISOString(),
            durationMs: s5End - s5Start,
            validationStatus: 'FAILED',
            errorDetails: failMsg,
          });
          return {
            stageId: task.stageId,
            status: 'FAILED',
            provider: actualPrimaryProvider,
            model: actualPrimaryModel,
            retryCount: ctx.totalRepairRetries,
            durationMs: s5End - s5Start,
            validationStatus: 'FAILED',
            errorDetails: failMsg,
          };
        }

        await WorkflowManager.updateClassicStage(workflowId, stages, 'LLM_PROCESSING', {
          status: 'COMPLETED',
          endTime: new Date(s5End).toISOString(),
          durationMs: s5End - s5Start,
          provider: actualPrimaryProvider,
          model: actualPrimaryModel,
          validationStatus: 'VALID',
          details: `Processed ${ctx.completedChunks}/${document.chunks.length} chunk(s) via ${actualPrimaryProvider}:${actualPrimaryModel}.`,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: actualPrimaryProvider,
          model: actualPrimaryModel,
          retryCount: ctx.totalRepairRetries,
          durationMs: s5End - s5Start,
          validationStatus: ctx.totalRepairRetries > 0 ? 'REPAIRED' : 'VALID',
          outputSummary: `Extracted ${ctx.clauses.length} clause(s) and ${ctx.findings.length} raw finding(s) across ${ctx.completedChunks} chunk(s).`,
        };
      },

      obligation_extraction: async (task) => {
        const start = Date.now();
        // If chunk extraction already returned obligations, verify & deduplicate without redundant RPM usage;
        // otherwise invoke dedicated ObligationExtractionStageOutputSchema stage.
        if (ctx.obligations.length === 0 && ctx.chunks.length > 0 && routing?.primary) {
          const modelChoice = WorkflowPlanner.selectModelForTask({
            task,
            routing,
            models: ctx.models,
            routingPolicy,
            selectionMode,
          });
          const prov = modelChoice.provider || routing.primary.provider;
          const mod = modelChoice.model || routing.primary.modelId;
          const scoped = ContextManager.buildStageContext({ stageId: task.stageId, ctx, maxChars: 10000 });
          const promptDef = PromptRegistry.getPrompt('obligation_extraction');
          try {
            const res = await runWithSchemaRepair({
              userId: user.id,
              provider: prov,
              model: mod,
              systemInstruction: promptDef.systemTemplate,
              userContent: `${scoped.scopedText}\n\nReturn JSON: { "obligations": [{ obligationId, party, description, dueDateOrCadence, clauseReference, sourceQuote, priority }] }.`,
              schema: ObligationExtractionStageOutputSchema,
              operation: 'obligation_extraction',
              role: 'PRIMARY',
              workflowId,
              analysisId,
            });
            for (const o of res.data.obligations) {
              const ev = verifyQuoteAgainstDocument(o.sourceQuote, document.extractedText, document.pages);
              ctx.obligations.push({ ...o, evidenceVerified: ev.verified });
            }
          } catch (err) {
            return {
              stageId: task.stageId,
              status: 'FAILED',
              provider: prov,
              model: mod,
              retryCount: 0,
              durationMs: Date.now() - start,
              validationStatus: 'FAILED',
              errorDetails: err instanceof Error ? err.message : 'Obligation extraction failed',
            };
          }
        }

        ctx.obligations = IntermediateResultManager.deduplicateObligations(ctx.obligations);
        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: ctx.primaryProvider,
          model: ctx.primaryModel,
          retryCount: 0,
          durationMs: Date.now() - start,
          validationStatus: 'VALID',
          outputSummary: `Validated and deduplicated ${ctx.obligations.length} contractual obligation(s).`,
        };
      },

      missing_clause_detection: async (task) => {
        const start = Date.now();
        if (ctx.missingClauses.length === 0 && ctx.chunks.length > 0 && routing?.primary) {
          const modelChoice = WorkflowPlanner.selectModelForTask({
            task,
            routing,
            models: ctx.models,
            routingPolicy,
            selectionMode,
          });
          const prov = modelChoice.provider || routing.primary.provider;
          const mod = modelChoice.model || routing.primary.modelId;
          const scoped = ContextManager.buildStageContext({ stageId: task.stageId, ctx, maxChars: 10000 });
          const promptDef = PromptRegistry.getPrompt('missing_clause_detection');
          try {
            const res = await runWithSchemaRepair({
              userId: user.id,
              provider: prov,
              model: mod,
              systemInstruction: promptDef.systemTemplate,
              userContent: `${scoped.scopedText}\n\nReturn JSON: { "missingClauses": [{ clauseName, importance, rationale, suggestedLanguage }] }.`,
              schema: MissingClauseStageOutputSchema,
              operation: 'missing_clause_detection',
              role: 'PRIMARY',
              workflowId,
              analysisId,
            });
            for (const m of res.data.missingClauses) {
              if (!ctx.missingClauses.some((ex) => ex.clauseName.toLowerCase() === m.clauseName.toLowerCase())) {
                ctx.missingClauses.push(m);
              }
            }
          } catch (err) {
            return {
              stageId: task.stageId,
              status: 'FAILED',
              provider: prov,
              model: mod,
              retryCount: 0,
              durationMs: Date.now() - start,
              validationStatus: 'FAILED',
              errorDetails: err instanceof Error ? err.message : 'Missing clause detection failed',
            };
          }
        }

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: ctx.primaryProvider,
          model: ctx.primaryModel,
          retryCount: 0,
          durationMs: Date.now() - start,
          validationStatus: 'VALID',
          outputSummary: `Identified ${ctx.missingClauses.length} missing protective clause(s).`,
        };
      },

      risk_analysis: async (task) => {
        const start = Date.now();
        ctx.clauses = IntermediateResultManager.deduplicateClauses(ctx.clauses);
        ctx.findings = IntermediateResultManager.deduplicateFindings(ctx.findings);
        ctx.obligations = IntermediateResultManager.deduplicateObligations(ctx.obligations);

        const validation = WorkflowValidator.validateFindingsStage({
          findings: ctx.findings,
          clauses: ctx.clauses,
          obligations: ctx.obligations,
          fullText: document.extractedText,
          pages: document.pages,
        });

        await WorkflowManager.updateClassicStage(workflowId, stages, 'STRUCTURED_OUTPUT', {
          status: 'COMPLETED',
          startTime: new Date().toISOString(),
          endTime: new Date().toISOString(),
          durationMs: 12,
          provider: ctx.primaryProvider,
          model: ctx.primaryModel,
          validationStatus: 'VALID',
          details: `Extracted ${ctx.clauses.length} clauses, ${ctx.findings.length} risk findings, ${ctx.obligations.length} obligations.`,
        });

        await WorkflowManager.updateClassicStage(workflowId, stages, 'SCHEMA_VALIDATION', {
          status: 'COMPLETED',
          startTime: new Date().toISOString(),
          endTime: new Date().toISOString(),
          durationMs: 15,
          provider: ctx.primaryProvider,
          model: ctx.primaryModel,
          retryCount: ctx.totalRepairRetries,
          validationStatus: ctx.totalRepairRetries > 0 ? 'REPAIRED' : 'VALID',
          details: `Schema & cross-chunk deduplication complete (${ctx.totalRepairRetries} repair attempt(s), ${validation.warnings.length} warning(s)).`,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: ctx.primaryProvider,
          model: ctx.primaryModel,
          retryCount: ctx.totalRepairRetries,
          durationMs: Math.max(10, Date.now() - start),
          validationStatus: ctx.totalRepairRetries > 0 ? 'REPAIRED' : 'VALID',
          outputSummary: `Consolidated ${ctx.findings.length} findings and ${ctx.clauses.length} clauses.`,
        };
      },

      deep_clause_review: async (task) => {
        const traces = ConditionalExecutor.evaluateConditions(ctx);
        const condB = traces.find((t) => t.ruleCode === 'CONDITION_B');
        const shouldExecute = Boolean(condB?.triggered && ctx.findings.length > 0 && routing?.primary);

        return await ConditionalExecutor.runConditionalTask({
          task,
          shouldExecute,
          skipReason: condB?.reason || 'Standard risk profile; deep clause review not required.',
          ctx,
          onNodeUpdate,
          runner: async () => {
            const start = Date.now();
            const scoped = ContextManager.buildStageContext({ stageId: task.stageId, ctx, maxChars: 9000 });
            const promptDef = PromptRegistry.getPrompt('clause_review');
            try {
              const res = await runWithSchemaRepair({
                userId: user.id,
                provider: routing!.primary!.provider,
                model: routing!.primary!.modelId,
                systemInstruction: promptDef.systemTemplate,
                userContent: `${scoped.scopedText}\n\nPerform targeted deep review on flagged high-severity or low-confidence findings. Return JSON: { "notes": ["..."], "adjustedSeverities": [{ "findingId": "...", "confidenceAdjustment": 0.05, "rationale": "..." }] }.`,
                schema: DeepClauseReviewSchema,
                operation: 'deep_clause_review',
                role: 'PRIMARY',
                workflowId,
                analysisId,
              });
              ctx.deepReviewNotes.push(...res.data.notes);
              for (const adj of res.data.adjustedSeverities) {
                const target = ctx.findings.find((f) => f.findingId === adj.findingId);
                if (target && typeof adj.confidenceAdjustment === 'number') {
                  target.confidence = Math.max(0.05, Math.min(0.99, target.confidence + adj.confidenceAdjustment));
                }
              }
              return {
                stageId: task.stageId,
                status: 'COMPLETED',
                provider: res.servedProvider,
                model: res.servedModel,
                retryCount: res.retryCount,
                durationMs: Date.now() - start,
                validationStatus: res.repaired ? 'REPAIRED' : 'VALID',
                inputSummary: scoped.summaryHeader,
                outputSummary: `Deep review completed (${res.data.notes.length} note(s), ${res.data.adjustedSeverities.length} confidence refinement(s)).`,
              };
            } catch {
              // Graceful degradation: preserve upstream findings without failing workflow
              return {
                stageId: task.stageId,
                status: 'SKIPPED',
                provider: routing!.primary!.provider,
                model: routing!.primary!.modelId,
                retryCount: 0,
                durationMs: Date.now() - start,
                validationStatus: 'NOT_APPLICABLE',
                outputSummary: 'Deep clause review deferred to preserve primary findings under provider load.',
              };
            }
          },
        });
      },

      multi_model_verification: async (task) => {
        const s8Start = Date.now();
        const actualPrimaryProvider = ctx.primaryProvider || routing?.primary?.provider || 'gemini';
        const actualPrimaryModel = ctx.primaryModel || routing?.primary?.modelId || 'gemini-4-hydrogen';

        const effectiveVerifier =
          routing?.verifier && routing.verifier.provider !== actualPrimaryProvider
            ? routing.verifier
            : ctx.models.find(
                (m) =>
                  m.configured &&
                  m.availability !== 'UNREACHABLE' &&
                  m.availability !== 'ERROR' &&
                  m.provider !== actualPrimaryProvider
              ) || null;

        const verRes = await VerificationEngine.verifyFindings({
          userId: user.id,
          analysisId,
          documentId: document.id,
          workflowId,
          fullText: document.extractedText,
          pages: document.pages,
          findings: ctx.findings,
          primaryProvider: actualPrimaryProvider,
          primaryModel: actualPrimaryModel,
          verifierProvider: effectiveVerifier?.provider ?? null,
          verifierModel: effectiveVerifier?.modelId ?? null,
          adjudicatorProvider: routing?.adjudicator?.provider ?? null,
          adjudicatorModel: routing?.adjudicator?.modelId ?? null,
        });

        ctx.findings = verRes.updatedFindings;
        verificationRecord = verRes.verificationRecord;
        ctx.verifierProvider = verRes.verificationRecord.verifierProvider;
        ctx.verifierModel = verRes.verificationRecord.verifierModel;
        ctx.adjudicatorProvider = verRes.verificationRecord.adjudicatorProvider;
        ctx.adjudicatorModel = verRes.verificationRecord.adjudicatorModel;

        await WorkflowManager.updateClassicStage(workflowId, stages, 'MULTI_MODEL_VERIFICATION', {
          status: 'COMPLETED',
          startTime: new Date(s8Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s8Start,
          provider: effectiveVerifier?.provider ?? actualPrimaryProvider,
          model: effectiveVerifier?.modelId ?? actualPrimaryModel,
          validationStatus: 'VALID',
          details: verRes.verificationRecord.notice,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: effectiveVerifier?.provider ?? actualPrimaryProvider,
          model: effectiveVerifier?.modelId ?? actualPrimaryModel,
          retryCount: 0,
          durationMs: Date.now() - s8Start,
          validationStatus: 'VALID',
          outputSummary: verRes.verificationRecord.notice,
        };
      },

      third_model_adjudication: async (task) => {
        const hasAdjudicated = ctx.findings.some((f) => Boolean(f.adjudicatorDecision));
        const traces = ConditionalExecutor.evaluateConditions(ctx);
        const condC = traces.find((t) => t.ruleCode === 'CONDITION_C');

        const node = ctx.nodes.find((n) => n.stageId === task.stageId);
        const start = new Date().toISOString();
        if (!condC?.triggered || !hasAdjudicated) {
          const skipMsg = !condC?.triggered
            ? 'No major verification disputes required 3rd-model adjudication.'
            : 'Disputes escalated directly to Human Review Queue (3rd independent provider not invoked).';
          if (node) {
            node.status = 'SKIPPED';
            node.validationStatus = 'NOT_APPLICABLE';
            node.outputSummary = skipMsg;
            await onNodeUpdate(node);
          }
          return {
            stageId: task.stageId,
            status: 'SKIPPED',
            retryCount: 0,
            durationMs: 0,
            validationStatus: 'NOT_APPLICABLE',
            outputSummary: skipMsg,
          };
        }

        const summary = `Adjudicated ${ctx.findings.filter((f) => f.adjudicatorDecision).length} disputed finding(s) via ${ctx.adjudicatorProvider}:${ctx.adjudicatorModel}.`;
        if (node) {
          node.status = 'COMPLETED';
          node.selectedProvider = ctx.adjudicatorProvider;
          node.selectedModel = ctx.adjudicatorModel;
          node.validationStatus = 'VALID';
          node.startTime = start;
          node.endTime = start;
          node.durationMs = 15;
          node.outputSummary = summary;
          await onNodeUpdate(node);
        }
        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          provider: ctx.adjudicatorProvider,
          model: ctx.adjudicatorModel,
          retryCount: 0,
          durationMs: 15,
          validationStatus: 'VALID',
          outputSummary: summary,
        };
      },

      deterministic_scoring: async (task) => {
        const s9Start = Date.now();
        riskScoring = computeDeterministicRiskScore(ctx.findings);
        await WorkflowManager.updateClassicStage(workflowId, stages, 'BUSINESS_RULES', {
          status: 'COMPLETED',
          startTime: new Date(s9Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s9Start,
          validationStatus: 'VALID',
          details: `Deterministic risk score ${riskScoring.verifiedRiskScore}/100 (${riskScoring.riskBand}). Excluded ${riskScoring.excludedFindingCount} unsupported/rejected finding(s).`,
        });
        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          model: 'deterministic-risk-scorer',
          retryCount: 0,
          durationMs: Math.max(2, Date.now() - s9Start),
          validationStatus: 'VALID',
          outputSummary: `Verified Risk Score: ${riskScoring.verifiedRiskScore}/100 (${riskScoring.riskBand})`,
        };
      },

      human_review_gate: async (task) => {
        const s10Start = Date.now();
        reviewEval = await ConditionalExecutor.evaluateHumanReview(ctx);
        ctx.findings = reviewEval.flaggedFindings;

        const detailMsg =
          reviewEval.pendingCount > 0
            ? `${reviewEval.pendingCount} finding(s) escalated (${reviewEval.criticalCount} critical) to ${reviewEval.assignedReviewerName}.`
            : 'All governance & agreement checks satisfied without mandatory human hold.';

        await WorkflowManager.updateClassicStage(workflowId, stages, 'AUTHORIZATION', {
          status: 'COMPLETED',
          startTime: new Date(s10Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s10Start,
          validationStatus: 'VALID',
          details: detailMsg,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          model: 'governance-rule-engine',
          retryCount: 0,
          durationMs: Math.max(2, Date.now() - s10Start),
          validationStatus: 'VALID',
          outputSummary: detailMsg,
        };
      },

      persistence_audit: async (task) => {
        const s11Start = Date.now();
        const finalStatus = ctx.failedChunks > 0 ? 'PARTIAL' : 'COMPLETED';
        const actualPrimaryProvider = ctx.primaryProvider || routing?.primary?.provider || null;
        const actualPrimaryModel = ctx.primaryModel || routing?.primary?.modelId || null;

        await db.updateById('analyses', analysisId, {
          status: finalStatus,
          primaryProvider: actualPrimaryProvider,
          primaryModel: actualPrimaryModel,
          verifierProvider: verificationRecord?.verifierProvider ?? null,
          verifierModel: verificationRecord?.verifierModel ?? null,
          adjudicatorProvider: verificationRecord?.adjudicatorProvider ?? null,
          adjudicatorModel: verificationRecord?.adjudicatorModel ?? null,
          independentVerificationAvailable:
            verificationRecord?.independentVerificationAvailable ?? false,
          verificationNotice: verificationRecord?.notice ?? SINGLE_MODEL_NOTICE,
          legalDisclaimer: LEGAL_WARNING,
          extractedMetadata: ctx.metadata || {
            contractTitle: document.originalName,
            contractType: document.category,
            parties: [],
            effectiveDate: null,
            expirationDate: null,
            financialTerms: [],
            paymentTerms: null,
            jurisdiction: null,
            terminationConditions: null,
            confidentialitySummary: null,
            indemnificationSummary: null,
            limitationOfLiabilitySummary: null,
            intellectualPropertySummary: null,
            disputeResolutionSummary: null,
          },
          clauses: ctx.clauses,
          findings: ctx.findings,
          obligations: ctx.obligations,
          missingClauses: ctx.missingClauses,
          riskScoring,
          chunkProgress: {
            totalChunks: document.chunks.length,
            completedChunks: ctx.completedChunks,
            failedChunks: ctx.failedChunks,
            remainingChunks: Math.max(0, document.chunks.length - ctx.completedChunks),
            partialStatus: ctx.failedChunks > 0 ? 'PARTIAL' : 'COMPLETE',
          },
          errorMessage: ctx.chunkErrors.length > 0 ? ctx.chunkErrors.join(' | ') : null,
        });

        await db.updateById('documents', document.id, { status: 'ANALYZED' });
        if (idempotencyKey) {
          BusinessRuleEngine.registerIdempotency(idempotencyKey, analysisId);
        }

        await WorkflowManager.updateClassicStage(workflowId, stages, 'DATABASE_ACTION', {
          status: 'COMPLETED',
          startTime: new Date(s11Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s11Start,
          validationStatus: 'VALID',
          details: `Persisted ContractAnalysis (${analysisId}) and VerificationResult.`,
        });

        const s12Start = Date.now();
        await recordAuditLog({
          actor: user,
          action: 'CONTRACT_ANALYSIS_COMPLETED',
          resourceType: 'ContractAnalysis',
          resourceId: analysisId,
          status: 'SUCCESS',
          details: `Analyzed ${document.originalName} via ${actualPrimaryProvider}:${actualPrimaryModel}. Score=${riskScoring.verifiedRiskScore} (${riskScoring.riskBand}).`,
          ipAddress,
        });

        await WorkflowManager.updateClassicStage(workflowId, stages, 'AUDIT_LOG', {
          status: 'COMPLETED',
          startTime: new Date(s12Start).toISOString(),
          endTime: new Date().toISOString(),
          durationMs: Date.now() - s12Start,
          validationStatus: 'VALID',
          details: 'Immutable audit entry recorded.',
        });

        await WorkflowManager.updateClassicStage(workflowId, stages, 'FRONTEND_CONFIRMATION', {
          status: 'COMPLETED',
          startTime: new Date().toISOString(),
          endTime: new Date().toISOString(),
          durationMs: 2,
          validationStatus: 'VALID',
          details: `Workflow ${finalStatus}. Ready for workspace inspection.`,
        });

        return {
          stageId: task.stageId,
          status: 'COMPLETED',
          model: 'db-audit-committer',
          retryCount: 0,
          durationMs: Math.max(5, Date.now() - s11Start),
          validationStatus: 'VALID',
          outputSummary: `Saved ${finalStatus} analysis (${ctx.findings.length} findings, score ${riskScoring.verifiedRiskScore}/100).`,
        };
      },
    };

    try {
      const execRes = await CombinedExecutor.runPlan({
        tasks: activeTasks,
        ctx,
        runners,
        concurrencyLimit: 2,
        onNodeUpdate,
      });

      // Evaluate final Conditions A-F snapshot
      ConditionalExecutor.evaluateConditions(ctx);

      if (execRes.haltedEarly && execRes.haltStatus === 'AWAITING_CLARIFICATION' && ctx.clarificationRequest) {
        return await WorkflowManager.pauseForClarification({
          analysisId,
          workflowId,
          stages,
          ctx,
          clarificationRequest: ctx.clarificationRequest,
          workflowStartMs,
        });
      }

      if (execRes.haltedEarly && execRes.haltStatus === 'AWAITING_AUTH') {
        const analysis = (await db.findById('analyses', analysisId))!;
        const workflow = (await db.updateById('workflows', workflowId, {
          orchestrationNodes: [...ctx.nodes],
          conditionalTraces: ctx.conditionalTraces,
          metrics: WorkflowManager.computeMetrics(ctx.nodes, workflowStartMs),
        }))!;
        return { analysis, workflow };
      }

      if (execRes.haltedEarly && execRes.haltStatus === 'FAILED') {
        const failOut = execRes.outputs.find((o) => o.status === 'FAILED');
        const failMsg = failOut?.errorDetails || ctx.chunkErrors.join(' | ') || 'Orchestration halted due to stage failure.';
        await WorkflowManager.markDownstreamSkipped(
          workflowId,
          stages,
          ctx,
          ctx.completedChunks === 0 ? 'LLM_PROCESSING' : 'MODEL_SELECTION',
          failMsg,
          workflowStartMs
        );
        const analysis = (await db.updateById('analyses', analysisId, {
          status: 'FAILED',
          errorMessage: failMsg,
          chunkProgress: {
            totalChunks: document.chunks.length,
            completedChunks: ctx.completedChunks,
            failedChunks: ctx.failedChunks,
            remainingChunks: document.chunks.length - ctx.completedChunks,
            partialStatus: 'FAILED',
          },
        }))!;
        const workflow = (await db.findById('workflows', workflowId))!;
        return { analysis, workflow };
      }

      // Compute final token/cost metrics from recorded executions for this analysis
      const analysisExecs = await db.findAll('executions', (e) => e.analysisId === analysisId);
      const totalTokens = analysisExecs.reduce((sum, e) => sum + (e.totalTokens ?? 0), 0);
      const totalCostUsd = Number(
        analysisExecs.reduce((sum, e) => sum + (e.estimatedCostUsd ?? 0), 0).toFixed(6)
      );

      const finalStatus = ctx.failedChunks > 0 ? 'PARTIAL' : 'COMPLETED';
      const baseMetrics = WorkflowManager.computeMetrics(ctx.nodes, workflowStartMs);

      const workflow = (await db.updateById('workflows', workflowId, {
        overallStatus: finalStatus === 'PARTIAL' ? 'PARTIAL' : 'COMPLETED',
        currentStage: 'FRONTEND_CONFIRMATION',
        stages: [...stages],
        orchestrationNodes: [...ctx.nodes],
        conditionalTraces: ctx.conditionalTraces,
        metrics: {
          ...baseMetrics,
          totalTokens: totalTokens || baseMetrics.totalTokens,
          estimatedCostUsd: totalCostUsd || baseMetrics.estimatedCostUsd,
        },
      }))!;

      const analysis = (await db.findById('analyses', analysisId))!;
      return { analysis, workflow };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected orchestration error';
      await db.updateById('workflows', workflowId, {
        overallStatus: 'FAILED',
        stages: [...stages],
        orchestrationNodes: [...ctx.nodes],
        conditionalTraces: ctx.conditionalTraces,
        metrics: WorkflowManager.computeMetrics(ctx.nodes, workflowStartMs),
      });
      const analysis = (await db.updateById('analyses', analysisId, {
        status: 'FAILED',
        errorMessage: msg,
      }))!;
      const workflow = (await db.findById('workflows', workflowId))!;
      return { analysis, workflow };
    }
  }
}

export { parseJsonSafe };

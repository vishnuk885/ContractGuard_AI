import { db } from '../../db/store.ts';
import {
  AIWorkflowRecord,
  ClarificationRequest,
  ConditionalRuleTrace,
  ContractAnalysisRecord,
  OrchestrationNodeRecord,
  WorkflowStageName,
  WorkflowStageRecord,
} from '../../../../shared/types.ts';
import { OrchestrationContext } from './WorkflowTypes.ts';

export const WORKFLOW_STAGES: Array<{ stage: WorkflowStageName; deps: WorkflowStageName[] }> = [
  { stage: 'USER_INPUT', deps: [] },
  { stage: 'PREPROCESSING', deps: ['USER_INPUT'] },
  { stage: 'MODEL_SELECTION', deps: ['PREPROCESSING'] },
  { stage: 'PROMPT_ENGINEERING', deps: ['MODEL_SELECTION'] },
  { stage: 'LLM_PROCESSING', deps: ['PROMPT_ENGINEERING'] },
  { stage: 'STRUCTURED_OUTPUT', deps: ['LLM_PROCESSING'] },
  { stage: 'SCHEMA_VALIDATION', deps: ['STRUCTURED_OUTPUT'] },
  { stage: 'MULTI_MODEL_VERIFICATION', deps: ['SCHEMA_VALIDATION'] },
  { stage: 'BUSINESS_RULES', deps: ['MULTI_MODEL_VERIFICATION'] },
  { stage: 'AUTHORIZATION', deps: ['BUSINESS_RULES'] },
  { stage: 'DATABASE_ACTION', deps: ['AUTHORIZATION'] },
  { stage: 'AUDIT_LOG', deps: ['DATABASE_ACTION'] },
  { stage: 'FRONTEND_CONFIRMATION', deps: ['AUDIT_LOG'] },
];

export function createInitialStages(): WorkflowStageRecord[] {
  return WORKFLOW_STAGES.map((def, idx) => ({
    stepNumber: idx + 1,
    taskId: `task_${idx + 1}_${def.stage.toLowerCase()}`,
    stage: def.stage,
    dependencies: def.deps,
    executionType: 'sequential',
    status: 'PENDING',
    provider: null,
    model: null,
    startTime: null,
    endTime: null,
    durationMs: null,
    retryCount: 0,
    validationStatus: 'PENDING',
  }));
}

export class WorkflowManager {
  static computeMetrics(
    nodes: OrchestrationNodeRecord[],
    workflowStartMs: number
  ): NonNullable<AIWorkflowRecord['metrics']> {
    const completedNodes = nodes.filter(
      (n) => n.status === 'COMPLETED' || n.status === 'SKIPPED'
    ).length;
    const totalTokens = nodes.reduce((sum, n) => sum + (n.tokensUsed ?? 0), 0);
    const estimatedCostUsd = Number(
      nodes.reduce((sum, n) => sum + (n.estimatedCostUsd ?? 0), 0).toFixed(6)
    );
    return {
      totalDurationMs: Math.max(1, Date.now() - workflowStartMs),
      totalTokens,
      estimatedCostUsd,
      completedNodes,
      totalNodes: nodes.length,
    };
  }

  static async updateClassicStage(
    workflowId: string,
    stages: WorkflowStageRecord[],
    stageName: WorkflowStageName,
    patch: Partial<WorkflowStageRecord>,
    currentStage?: WorkflowStageName
  ): Promise<void> {
    const target = stages.find((s) => s.stage === stageName);
    if (target) {
      Object.assign(target, patch);
    }
    await db.updateById('workflows', workflowId, {
      currentStage: currentStage || stageName,
      stages: [...stages],
    });
  }

  static async syncNodes(
    workflowId: string,
    ctx: OrchestrationContext,
    workflowStartMs: number,
    conditionalTraces?: ConditionalRuleTrace[]
  ): Promise<void> {
    const metrics = this.computeMetrics(ctx.nodes, workflowStartMs);
    await db.updateById('workflows', workflowId, {
      orchestrationNodes: [...ctx.nodes],
      metrics,
      ...(conditionalTraces ? { conditionalTraces } : {}),
    });
  }

  static async pauseForClarification(params: {
    analysisId: string;
    workflowId: string;
    stages: WorkflowStageRecord[];
    ctx: OrchestrationContext;
    clarificationRequest: ClarificationRequest;
    workflowStartMs: number;
  }): Promise<{ analysis: ContractAnalysisRecord; workflow: AIWorkflowRecord }> {
    const { analysisId, workflowId, stages, ctx, clarificationRequest, workflowStartMs } = params;
    const metrics = this.computeMetrics(ctx.nodes, workflowStartMs);

    const gateNode = ctx.nodes.find((n) => n.stageId === 'clarification_gate');
    if (gateNode) {
      gateNode.status = 'AWAITING_CLARIFICATION';
      gateNode.validationStatus = 'PENDING';
      gateNode.outputSummary = clarificationRequest.reason;
    }

    const analysis = (await db.updateById('analyses', analysisId, {
      status: 'AWAITING_CLARIFICATION',
      primaryProvider: ctx.primaryProvider,
      primaryModel: ctx.primaryModel,
      clarificationRequest,
      errorMessage: null,
    }))!;

    const workflow = (await db.updateById('workflows', workflowId, {
      overallStatus: 'AWAITING_CLARIFICATION',
      currentStage: 'PREPROCESSING',
      stages: [...stages],
      orchestrationNodes: [...ctx.nodes],
      conditionalTraces: ctx.conditionalTraces,
      clarificationRequest,
      metrics,
    }))!;

    return { analysis, workflow };
  }

  static async markDownstreamSkipped(
    workflowId: string,
    stages: WorkflowStageRecord[],
    ctx: OrchestrationContext,
    fromClassicStage: WorkflowStageName,
    reason: string,
    workflowStartMs: number
  ): Promise<void> {
    const idx = stages.findIndex((s) => s.stage === fromClassicStage);
    if (idx >= 0) {
      for (let i = idx + 1; i < stages.length; i++) {
        if (stages[i].status === 'PENDING') {
          stages[i].status = 'SKIPPED';
          stages[i].validationStatus = 'FAILED';
          stages[i].details = reason;
        }
      }
    }
    for (const node of ctx.nodes) {
      if (node.status === 'PENDING') {
        node.status = 'SKIPPED';
        node.validationStatus = 'FAILED';
        node.errorDetails = reason;
      }
    }
    await db.updateById('workflows', workflowId, {
      overallStatus: 'FAILED',
      currentStage: fromClassicStage,
      stages: [...stages],
      orchestrationNodes: [...ctx.nodes],
      conditionalTraces: ctx.conditionalTraces,
      metrics: this.computeMetrics(ctx.nodes, workflowStartMs),
    });
  }
}

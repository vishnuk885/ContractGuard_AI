import {
  DocumentRecord,
  ExecutionType,
  ModelMetadata,
  OrchestrationNodeRecord,
  RoutingPolicy,
  SelectionMode,
} from '../../../../shared/types.ts';
import { ModelRouter, RoutingSelection } from '../routing/ModelRouter.ts';
import { TaskDecomposer } from './TaskDecomposer.ts';
import { DecomposedTask, WorkflowPlan } from './WorkflowTypes.ts';

export class WorkflowPlanner {
  static createPlan(params: {
    workflowId: string;
    analysisId: string;
    document: DocumentRecord;
    routingPolicy: RoutingPolicy;
    executionPattern?: ExecutionType;
  }): { plan: WorkflowPlan; initialNodes: OrchestrationNodeRecord[] } {
    const executionPattern: ExecutionType = params.executionPattern ?? 'combined';
    const tasks = TaskDecomposer.decompose({
      document: params.document,
      routingPolicy: params.routingPolicy,
      executionPattern,
    });

    const plan: WorkflowPlan = {
      workflowId: params.workflowId,
      analysisId: params.analysisId,
      documentId: params.document.id,
      executionPattern,
      tasks,
      createdAt: new Date().toISOString(),
    };

    const initialNodes: OrchestrationNodeRecord[] = tasks.map((t) => ({
      stageId: t.stageId,
      stageType: t.stageType,
      label: t.label,
      executionType: t.executionType,
      parallelGroup: t.parallelGroup ?? null,
      dependencies: t.dependencies,
      conditionalRule: t.conditionalRule ?? null,
      status: 'PENDING',
      selectedProvider: null,
      selectedModel: null,
      validationStatus: 'PENDING',
      retryCount: 0,
      timeoutMs: t.timeoutMs,
    }));

    return { plan, initialNodes };
  }

  static selectModelForTask(params: {
    task: DecomposedTask;
    routing: RoutingSelection;
    models: ModelMetadata[];
    routingPolicy: RoutingPolicy;
    selectionMode: SelectionMode;
  }): { provider: ModelMetadata['provider'] | null; model: string | null } {
    const { task, routing, models, routingPolicy } = params;

    if (task.requiredModelRole === 'DETERMINISTIC') {
      return { provider: null, model: 'deterministic-engine' };
    }

    if (task.requiredModelRole === 'VERIFIER') {
      return {
        provider: routing.verifier?.provider ?? null,
        model: routing.verifier?.modelId ?? null,
      };
    }

    if (task.requiredModelRole === 'ADJUDICATOR') {
      return {
        provider: routing.adjudicator?.provider ?? null,
        model: routing.adjudicator?.modelId ?? null,
      };
    }

    if (task.requiredModelRole === 'LIGHTWEIGHT') {
      // Under privacy_optimized, stay strictly on local/privacy-selected primary
      if (routingPolicy === 'privacy_optimized' && routing.primary) {
        return {
          provider: routing.primary.provider,
          model: routing.primary.modelId,
        };
      }
      const fastRouting = ModelRouter.selectModels({
        models,
        policy: 'cost_optimized',
        mode: 'auto',
        estimatedInputTokens: 800,
      });
      const chosen = fastRouting.primary || routing.primary;
      return {
        provider: chosen?.provider ?? null,
        model: chosen?.modelId ?? null,
      };
    }

    return {
      provider: routing.primary?.provider ?? null,
      model: routing.primary?.modelId ?? null,
    };
  }
}

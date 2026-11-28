import {
  AIWorkflowRecord,
  ContractAnalysisRecord,
  DocumentRecord,
  ExecutionType,
  ProviderId,
  RoutingPolicy,
  SelectionMode,
  UserDTO,
} from '../../../../shared/types.ts';
import { OrchestrationEngine } from './OrchestrationEngine.ts';

export class ContractOrchestrator {
  static async runAnalysis(params: {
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
  }): Promise<{ analysis: ContractAnalysisRecord; workflow: AIWorkflowRecord }> {
    return OrchestrationEngine.startAnalysis(params);
  }

  static async resumeAfterClarification(params: {
    user: UserDTO;
    analysisId: string;
    answers: Record<string, string>;
    proceedAnyway?: boolean;
    ipAddress?: string;
  }): Promise<{ analysis: ContractAnalysisRecord; workflow: AIWorkflowRecord }> {
    return OrchestrationEngine.resumeAfterClarification(params);
  }
}

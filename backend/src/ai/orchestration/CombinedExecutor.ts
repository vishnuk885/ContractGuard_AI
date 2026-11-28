import { OrchestrationNodeRecord } from '../../../../shared/types.ts';
import { ParallelExecutor } from './ParallelExecutor.ts';
import { SequentialExecutor } from './SequentialExecutor.ts';
import {
  DecomposedTask,
  OrchestrationContext,
  StageExecutionOutput,
  StageRunnerFn,
} from './WorkflowTypes.ts';

export class CombinedExecutor {
  /**
   * Executes a WorkflowPlan mixing sequential stages, parallel fan-out groups,
   * and conditional stages while preserving dependency order and live node telemetry.
   */
  static async runPlan(params: {
    tasks: DecomposedTask[];
    ctx: OrchestrationContext;
    runners: Record<string, StageRunnerFn>;
    concurrencyLimit?: number;
    onNodeUpdate?: (node: OrchestrationNodeRecord) => Promise<void> | void;
  }): Promise<{
    outputs: StageExecutionOutput[];
    haltedEarly: boolean;
    haltStatus?: 'FAILED' | 'AWAITING_CLARIFICATION' | 'AWAITING_AUTH';
  }> {
    const { tasks, ctx, runners, concurrencyLimit = 3, onNodeUpdate } = params;
    const outputs: StageExecutionOutput[] = [];
    const executed = new Set<string>();

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (executed.has(task.stageId)) continue;

      if (task.executionType === 'parallel' && task.parallelGroup) {
        const groupName = task.parallelGroup;
        const groupTasks = tasks.filter(
          (t) => t.executionType === 'parallel' && t.parallelGroup === groupName && !executed.has(t.stageId)
        );
        groupTasks.forEach((t) => executed.add(t.stageId));

        const parallelRes = await ParallelExecutor.run({
          tasks: groupTasks,
          ctx,
          runners,
          concurrencyLimit,
          onNodeUpdate,
        });
        outputs.push(...parallelRes.results);

        // If ALL parallel branches failed, halt pipeline safely
        if (parallelRes.succeededCount === 0 && groupTasks.length > 0) {
          return { outputs, haltedEarly: true, haltStatus: 'FAILED' };
        }
        continue;
      }

      executed.add(task.stageId);
      const seqOut = await SequentialExecutor.run({
        tasks: [task],
        ctx,
        runners,
        onNodeUpdate,
        stopOnFailure: true,
      });
      outputs.push(...seqOut);

      const last = seqOut[seqOut.length - 1];
      if (last && (last.status === 'FAILED' || last.status === 'AWAITING_CLARIFICATION' || last.status === 'AWAITING_AUTH')) {
        return {
          outputs,
          haltedEarly: true,
          haltStatus: last.status,
        };
      }
    }

    return { outputs, haltedEarly: false };
  }
}

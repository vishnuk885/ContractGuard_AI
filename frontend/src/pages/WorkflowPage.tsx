import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  GitBranch,
  HelpCircle,
  Layers,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  AIWorkflowRecord,
  ClarificationRequest,
  ContractAnalysisRecord,
  OrchestrationNodeRecord,
} from '../../../shared/types.ts';
import { EmptyState, TableSkeleton, useToast } from '../components/UIPrimitives.tsx';
import { WorkflowVisualDAG } from '../components/workflow/WorkflowVisualDAG.tsx';
import { ApiError, apiRequest } from '../services/api.ts';

export function WorkflowPage() {
  const { analysisId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(analysisId || '');
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [submittingClarification, setSubmittingClarification] = useState(false);
  const [clarifyAnswers, setClarifyAnswers] = useState<Record<string, string>>({});

  const { data: listData, isLoading: listLoading } = useQuery({
    queryKey: ['analyses-list'],
    queryFn: () =>
      apiRequest<{ analyses: Array<ContractAnalysisRecord & { documentName: string }> }>('/analysis'),
  });

  useEffect(() => {
    if (analysisId) {
      setSelectedAnalysisId(analysisId);
    } else if (!selectedAnalysisId && listData?.analyses.length) {
      setSelectedAnalysisId(listData.analyses[0].id);
    }
  }, [analysisId, listData, selectedAnalysisId]);

  const { data: wfData, refetch } = useQuery({
    queryKey: ['workflow', selectedAnalysisId],
    enabled: Boolean(selectedAnalysisId),
    refetchInterval: (query) => {
      const status = query.state.data?.workflow?.overallStatus;
      return status === 'RUNNING' ? 1500 : false;
    },
    queryFn: () =>
      apiRequest<{
        workflow: AIWorkflowRecord;
        analysisStatus: string;
        clarificationRequest?: ClarificationRequest | null;
      }>(`/analysis/${selectedAnalysisId}/workflow`),
  });

  const wf = wfData?.workflow;
  const nodes: OrchestrationNodeRecord[] = wf?.orchestrationNodes || [];
  const activeNode =
    nodes.find((n) => n.stageId === selectedStageId) ||
    nodes.find((n) => n.status === 'AWAITING_CLARIFICATION' || n.status === 'FAILED') ||
    nodes[0] ||
    null;

  useEffect(() => {
    if (nodes.length > 0 && !selectedStageId) {
      const interesting =
        nodes.find((n) => n.status === 'AWAITING_CLARIFICATION' || n.status === 'FAILED') || nodes[0];
      setSelectedStageId(interesting.stageId);
    }
  }, [wf?.id]);

  const handleRetry = async (authorizeBudget = false) => {
    if (!selectedAnalysisId) return;
    setRetrying(true);
    try {
      const res = await apiRequest<{ analysis: ContractAnalysisRecord }>(
        `/analysis/${selectedAnalysisId}/retry`,
        {
          method: 'POST',
          body: JSON.stringify({ budgetAuthorized: authorizeBudget }),
        }
      );
      pushToast('info', `Pipeline run finished with status ${res.analysis.status}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['analyses-list'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      navigate(`/workflow/${res.analysis.id}`);
      await refetch();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402 && err.data?.analysis?.id) {
        pushToast('info', 'Monthly budget threshold reached. Authorize run to continue.');
        navigate(`/workflow/${err.data.analysis.id}`);
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Retry failed');
      }
    } finally {
      setRetrying(false);
    }
  };

  const handleSubmitClarification = async (proceedAnyway = false) => {
    if (!selectedAnalysisId) return;
    setSubmittingClarification(true);
    try {
      const res = await apiRequest<{ analysis: ContractAnalysisRecord }>(
        `/analysis/${selectedAnalysisId}/clarify`,
        {
          method: 'POST',
          body: JSON.stringify({
            answers: clarifyAnswers,
            proceedAnyway,
          }),
        }
      );
      pushToast('success', `Clarification applied. Analysis status: ${res.analysis.status}`);
      setClarifyAnswers({});
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['analyses-list'] }),
        queryClient.invalidateQueries({ queryKey: ['analysis-detail', selectedAnalysisId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['review-queue'] }),
      ]);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Clarification submission failed');
    } finally {
      setSubmittingClarification(false);
    }
  };

  if (listLoading) return <TableSkeleton rows={6} />;

  if (!listData?.analyses.length) {
    return (
      <EmptyState
        icon={GitBranch}
        title="No workflow executions yet"
        description="Run a contract analysis to inspect the multi-stage visual DAG, parallel branches, and execution telemetry."
        actionLabel="Upload Contract"
        onAction={() => navigate('/upload')}
      />
    );
  }

  const clarification = wfData?.clarificationRequest ?? wf?.clarificationRequest;
  const metrics = wf?.metrics;

  return (
    <div className="space-y-6">
      {/* Header & Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-5 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-xl font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
              AI Orchestration &amp; Live Workflow Monitor
            </h1>
            <p className="text-xs text-[#5A6786] dark:text-[#96A7CC] mt-0.5">
              Inspect sequential, parallel fan-out, and conditional execution nodes, model routing, and clarification gates.
            </p>
          </div>
          <select
            value={selectedAnalysisId}
            onChange={(e) => {
              setSelectedStageId(null);
              setSelectedAnalysisId(e.target.value);
              navigate(`/workflow/${e.target.value}`);
            }}
            aria-label="Workflow Run"
            className="px-3 py-2 text-xs sm:text-sm rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD] focus:outline-none focus:border-[#246BFD]"
          >
            {listData.analyses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.documentName} · {a.status} · {new Date(a.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {wfData?.analysisStatus === 'AWAITING_BUDGET_AUTHORIZATION' && (
            <button
              type="button"
              onClick={() => handleRetry(true)}
              disabled={retrying}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white whitespace-nowrap transition-colors shadow-xs"
            >
              Authorize Budget &amp; Run
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`/analysis/${selectedAnalysisId}`)}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#070B1E] hover:bg-[#F5F7FC] dark:hover:bg-[#15204B] text-[#0B1230] dark:text-[#F1F5FD] whitespace-nowrap"
          >
            Open Analysis
          </button>
          <button
            type="button"
            onClick={() => handleRetry(false)}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] hover:bg-[#EDF1FA] dark:bg-[#070B1E] dark:hover:bg-[#15204B] text-[#0B1230] dark:text-[#F1F5FD] whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#246BFD] dark:text-[#19D5E8] ${retrying ? 'animate-spin' : ''}`} />
            <span>{retrying ? 'Retrying...' : 'Re-run Pipeline'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Clarification Gate Form (Condition A) */}
      {wfData?.analysisStatus === 'AWAITING_CLARIFICATION' && clarification && (
        <div className="rounded-xl border border-[#F97316]/45 bg-[#F97316]/8 dark:bg-[#F97316]/12 p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="w-5 h-5 text-[#F97316] dark:text-[#FB923C] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
                  Clarification Required (Condition A — Incomplete or Ambiguous Contract)
                </h2>
                <p className="text-xs text-[#5A6786] dark:text-[#96A7CC] mt-0.5">
                  {clarification.reason}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-[#F97316] dark:text-[#FB923C]">
              STATUS: AWAITING CLARIFICATION
            </span>
          </div>

          <div className="space-y-3">
            {clarification.questions.map((q) => (
              <div key={q.questionId} className="space-y-1">
                <label className="block text-xs font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                  {q.prompt} {q.required && <span className="text-[#E5484D]">*</span>}
                </label>
                <p className="text-[11px] text-[#5A6786] dark:text-[#96A7CC]">{q.reason}</p>
                <input
                  type="text"
                  value={clarifyAnswers[q.questionId] || ''}
                  onChange={(e) =>
                    setClarifyAnswers((prev) => ({ ...prev, [q.questionId]: e.target.value }))
                  }
                  placeholder="Provide missing contract context or intended terms..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD] focus:outline-none focus:border-[#246BFD]"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={submittingClarification}
              onClick={() => handleSubmitClarification(false)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#246BFD] to-[#19D5E8] text-white hover:brightness-105 disabled:opacity-50"
            >
              {submittingClarification ? 'Resuming Pipeline...' : 'Submit Clarification & Resume'}
            </button>
            <button
              type="button"
              disabled={submittingClarification}
              onClick={() => handleSubmitClarification(true)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] text-[#0B1230] dark:text-[#F1F5FD] hover:bg-[#F5F7FC] disabled:opacity-50"
            >
              Analyze Anyway as Incomplete Draft
            </button>
          </div>
        </div>
      )}

      {/* Telemetry & Routing Summary Strip */}
      {wf && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-4">
            <div className="text-xs text-[#5A6786] dark:text-[#96A7CC] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#246BFD]" />
              <span>Overall Status</span>
            </div>
            <div className="mt-1 text-base font-bold font-mono text-[#0B1230] dark:text-[#F1F5FD]">
              {wf.overallStatus}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-4">
            <div className="text-xs text-[#5A6786] dark:text-[#96A7CC] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#7957FF]" />
              <span>Execution Pattern</span>
            </div>
            <div className="mt-1 text-base font-bold font-mono uppercase text-[#0B1230] dark:text-[#F1F5FD]">
              {wf.executionPattern || 'combined'}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-4">
            <div className="text-xs text-[#5A6786] dark:text-[#96A7CC]">Nodes Completed</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#13A878] dark:text-[#34D399]">
              {metrics ? `${metrics.completedNodes}/${metrics.totalNodes}` : `${wf.stages.filter((s) => s.status === 'COMPLETED').length}/${wf.stages.length}`}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-4">
            <div className="text-xs text-[#5A6786] dark:text-[#96A7CC]">Total Tokens</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1230] dark:text-[#F1F5FD]">
              {metrics ? metrics.totalTokens.toLocaleString() : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-4">
            <div className="text-xs text-[#5A6786] dark:text-[#96A7CC]">Elapsed / Est. Cost</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1230] dark:text-[#F1F5FD]">
              {metrics ? `${metrics.totalDurationMs}ms · $${metrics.estimatedCostUsd.toFixed(4)}` : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Visual DAG + Stage Inspector */}
      {nodes.length > 0 && (
        <div className="space-y-6">
          <WorkflowVisualDAG
            nodes={nodes}
            selectedStageId={activeNode?.stageId ?? null}
            onSelectNode={(n) => setSelectedStageId(n.stageId)}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Stage Inspector */}
            <div className="lg:col-span-7 rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F4] dark:border-[#1E2A4A] pb-3">
                <div>
                  <div className="text-xs font-mono text-[#246BFD] dark:text-[#19D5E8]">
                    STAGE INSPECTOR · {activeNode?.stageType}
                  </div>
                  <h3 className="text-base font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
                    {activeNode?.label || 'Select a DAG node'}
                  </h3>
                </div>
                {activeNode && (
                  <span className="text-xs font-mono font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                    {activeNode.status}
                  </span>
                )}
              </div>

              {activeNode && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A]">
                      <div className="text-[#5A6786] dark:text-[#96A7CC]">Execution Mode</div>
                      <div className="font-mono font-semibold mt-0.5 text-[#0B1230] dark:text-[#F1F5FD]">
                        {activeNode.executionType}
                        {activeNode.parallelGroup ? ` (${activeNode.parallelGroup})` : ''}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A]">
                      <div className="text-[#5A6786] dark:text-[#96A7CC]">Assigned Model</div>
                      <div className="font-mono font-semibold mt-0.5 truncate text-[#0B1230] dark:text-[#F1F5FD]">
                        {activeNode.selectedProvider
                          ? `${activeNode.selectedProvider}:${activeNode.selectedModel}`
                          : activeNode.selectedModel || 'Deterministic Engine'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A]">
                      <div className="text-[#5A6786] dark:text-[#96A7CC]">Validation &amp; Retries</div>
                      <div className="font-mono font-semibold mt-0.5 tabular-nums text-[#0B1230] dark:text-[#F1F5FD]">
                        {activeNode.validationStatus} · {activeNode.retryCount} retry
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A] space-y-1.5">
                    <div className="font-semibold text-[#0B1230] dark:text-[#F1F5FD]">Dependencies</div>
                    <div className="font-mono text-[#5A6786] dark:text-[#96A7CC]">
                      {activeNode.dependencies.length > 0 ? activeNode.dependencies.join(' -> ') : 'Root intake node'}
                    </div>
                  </div>

                  {activeNode.inputSummary && (
                    <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A] space-y-1">
                      <div className="font-semibold text-[#0B1230] dark:text-[#F1F5FD]">Scoped Context Input</div>
                      <p className="text-[#5A6786] dark:text-[#96A7CC]">{activeNode.inputSummary}</p>
                    </div>
                  )}

                  {activeNode.outputSummary && (
                    <div className="p-3 rounded-lg bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A] space-y-1">
                      <div className="font-semibold text-[#0B1230] dark:text-[#F1F5FD]">Stage Output Summary</div>
                      <p className="text-[#5A6786] dark:text-[#96A7CC]">{activeNode.outputSummary}</p>
                    </div>
                  )}

                  {activeNode.errorDetails && (
                    <div className="p-3 rounded-lg border border-[#E5484D]/40 bg-[#E5484D]/10 text-[#E5484D] dark:text-[#F87171]">
                      <div className="font-semibold">Failure / Skip Reason</div>
                      <p className="mt-0.5">{activeNode.errorDetails}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Conditional Rules Trace A-F */}
            <div className="lg:col-span-5 rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2 border-b border-[#E2E8F4] dark:border-[#1E2A4A] pb-3">
                <ShieldCheck className="w-4 h-4 text-[#13A878] dark:text-[#2DD4BF]" />
                <h3 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
                  Conditional Branch Rules (A–F)
                </h3>
              </div>

              {!wf?.conditionalTraces?.length ? (
                <p className="text-xs text-[#5A6786] dark:text-[#96A7CC]">
                  Conditional rule evaluation trace will appear once the workflow reaches branching gates.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {wf.conditionalTraces.map((tr) => (
                    <div
                      key={tr.ruleCode}
                      className="p-3 rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                          {tr.ruleCode.replace('_', ' ')} · {tr.ruleName}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            tr.triggered
                              ? 'text-[#F97316] dark:text-[#FB923C]'
                              : 'text-[#5A6786] dark:text-[#96A7CC]'
                          }`}
                        >
                          {tr.triggered ? 'TRIGGERED' : 'CLEAR'}
                        </span>
                      </div>
                      <p className="text-[#5A6786] dark:text-[#96A7CC]">{tr.reason}</p>
                      <div className="font-mono text-[11px] text-[#246BFD] dark:text-[#19D5E8]">
                        {tr.actionTaken}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {wf?.routingDecision && (
        <div className="rounded-xl border border-[#246BFD]/30 dark:border-[#246BFD]/40 bg-white dark:bg-[#0F1738] p-5 space-y-2 shadow-xs">
          <div className="text-xs font-semibold text-[#246BFD] dark:text-[#19D5E8]">
            Routing Decision Record ({wf.routingDecision.routingPolicyVersion})
          </div>
          <p className="text-sm font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
            {wf.routingDecision.selectionReason}
          </p>
          <div className="text-xs font-mono text-[#5A6786] dark:text-[#96A7CC] flex flex-wrap gap-5 tabular-nums">
            <span>Est. Tokens: {wf.routingDecision.estimatedTokens.toLocaleString()}</span>
            <span>
              Est. Cost:{' '}
              {wf.routingDecision.estimatedCostUsd !== null
                ? `$${wf.routingDecision.estimatedCostUsd.toFixed(6)}`
                : 'Unknown pricing'}
            </span>
            <span>Rejected Alternatives: {wf.routingDecision.rejectedAlternatives.length}</span>
          </div>
        </div>
      )}

      {/* Classic 13-Stage Execution Trace */}
      {wf && (
        <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-[#E2E8F4] dark:border-[#1E2A4A] flex items-center justify-between">
            <h2 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
              13-Stage Compliance Audit Trail
            </h2>
            <span
              className={`text-xs font-mono font-semibold ${
                wf.overallStatus === 'COMPLETED'
                  ? 'text-[#13A878] dark:text-[#34D399]'
                  : wf.overallStatus === 'FAILED'
                    ? 'text-[#E5484D] dark:text-[#F87171]'
                    : 'text-[#246BFD] dark:text-[#19D5E8]'
              }`}
            >
              Overall: {wf.overallStatus}
            </span>
          </div>

          <div className="divide-y divide-[#E2E8F4] dark:divide-[#1E2A4A]">
            {wf.stages.map((st) => (
              <div
                key={st.taskId}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F5F7FC]/60 dark:hover:bg-[#15204B]/40 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {st.status === 'COMPLETED' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#13A878] dark:text-[#34D399]" />
                    ) : st.status === 'FAILED' || st.status === 'AWAITING_AUTH' ? (
                      <AlertCircle className="w-4 h-4 text-[#E5484D] dark:text-[#F87171]" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#246BFD] dark:text-[#19D5E8]" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                      <span className="font-mono text-[#246BFD] dark:text-[#19D5E8] mr-1.5">
                        {String(st.stepNumber).padStart(2, '0')}.
                      </span>
                      {st.stage.replace(/_/g, ' ')}
                    </div>
                    {st.details && (
                      <p className="text-xs text-[#5A6786] dark:text-[#96A7CC] mt-0.5">{st.details}</p>
                    )}
                    {st.errorDetails && (
                      <p className="text-xs text-[#E5484D] dark:text-[#F87171] mt-1">{st.errorDetails}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-[#5A6786] dark:text-[#96A7CC] shrink-0 tabular-nums">
                  {st.provider && (
                    <span className="text-[#7957FF] dark:text-[#A78BFA]">
                      {st.provider}:{st.model}
                    </span>
                  )}
                  <span>Validation: {st.validationStatus}</span>
                  <span>{st.durationMs !== null && st.durationMs !== undefined ? `${st.durationMs}ms` : '—'}</span>
                  <span
                    className={`font-semibold ${
                      st.status === 'COMPLETED'
                        ? 'text-[#13A878] dark:text-[#34D399]'
                        : st.status === 'FAILED' || st.status === 'AWAITING_AUTH'
                          ? 'text-[#E5484D] dark:text-[#F87171]'
                          : 'text-[#0B1230] dark:text-[#F1F5FD]'
                    }`}
                  >
                    {st.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

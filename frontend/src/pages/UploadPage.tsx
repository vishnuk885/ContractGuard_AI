import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { getLegalDocumentTypeLabel } from '../../../shared/legalDocumentTypes.ts';
import {
  ContractCategory,
  ModelMetadata,
  ProviderId,
  RoutingPolicy,
  SelectionMode,
} from '../../../shared/types.ts';
import { DocumentTypeSearchSelect } from '../components/DocumentTypeSearchSelect.tsx';
import { ConfirmDialog, TableSkeleton, useToast } from '../components/UIPrimitives.tsx';
import { ApiError, apiRequest, uploadFileWithProgress } from '../services/api.ts';

interface DocumentSummary {
  id: string;
  originalName: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
  category: ContractCategory;
  pageCount: number;
  wordCount: number;
  chunks: Array<unknown>;
  status: string;
  createdAt: string;
}

interface QueuedFileItem {
  localId: string;
  file: File;
  status: 'READY' | 'UPLOADING' | 'UPLOADED' | 'FAILED' | 'CANCELLED';
  progress: number;
  error?: string;
  uploadedDoc?: DocumentSummary;
}

function UploadIllustration() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <defs>
        <linearGradient id="cg-up-grad" x1="16" y1="8" x2="72" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#246BFD" />
          <stop offset="60%" stopColor="#19D5E8" />
          <stop offset="100%" stopColor="#13C7A5" />
        </linearGradient>
      </defs>
      <rect x="14" y="14" width="38" height="48" rx="6" fill="#246BFD" fillOpacity="0.09" stroke="#246BFD" strokeOpacity="0.3" strokeWidth="1.5" />
      <rect x="26" y="8" width="42" height="52" rx="7" fill="url(#cg-up-grad)" fillOpacity="0.14" stroke="#246BFD" strokeWidth="1.75" />
      <path d="M35 23H57M35 30H53M35 37H48" stroke="#246BFD" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.55" />
      <circle cx="63" cy="50" r="14" fill="url(#cg-up-grad)" />
      <path d="M63 55V44M63 44L58.5 48.5M63 44L67.5 48.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function UploadPage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());

  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [category, setCategory] = useState<ContractCategory>('MSA');
  const [routingPolicy, setRoutingPolicy] = useState<RoutingPolicy>('balanced');
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('auto');
  const [manualModelKey, setManualModelKey] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [pipelineStep, setPipelineStep] = useState<number>(0);

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: () => apiRequest<{ documents: DocumentSummary[] }>('/documents'),
  });

  const { data: modelsData } = useQuery({
    queryKey: ['models'],
    queryFn: () => apiRequest<{ models: ModelMetadata[] }>('/models'),
  });

  const addFilesToQueue = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next: QueuedFileItem[] = [];
    for (const file of Array.from(files)) {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!ext || !['pdf', 'docx', 'txt'].includes(ext)) {
        pushToast('error', `${file.name}: Only PDF, DOCX, and TXT contracts are supported.`);
        continue;
      }
      if (file.size === 0) {
        pushToast('error', `${file.name}: Document is empty.`);
        continue;
      }
      if (file.size > 20 * 1024 * 1024) {
        pushToast('error', `${file.name}: Exceeds the 20 MB maximum upload limit.`);
        continue;
      }
      next.push({
        localId: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        status: 'READY',
        progress: 0,
      });
    }
    if (next.length > 0) {
      setQueue((prev) => [...prev, ...next]);
      setPipelineStep(0);
    }
  };

  const uploadSingleItem = async (item: QueuedFileItem): Promise<DocumentSummary | null> => {
    const controller = new AbortController();
    abortMapRef.current.set(item.localId, controller);

    setQueue((prev) =>
      prev.map((q) =>
        q.localId === item.localId ? { ...q, status: 'UPLOADING', progress: 8, error: undefined } : q
      )
    );
    setPipelineStep(1);

    try {
      const formData = new FormData();
      formData.append('file', item.file);
      formData.append('category', category);

      const res = await uploadFileWithProgress<{ document: DocumentSummary }>(
        '/documents/upload',
        formData,
        {
          signal: controller.signal,
          onProgress: (pct) => {
            setPipelineStep(pct < 50 ? 2 : pct < 90 ? 3 : 4);
            setQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q))
            );
          },
        }
      );

      setPipelineStep(5);
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: 'UPLOADED', progress: 100, uploadedDoc: res.document }
            : q
        )
      );
      pushToast('success', `Uploaded & indexed ${res.document.originalName} (${res.document.pageCount} pages)`);
      return res.document;
    } catch (err) {
      const isCancelled = err instanceof ApiError && err.data?.aborted;
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: isCancelled ? 'CANCELLED' : 'FAILED', error: msg }
            : q
        )
      );
      pushToast(isCancelled ? 'info' : 'error', `${item.file.name}: ${msg}`);
      return null;
    } finally {
      abortMapRef.current.delete(item.localId);
    }
  };

  const cancelItemUpload = (localId: string) => {
    abortMapRef.current.get(localId)?.abort();
  };

  const removeQueueItem = (localId: string) => {
    abortMapRef.current.get(localId)?.abort();
    setQueue((prev) => prev.filter((q) => q.localId !== localId));
  };

  const uploadAndOptionallyAnalyze = async (runAnalysisImmediately: boolean) => {
    const targets = queue.filter((q) => q.status === 'READY' || q.status === 'FAILED' || q.status === 'CANCELLED');
    if (targets.length === 0) return;

    setUploading(true);
    let lastUploaded: DocumentSummary | null = null;
    try {
      for (const item of targets) {
        const doc = await uploadSingleItem(item);
        if (doc) lastUploaded = doc;
      }
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });

      if (runAnalysisImmediately && lastUploaded) {
        await triggerAnalysis(lastUploaded.id);
      }
    } finally {
      setUploading(false);
    }
  };

  const triggerAnalysis = async (documentId: string, budgetAuthorized = false) => {
    setAnalyzingId(documentId);
    try {
      let manualPrimary: { provider: ProviderId; model: string } | undefined;
      if (selectionMode === 'manual' && manualModelKey) {
        const [provider, ...rest] = manualModelKey.split(':');
        manualPrimary = { provider: provider as ProviderId, model: rest.join(':') };
      }

      const res = await apiRequest<{ analysis: { id: string; status: string; errorMessage?: string } }>(
        '/analysis',
        {
          method: 'POST',
          body: JSON.stringify({
            documentId,
            routingPolicy,
            selectionMode,
            manualPrimary,
            budgetAuthorized,
          }),
        }
      );

      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['analyses-list'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });

      if (res.analysis.status === 'FAILED') {
        pushToast('error', res.analysis.errorMessage || 'Analysis failed. Inspect Workflow Trace for details.');
        navigate(`/workflow/${res.analysis.id}`);
      } else if (res.analysis.status === 'AWAITING_CLARIFICATION') {
        pushToast('info', 'Clarification requested before proceeding. Complete questions in Workflow Orchestration.');
        navigate(`/workflow/${res.analysis.id}`);
      } else {
        pushToast('success', `Analysis ${res.analysis.status.toLowerCase()}`);
        navigate(`/analysis/${res.analysis.id}`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 402 && err.data?.analysis?.id) {
        pushToast('info', 'Monthly budget threshold reached. Review workflow or authorize run.');
        navigate(`/workflow/${err.data.analysis.id}`);
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Analysis failed');
      }
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/documents/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirmed: true }),
      });
      pushToast('success', `Deleted ${deleteTarget.originalName}`);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Deletion failed');
    }
  };

  const configuredModels = (modelsData?.models || []).filter(
    (m) => m.configured && m.availability !== 'UNREACHABLE' && m.availability !== 'ERROR'
  );

  const pendingUploadCount = queue.filter(
    (q) => q.status === 'READY' || q.status === 'FAILED' || q.status === 'CANCELLED'
  ).length;

  const processingSteps = [
    'File Received',
    'File Validation',
    'Text Extraction',
    'Document Preprocessing',
    'Ready for Analysis',
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Dropzone & Queue */}
        <div className="lg:col-span-2 rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-6 space-y-5 shadow-xs">
          <div>
            <h2 className="text-xl font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
              Upload Contract Document
            </h2>
            <p className="mt-1 text-xs text-[#5A6786] dark:text-[#96A7CC]">
              Supports PDF, DOCX, and TXT up to 20 MB per document. Server validates file signatures, computes SHA-256 digest, and builds clause-aware chunks.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              addFilesToQueue(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer border-2 border-dashed rounded-xl p-8 text-center transition-all ${
              dragActive
                ? 'border-[#246BFD] bg-[#246BFD]/8 dark:border-[#19D5E8] dark:bg-[#19D5E8]/10'
                : 'border-[#D0DAEE] dark:border-[#1E2A4A] bg-[#F5F7FC]/60 dark:bg-[#070B1E]/50 hover:border-[#246BFD] dark:hover:border-[#19D5E8]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt"
              className="hidden"
              onChange={(e) => {
                addFilesToQueue(e.target.files);
                e.target.value = '';
              }}
            />
            <UploadIllustration />
            <div className="mt-3">
              <p className="text-sm font-semibold text-[#0B1230] dark:text-[#F1F5FD]">
                Drag and drop contract files here, or click to browse
              </p>
              <p className="text-xs text-[#5A6786] dark:text-[#96A7CC] mt-1">
                PDF · DOCX · TXT (Multiple files supported, max 20 MB each)
              </p>
            </div>
          </div>

          {/* Queued Files */}
          {queue.length > 0 && (
            <div className="space-y-2.5">
              {queue.map((item) => (
                <motion.div
                  key={item.localId}
                  initial={reduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3.5 rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC] dark:bg-[#070B1E] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[#0B1230] dark:text-[#F1F5FD] truncate">
                        {item.file.name}
                      </div>
                      <div className="text-[#5A6786] dark:text-[#96A7CC] tabular-nums">
                        {(item.file.size / 1024).toFixed(1)} KB · {item.status}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.status === 'UPLOADING' && (
                        <button
                          type="button"
                          onClick={() => cancelItemUpload(item.localId)}
                          className="px-2 py-1 rounded border border-[#E2E8F4] dark:border-[#1E2A4A] text-[#E5484D] hover:bg-white dark:hover:bg-[#0F1738]"
                        >
                          Cancel
                        </button>
                      )}
                      {item.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={() => uploadSingleItem(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E8F4] dark:border-[#1E2A4A] text-[#246BFD] dark:text-[#19D5E8] hover:bg-white dark:hover:bg-[#0F1738]"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                      {item.uploadedDoc && (
                        <button
                          type="button"
                          disabled={analyzingId === item.uploadedDoc.id}
                          onClick={() => triggerAnalysis(item.uploadedDoc!.id)}
                          className="px-2.5 py-1 rounded bg-gradient-to-r from-[#246BFD] to-[#19D5E8] text-white font-semibold"
                        >
                          {analyzingId === item.uploadedDoc.id ? 'Running...' : 'Analyze'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeQueueItem(item.localId)}
                        aria-label={`Remove ${item.file.name}`}
                        className="p-1 text-[#5A6786] hover:text-[#0B1230] dark:hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {(item.status === 'UPLOADING' || item.progress > 0) && (
                    <div className="h-1.5 w-full bg-[#E2E8F4] dark:bg-[#1E2A4A] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          item.status === 'FAILED'
                            ? 'bg-[#E5484D]'
                            : item.status === 'UPLOADED'
                              ? 'bg-[#13C7A5]'
                              : 'bg-gradient-to-r from-[#246BFD] to-[#19D5E8]'
                        }`}
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  )}

                  {item.error && (
                    <div className="flex items-start gap-1.5 text-xs text-[#E5484D] dark:text-[#F87171]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{item.error}</span>
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}

          {/* 5-Stage Processing Timeline */}
          <div className="pt-2 border-t border-[#E2E8F4] dark:border-[#1E2A4A]">
            <div className="text-[11px] font-semibold text-[#5A6786] dark:text-[#96A7CC] mb-2.5">
              Document Processing Pipeline
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              {processingSteps.map((step, i) => {
                const idx = i + 1;
                const completed = pipelineStep > idx || pipelineStep === 5;
                const active = pipelineStep === idx && uploading;
                return (
                  <div
                    key={step}
                    className={`p-2 rounded-lg border text-center transition-colors ${
                      completed
                        ? 'border-[#13C7A5]/45 bg-[#13C7A5]/10 text-[#13A878] dark:text-[#2DD4BF]'
                        : active
                          ? 'border-[#246BFD]/50 bg-[#246BFD]/10 text-[#246BFD] dark:text-[#19D5E8]'
                          : 'border-[#E2E8F4] dark:border-[#1E2A4A] text-[#5A6786] dark:text-[#96A7CC]'
                    }`}
                  >
                    <div className="flex items-center justify-center mb-1">
                      {completed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                    </div>
                    <div className="text-[11px] font-medium leading-tight">{step}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pendingUploadCount === 0 || uploading}
              onClick={() => uploadAndOptionallyAnalyze(true)}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-gradient-to-r from-[#246BFD] to-[#19D5E8] hover:brightness-105 disabled:opacity-50 text-white whitespace-nowrap shadow-xs transition-all"
            >
              {uploading ? 'Processing...' : 'Upload & Run AI Analysis'}
            </button>
            <button
              type="button"
              disabled={pendingUploadCount === 0 || uploading}
              onClick={() => uploadAndOptionallyAnalyze(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] text-[#0B1230] dark:text-[#F1F5FD] hover:bg-[#F5F7FC] dark:hover:bg-[#15204B] disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              Upload Only
            </button>
          </div>
        </div>

        {/* Configuration Panel */}
        <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] p-6 space-y-4 shadow-xs">
          <h3 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
            Analysis Configuration
          </h3>

          <div>
            <label className="block text-xs font-medium text-[#5A6786] dark:text-[#96A7CC] mb-1.5">
              Legal / Contract Document Type (Searchable)
            </label>
            <DocumentTypeSearchSelect value={category} onChange={(val) => setCategory(val)} />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A6786] dark:text-[#96A7CC] mb-1.5">
              Routing Policy
            </label>
            <select
              value={routingPolicy}
              onChange={(e) => setRoutingPolicy(e.target.value as RoutingPolicy)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD]"
            >
              <option value="balanced">Balanced (Quality & Cost)</option>
              <option value="accuracy_optimized">Accuracy Optimized</option>
              <option value="cost_optimized">Cost Optimized</option>
              <option value="privacy_optimized">Privacy Optimized (Self-Hosted Preferred)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A6786] dark:text-[#96A7CC] mb-1.5">
              Model Selection Mode
            </label>
            <div className="flex items-center gap-1 p-1 bg-[#F5F7FC] dark:bg-[#070B1E] border border-[#E2E8F4] dark:border-[#1E2A4A] rounded-lg">
              <button
                type="button"
                onClick={() => setSelectionMode('auto')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  selectionMode === 'auto'
                    ? 'bg-white dark:bg-[#0F1738] text-[#246BFD] dark:text-[#19D5E8] shadow-xs font-semibold'
                    : 'text-[#5A6786] dark:text-[#96A7CC]'
                }`}
              >
                Automatic Router
              </button>
              <button
                type="button"
                onClick={() => setSelectionMode('manual')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  selectionMode === 'manual'
                    ? 'bg-white dark:bg-[#0F1738] text-[#246BFD] dark:text-[#19D5E8] shadow-xs font-semibold'
                    : 'text-[#5A6786] dark:text-[#96A7CC]'
                }`}
              >
                Manual Model
              </button>
            </div>
          </div>

          {selectionMode === 'manual' && (
            <div>
              <label className="block text-xs font-medium text-[#5A6786] dark:text-[#96A7CC] mb-1.5">
                Primary Model
              </label>
              {configuredModels.length === 0 ? (
                <p className="text-xs text-[#C4820A] dark:text-[#FBBF24]">
                  No reachable AI providers are currently available in server Secrets.
                </p>
              ) : (
                <select
                  value={manualModelKey}
                  onChange={(e) => setManualModelKey(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#070B1E] text-[#0B1230] dark:text-[#F1F5FD]"
                >
                  <option value="">Select reachable model...</option>
                  {configuredModels.map((m) => (
                    <option key={`${m.provider}:${m.modelId}`} value={`${m.provider}:${m.modelId}`}>
                      {m.displayName} ({m.provider})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Upload History Table */}
      <div className="rounded-xl border border-[#E2E8F4] dark:border-[#1E2A4A] bg-white dark:bg-[#0F1738] overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-[#E2E8F4] dark:border-[#1E2A4A] flex items-center justify-between">
          <h3 className="text-sm font-display font-bold text-[#0B1230] dark:text-[#F1F5FD]">
            Document Repository & Upload History
          </h3>
          <span className="text-xs text-[#5A6786] dark:text-[#96A7CC] tabular-nums">
            {docsData?.documents.length || 0} document(s)
          </span>
        </div>

        {docsLoading ? (
          <TableSkeleton rows={4} />
        ) : !docsData?.documents.length ? (
          <div className="p-8 text-center text-sm text-[#5A6786] dark:text-[#96A7CC]">
            No uploaded contracts found. Upload a contract above to begin.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F4] dark:border-[#1E2A4A] bg-[#F5F7FC]/70 dark:bg-[#070B1E]/60 text-xs text-[#5A6786] dark:text-[#96A7CC]">
                <tr>
                  <th className="px-5 py-3 font-medium">File</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">SHA-256</th>
                  <th className="px-4 py-3 font-medium text-right">Pages / Words</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F4] dark:divide-[#1E2A4A]">
                {docsData.documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[#F5F7FC] dark:hover:bg-[#15204B] transition-colors">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#246BFD] dark:text-[#19D5E8] shrink-0" />
                        <span className="font-medium text-[#0B1230] dark:text-[#F1F5FD]">
                          {doc.originalName}
                        </span>
                      </div>
                      <div className="text-xs text-[#5A6786] dark:text-[#96A7CC] tabular-nums">
                        {(doc.sizeBytes / 1024).toFixed(1)} KB · {new Date(doc.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#5A6786] dark:text-[#96A7CC]">
                      {getLegalDocumentTypeLabel(doc.category)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#5A6786] dark:text-[#96A7CC]">
                      {doc.sha256.slice(0, 12)}...
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {doc.pageCount}p · {doc.wordCount.toLocaleString()}w
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{doc.status}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={analyzingId === doc.id}
                          onClick={() => triggerAnalysis(doc.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-gradient-to-r from-[#246BFD] to-[#19D5E8] hover:brightness-105 disabled:opacity-50 text-white whitespace-nowrap"
                        >
                          <Play className="w-3 h-3" />
                          <span>{analyzingId === doc.id ? 'Running...' : 'Analyze'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="p-1.5 rounded-md text-[#5A6786] hover:text-[#E5484D] hover:bg-[#E5484D]/10"
                          aria-label={`Delete ${doc.originalName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Confirm Contract Deletion"
        description={`Deleting "${deleteTarget?.originalName}" removes the stored document permanently. This action is recorded in the audit log.`}
        confirmLabel="Delete Contract"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

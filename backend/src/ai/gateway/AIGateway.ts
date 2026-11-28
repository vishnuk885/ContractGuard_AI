import { env } from '../../config/env.ts';
import { db } from '../../db/store.ts';
import { logger } from '../../utils/logger.ts';
import { ProviderId } from '../../../../shared/types.ts';
import { GeminiProvider } from '../providers/GeminiProvider.ts';
import { GroqProvider } from '../providers/GroqProvider.ts';
import { OllamaProvider } from '../providers/OllamaProvider.ts';
import { OpenRouterProvider } from '../providers/OpenRouterProvider.ts';
import {
  AIProviderError,
  AIResponsePayload,
  ProviderAdapter,
} from '../providers/ProviderAdapter.ts';
import { ModelRegistry, PRICING_VERSION } from '../registry/ModelRegistry.ts';

class ConcurrencySemaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async acquire(timeoutMs = 15000): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.indexOf(onReady);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(
          new AIProviderError({
            provider: 'gemini',
            message: 'LLM gateway concurrency queue timed out',
            errorType: 'TIMEOUT',
            retryable: true,
          })
        );
      }, timeoutMs);

      const onReady = () => {
        clearTimeout(timer);
        this.active += 1;
        resolve();
      };

      this.queue.push(onReady);
    });
  }

  release() {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

export class AIGateway {
  private providers: Record<ProviderId, ProviderAdapter>;
  private semaphore: ConcurrencySemaphore;
  private rateLimitedUntil = new Map<ProviderId, number>();

  constructor() {
    this.providers = {
      gemini: new GeminiProvider(),
      groq: new GroqProvider(),
      openrouter: new OpenRouterProvider(),
      ollama: new OllamaProvider(),
    };
    this.semaphore = new ConcurrencySemaphore(env.MAX_LLM_CONCURRENCY);
  }

  getConfiguredMap(): Record<ProviderId, boolean> {
    return {
      gemini: this.providers.gemini.isConfigured(),
      groq: this.providers.groq.isConfigured(),
      openrouter: this.providers.openrouter.isConfigured(),
      ollama: this.providers.ollama.isConfigured(),
    };
  }

  async getRoutingHealthMap(): Promise<Partial<Record<ProviderId, 'READY' | 'NOT_CONFIGURED' | 'UNREACHABLE' | 'ERROR'>>> {
    const map: Partial<Record<ProviderId, 'READY' | 'NOT_CONFIGURED' | 'UNREACHABLE' | 'ERROR'>> = {};
    if (this.providers.ollama.isConfigured()) {
      const reachable = await (this.providers.ollama as OllamaProvider).isReachableFast();
      map.ollama = reachable ? 'READY' : 'UNREACHABLE';
    }
    return map;
  }

  getAdapter(provider: ProviderId): ProviderAdapter {
    return this.providers[provider];
  }

  async getResolvedDefaultModels(): Promise<Partial<Record<ProviderId, string>>> {
    const groqAdapter = this.providers.groq as GroqProvider;
    const groqModel = groqAdapter.isConfigured()
      ? await groqAdapter.resolveActiveModel()
      : groqAdapter.getDefaultModel();
    return {
      groq: groqModel,
    };
  }

  async checkAllProvidersHealth() {
    const ids: ProviderId[] = ['gemini', 'groq', 'openrouter', 'ollama'];
    const results = await Promise.all(ids.map((id) => this.providers[id].checkHealth()));
    return results;
  }

  private isInCooldown(provider: ProviderId): boolean {
    const until = this.rateLimitedUntil.get(provider);
    if (!until) return false;
    if (Date.now() >= until) {
      this.rateLimitedUntil.delete(provider);
      return false;
    }
    return true;
  }

  async execute(params: {
    userId: string;
    provider: ProviderId;
    model: string;
    systemInstruction: string;
    userContent: string;
    operation: string;
    role: 'PRIMARY' | 'VERIFIER' | 'ADJUDICATOR' | 'COMPARE' | 'EVAL';
    workflowId?: string;
    analysisId?: string;
    jsonMode?: boolean;
    allowFallback?: boolean;
    excludeProviders?: ProviderId[];
    signal?: AbortSignal;
  }): Promise<AIResponsePayload & { executionId: string; fallbackUsed: boolean; retryCount: number }> {
    const sysConfig = db.getSystemConfig();
    const maxRetries = sysConfig.maxRetries ?? env.AI_MAX_RETRIES;
    const allowFallback = params.allowFallback ?? sysConfig.fallbackEnabled;
    const excluded = new Set<ProviderId>(params.excludeProviders || []);

    const rawChain: Array<{ provider: ProviderId; model: string }> = [
      { provider: params.provider, model: params.model },
    ];

    if (allowFallback) {
      const order: ProviderId[] = ['openrouter', 'groq', 'gemini', 'ollama'];
      for (const pid of order) {
        if (pid !== params.provider && !excluded.has(pid) && this.providers[pid].isConfigured()) {
          if (pid === 'ollama') {
            const reachable = await (this.providers.ollama as OllamaProvider).isReachableFast();
            if (!reachable) continue;
          }
          rawChain.push({
            provider: pid,
            model: this.providers[pid].getDefaultModel(),
          });
        }
      }
    }

    // If fallback is enabled and primary provider is in a temporary rate-limit cooldown,
    // prefer healthy non-cooled-down fallback providers first while keeping cooled-down ones as last resort.
    const candidateChain =
      allowFallback && rawChain.length > 1
        ? [
            ...rawChain.filter((c) => !this.isInCooldown(c.provider)),
            ...rawChain.filter((c) => this.isInCooldown(c.provider)),
          ]
        : rawChain;

    let lastError: unknown;
    const attemptErrors: string[] = [];
    let totalRetries = 0;

    for (let idx = 0; idx < candidateChain.length; idx++) {
      const target = candidateChain[idx];
      const hasMoreFallbacks = idx < candidateChain.length - 1;
      const adapter = this.providers[target.provider];
      if (!adapter.isConfigured()) {
        lastError = new AIProviderError({
          provider: target.provider,
          message: `${target.provider} is not configured.`,
          errorType: 'NOT_CONFIGURED',
          retryable: false,
        });
        continue;
      }

      const providerMaxRetries = hasMoreFallbacks ? Math.min(1, maxRetries) : maxRetries;

      for (let attempt = 0; attempt <= providerMaxRetries; attempt++) {
        await this.semaphore.acquire();
        const attemptStart = Date.now();
        try {
          const response = await adapter.generate({
            model: target.model,
            systemInstruction: params.systemInstruction,
            userContent: params.userContent,
            jsonMode: params.jsonMode,
            timeoutMs: env.AI_TIMEOUT_MS,
            signal: params.signal,
          });

          this.semaphore.release();
          this.rateLimitedUntil.delete(target.provider);

          const modelDef = ModelRegistry.findModelDef(response.provider, response.model);
          const estCost = modelDef
            ? ModelRegistry.estimateCostUsd(modelDef, response.inputTokens, response.outputTokens)
            : null;
          const estTokens = Math.ceil(
            (params.systemInstruction.length + params.userContent.length + response.text.length) / 4
          );

          const execRecord = await db.insert('executions', {
            workflowId: params.workflowId ?? null,
            analysisId: params.analysisId ?? null,
            provider: response.provider,
            model: response.model,
            operation: params.operation,
            role: params.role,
            status: 'SUCCESS',
            latencyMs: response.latencyMs,
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            totalTokens: response.totalTokens,
            estimatedCostUsd: estCost,
            retryCount: totalRetries,
            errorCode: null,
            errorMessage: null,
            isEvaluation: params.role === 'EVAL' || params.operation.startsWith('eval_'),
          });

          await db.insert('usage', {
            userId: params.userId,
            analysisId: params.analysisId ?? null,
            provider: response.provider,
            model: response.model,
            operation: params.operation,
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            totalTokens: response.totalTokens,
            estimatedTokens: estTokens,
            tokenSource: response.totalTokens !== null ? 'REPORTED' : 'UNKNOWN',
            estimatedCostUsd: estCost,
            reportedCostUsd: estCost,
            pricingVersion: PRICING_VERSION,
          });

          return {
            ...response,
            executionId: execRecord.id,
            fallbackUsed: response.provider !== params.provider,
            retryCount: totalRetries,
          };
        } catch (err) {
          this.semaphore.release();
          lastError = err;
          const latencyMs = Date.now() - attemptStart;
          const isAiErr = err instanceof AIProviderError;
          const errCode = isAiErr ? err.errorType : 'UNKNOWN';
          const retryable = isAiErr ? err.retryable : false;
          const rawErrMsg = err instanceof Error ? err.message.slice(0, 240) : 'Unknown error';

          if (errCode === 'RATE_LIMIT') {
            this.rateLimitedUntil.set(target.provider, Date.now() + 30_000);
          }

          await db.insert('executions', {
            workflowId: params.workflowId ?? null,
            analysisId: params.analysisId ?? null,
            provider: target.provider,
            model: target.model,
            operation: params.operation,
            role: params.role,
            status: errCode === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED',
            latencyMs,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            estimatedCostUsd: null,
            retryCount: attempt,
            errorCode: errCode,
            errorMessage: rawErrMsg,
            isEvaluation: params.role === 'EVAL' || params.operation.startsWith('eval_'),
          });

          // Fail over immediately on RATE_LIMIT when another provider is queued in the fallback chain
          const shouldBreakForFallback = errCode === 'RATE_LIMIT' && hasMoreFallbacks;

          if (!retryable || shouldBreakForFallback || attempt >= providerMaxRetries) {
            attemptErrors.push(`${target.provider}:${target.model} (${errCode}) -> ${rawErrMsg}`);
            if (hasMoreFallbacks) {
              logger.info('Provider attempt failed; switching to fallback provider', {
                provider: target.provider,
                errorType: errCode,
                nextProvider: candidateChain[idx + 1]?.provider,
              });
            } else {
              logger.warn('Provider attempt failed without further retries', {
                provider: target.provider,
                errorType: errCode,
                attempt,
              });
            }
            break;
          }

          totalRetries += 1;
          const baseDelay = isAiErr && err.retryAfterMs ? err.retryAfterMs : 400 * Math.pow(2, attempt);
          const jitter = Math.floor(Math.random() * 250);
          await new Promise((r) => setTimeout(r, Math.min(8000, baseDelay + jitter)));
        }
      }
    }

    const combinedMessage =
      attemptErrors.length > 0
        ? attemptErrors.join(' | ')
        : lastError instanceof Error
          ? lastError.message
          : 'All configured AI providers failed to complete request.';

    if (lastError instanceof AIProviderError) {
      throw new AIProviderError({
        provider: params.provider,
        message: combinedMessage,
        errorType: lastError.errorType,
        retryable: false,
        statusCode: lastError.statusCode,
      });
    }
    throw new AIProviderError({
      provider: params.provider,
      message: combinedMessage,
      errorType: 'UNKNOWN',
      retryable: false,
    });
  }
}

export const aiGateway = new AIGateway();

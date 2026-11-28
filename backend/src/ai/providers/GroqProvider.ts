import { env } from '../../config/env.ts';
import {
  AIProviderError,
  AIRequestPayload,
  AIResponsePayload,
  classifyHttpError,
  ProviderAdapter,
} from './ProviderAdapter.ts';

const PREFERRED_GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
  'llama-3.1-8b-instant',
] as const;

const NON_CHAT_MODEL_PATTERN =
  /whisper|tts|orpheus|guard|safeguard|embed|vision-preview|speech/i;

export class GroqProvider implements ProviderAdapter {
  readonly id = 'groq' as const;
  readonly displayName = 'Groq';

  private cachedChatModels: string[] = [];
  private cachedModelsAt = 0;
  private resolvedFallbackModel: string | null = null;

  isConfigured(): boolean {
    return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 0);
  }

  getDefaultModel(): string {
    return (
      this.resolvedFallbackModel ||
      process.env.GROQ_MODEL?.trim() ||
      env.GROQ_MODEL ||
      'llama-3.3-70b-versatile'
    );
  }

  async resolveActiveModel(): Promise<string> {
    if (!this.isConfigured()) {
      return this.getDefaultModel();
    }
    const apiKey = process.env.GROQ_API_KEY!.trim();
    try {
      await this.discoverAvailableChatModels(apiKey, false);
    } catch {
      // Keep configured default if discovery times out
    }
    return this.getDefaultModel();
  }

  getAvailableChatModels(): string[] {
    return [...this.cachedChatModels];
  }

  private async discoverAvailableChatModels(apiKey: string, forceRefresh = false): Promise<string[]> {
    const now = Date.now();
    if (!forceRefresh && this.cachedChatModels.length > 0 && now - this.cachedModelsAt < 5 * 60 * 1000) {
      return this.cachedChatModels;
    }

    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return this.cachedChatModels;
    }

    const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
    const rawIds = Array.isArray(data?.data)
      ? data.data
          .map((m) => String(m?.id || '').trim())
          .filter((id) => id.length > 0 && !NON_CHAT_MODEL_PATTERN.test(id))
      : [];

    const ranked = [
      ...PREFERRED_GROQ_MODELS.filter((pref) => rawIds.includes(pref)),
      ...rawIds.filter((id) => !PREFERRED_GROQ_MODELS.includes(id as any)),
    ];

    this.cachedChatModels = ranked;
    this.cachedModelsAt = now;

    const configuredDefault = process.env.GROQ_MODEL?.trim() || env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    if (ranked.length > 0 && !ranked.includes(configuredDefault)) {
      this.resolvedFallbackModel = ranked[0];
    }

    return ranked;
  }

  async checkHealth() {
    if (!this.isConfigured()) {
      return {
        provider: this.id,
        configured: false,
        healthy: false,
        status: 'NOT_CONFIGURED' as const,
        latencyMs: null,
        message: 'GROQ_API_KEY is not configured.',
      };
    }

    const start = Date.now();
    const apiKey = process.env.GROQ_API_KEY!.trim();
    try {
      const res = await fetch('https://api.groq.com/openai/v1/models', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          provider: this.id,
          configured: true,
          healthy: false,
          status: 'ERROR' as const,
          latencyMs,
          message: `Groq returned HTTP ${res.status}`,
        };
      }
      const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
      const availableChat = Array.isArray(data?.data)
        ? data.data
            .map((m) => String(m?.id || '').trim())
            .filter((id) => id.length > 0 && !NON_CHAT_MODEL_PATTERN.test(id))
        : [];
      const ranked = [
        ...PREFERRED_GROQ_MODELS.filter((pref) => availableChat.includes(pref)),
        ...availableChat.filter((id) => !PREFERRED_GROQ_MODELS.includes(id as any)),
      ];
      if (ranked.length > 0) {
        this.cachedChatModels = ranked;
        this.cachedModelsAt = Date.now();
      }

      const defaultModel = this.getDefaultModel();
      const modelFound = availableChat.length === 0 || availableChat.includes(defaultModel);
      if (!modelFound && ranked.length > 0) {
        this.resolvedFallbackModel = ranked[0];
      }
      const activeModel = this.getDefaultModel();
      return {
        provider: this.id,
        configured: true,
        healthy: true,
        status: 'READY' as const,
        latencyMs,
        message: modelFound
          ? `Connected to Groq API (${activeModel}) in ${latencyMs}ms`
          : `Connected to Groq API in ${latencyMs}ms (auto-switched to available model ${activeModel})`,
      };
    } catch (err) {
      return {
        provider: this.id,
        configured: true,
        healthy: false,
        status: 'UNREACHABLE' as const,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Groq unreachable',
      };
    }
  }

  private async callCompletions(params: {
    apiKey: string;
    model: string;
    systemInstruction: string;
    userContent: string;
    useJsonObjectFormat: boolean;
    signal: AbortSignal;
  }) {
    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.userContent },
        ],
        ...(params.useJsonObjectFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: params.signal,
    });
  }

  private async executeWithJsonFallback(params: {
    apiKey: string;
    model: string;
    request: AIRequestPayload;
    signal: AbortSignal;
  }): Promise<{ res: Response; errBody?: string }> {
    let res = await this.callCompletions({
      apiKey: params.apiKey,
      model: params.model,
      systemInstruction: params.request.systemInstruction,
      userContent: params.request.userContent,
      useJsonObjectFormat: Boolean(params.request.jsonMode),
      signal: params.signal,
    });

    if (!res.ok && res.status === 400 && params.request.jsonMode) {
      const errBody = await res.text();
      if (/json|response_format|failed to generate/i.test(errBody)) {
        res = await this.callCompletions({
          apiKey: params.apiKey,
          model: params.model,
          systemInstruction: `${params.request.systemInstruction}\nCRITICAL: Respond strictly with a single valid JSON object and nothing else.`,
          userContent: params.request.userContent,
          useJsonObjectFormat: false,
          signal: params.signal,
        });
        return { res };
      }
      return { res, errBody };
    }

    return { res };
  }

  async generate(request: AIRequestPayload): Promise<AIResponsePayload> {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new AIProviderError({
        provider: 'groq',
        message: 'GROQ_API_KEY is not configured.',
        errorType: 'NOT_CONFIGURED',
        retryable: false,
      });
    }

    const start = Date.now();
    let model = request.model || this.getDefaultModel();
    const timeoutSignal = AbortSignal.timeout(request.timeoutMs || env.AI_TIMEOUT_MS);
    const signal = request.signal
      ? AbortSignal.any([request.signal, timeoutSignal])
      : timeoutSignal;

    try {
      let attempt = await this.executeWithJsonFallback({ apiKey, model, request, signal });

      // If the requested model does not exist or is inaccessible on this Groq account,
      // discover available chat models on the account and fall back automatically.
      if (!attempt.res.ok && (attempt.res.status === 404 || attempt.res.status === 400)) {
        const errBody = attempt.errBody ?? (await attempt.res.text());
        if (/model_not_found|does not exist|do not have access|decommissioned/i.test(errBody)) {
          const availableModels = await this.discoverAvailableChatModels(apiKey, true);
          const fallbackModel = availableModels.find((m) => m !== model);
          if (fallbackModel) {
            this.resolvedFallbackModel = fallbackModel;
            model = fallbackModel;
            attempt = await this.executeWithJsonFallback({ apiKey, model, request, signal });
          } else {
            throw classifyHttpError('groq', attempt.res.status, errBody, attempt.res.headers.get('retry-after'));
          }
        } else {
          throw classifyHttpError('groq', attempt.res.status, errBody, attempt.res.headers.get('retry-after'));
        }
      }

      if (!attempt.res.ok) {
        const errBody = attempt.errBody ?? (await attempt.res.text());
        throw classifyHttpError(
          'groq',
          attempt.res.status,
          errBody,
          attempt.res.headers.get('retry-after')
        );
      }

      const data = (await attempt.res.json()) as any;
      const latencyMs = Date.now() - start;
      const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
      const usage = data?.usage;

      return {
        provider: 'groq',
        model,
        text,
        inputTokens: typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : null,
        outputTokens: typeof usage?.completion_tokens === 'number' ? usage.completion_tokens : null,
        totalTokens: typeof usage?.total_tokens === 'number' ? usage.total_tokens : null,
        latencyMs,
      };
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new AIProviderError({
        provider: 'groq',
        message: err instanceof Error ? err.message : 'Groq request failed',
        errorType: isTimeout ? 'TIMEOUT' : 'TRANSIENT_SERVER_ERROR',
        retryable: true,
      });
    }
  }
}

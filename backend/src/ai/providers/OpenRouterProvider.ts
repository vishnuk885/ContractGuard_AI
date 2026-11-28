import { env } from '../../config/env.ts';
import {
  AIProviderError,
  AIRequestPayload,
  AIResponsePayload,
  classifyHttpError,
  ProviderAdapter,
} from './ProviderAdapter.ts';

export class OpenRouterProvider implements ProviderAdapter {
  readonly id = 'openrouter' as const;
  readonly displayName = 'OpenRouter';

  isConfigured(): boolean {
    return Boolean(
      process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim().length > 0
    );
  }

  getDefaultModel(): string {
    return process.env.OPENROUTER_MODEL?.trim() || env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';
  }

  async checkHealth() {
    if (!this.isConfigured()) {
      return {
        provider: this.id,
        configured: false,
        healthy: false,
        status: 'NOT_CONFIGURED' as const,
        latencyMs: null,
        message: 'OPENROUTER_API_KEY is not configured.',
      };
    }

    const start = Date.now();
    try {
      const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY?.trim()}`,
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
          message: `OpenRouter returned HTTP ${res.status}`,
        };
      }
      return {
        provider: this.id,
        configured: true,
        healthy: true,
        status: 'READY' as const,
        latencyMs,
        message: `Connected to OpenRouter in ${latencyMs}ms`,
      };
    } catch (err) {
      return {
        provider: this.id,
        configured: true,
        healthy: false,
        status: 'UNREACHABLE' as const,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'OpenRouter unreachable',
      };
    }
  }

  async generate(request: AIRequestPayload): Promise<AIResponsePayload> {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      throw new AIProviderError({
        provider: 'openrouter',
        message: 'OPENROUTER_API_KEY is not configured.',
        errorType: 'NOT_CONFIGURED',
        retryable: false,
      });
    }

    const start = Date.now();
    const model = request.model || this.getDefaultModel();
    const timeoutSignal = AbortSignal.timeout(request.timeoutMs || env.AI_TIMEOUT_MS);
    const signal = request.signal
      ? AbortSignal.any([request.signal, timeoutSignal])
      : timeoutSignal;

    try {
      const sendReq = (useJsonFormat: boolean) =>
        fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'X-Title': 'ContractGuardAI',
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: request.systemInstruction },
              { role: 'user', content: request.userContent },
            ],
            ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal,
        });

      let res = await sendReq(Boolean(request.jsonMode));
      if (!res.ok && res.status === 400 && request.jsonMode) {
        const errBody = await res.text();
        if (/json|response_format/i.test(errBody)) {
          res = await sendReq(false);
        } else {
          throw classifyHttpError('openrouter', res.status, errBody, res.headers.get('retry-after'));
        }
      }

      if (!res.ok) {
        const errBody = await res.text();
        throw classifyHttpError('openrouter', res.status, errBody, res.headers.get('retry-after'));
      }

      const data = (await res.json()) as any;
      const latencyMs = Date.now() - start;
      const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
      const usage = data?.usage;

      return {
        provider: 'openrouter',
        model,
        text,
        inputTokens: typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : null,
        outputTokens: typeof usage?.completion_tokens === 'number' ? usage.completion_tokens : null,
        totalTokens: typeof usage?.total_tokens === 'number' ? usage.total_tokens : null,
        latencyMs,
      };
    } catch (err) {
      if (err instanceof AIProviderError) throw err;
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new AIProviderError({
        provider: 'openrouter',
        message: err instanceof Error ? err.message : 'OpenRouter request failed',
        errorType: isTimeout ? 'TIMEOUT' : 'TRANSIENT_SERVER_ERROR',
        retryable: true,
      });
    }
  }
}

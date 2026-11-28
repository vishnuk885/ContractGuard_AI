import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.ts';
import {
  AIProviderError,
  AIRequestPayload,
  AIResponsePayload,
  ProviderAdapter,
} from './ProviderAdapter.ts';

const ACTIVE_GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
] as const;

const RETIRED_GEMINI_MODEL_ALIASES = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-2.0-flash-exp',
  'gemini-2.0-flash-lite',
  'gemini-2.0-pro',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest',
  'gemini-1.5-pro',
  'gemini-1.5-pro-latest',
  'gemini-1.0-pro',
  'gemini-pro',
]);

export function normalizeGeminiModelId(rawModel?: string | null): string {
  const cleaned = String(rawModel || '')
    .trim()
    .replace(/^models\//i, '');
  if (!cleaned || RETIRED_GEMINI_MODEL_ALIASES.has(cleaned.toLowerCase())) {
    return 'gemini-4-hydrogen';
  }
  return cleaned;
}

export class GeminiProvider implements ProviderAdapter {
  readonly id = 'gemini' as const;
  readonly displayName = 'Google Gemini';

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  }

  getDefaultModel(): string {
    return normalizeGeminiModelId(process.env.GEMINI_MODEL || env.GEMINI_MODEL);
  }

  private createClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new AIProviderError({
        provider: 'gemini',
        message: 'GEMINI_API_KEY is not configured on the server.',
        errorType: 'NOT_CONFIGURED',
        retryable: false,
      });
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private isModelNotFoundError(err: any): boolean {
    const status = typeof err?.status === 'number' ? err.status : undefined;
    const msg = err instanceof Error ? err.message : String(err || '');
    return (
      status === 404 ||
      /NOT_FOUND|no longer available|is not found for API version/i.test(msg)
    );
  }

  private shouldTryAlternateModel(err: any): boolean {
    const status = typeof err?.status === 'number' ? err.status : undefined;
    const msg = err instanceof Error ? err.message : String(err || '');
    return (
      this.isModelNotFoundError(err) ||
      status === 429 ||
      status === 503 ||
      /RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|rate[- ]?limit/i.test(msg)
    );
  }

  private extractRetryAfterMs(msg: string): number | undefined {
    const match = msg.match(/retry(?:\s+in|\s*Delay["':\s]+)(\d+(?:\.\d+)?)\s*s/i);
    if (!match) return undefined;
    const seconds = Number(match[1]);
    return Number.isFinite(seconds) && seconds > 0
      ? Math.min(8000, Math.ceil(seconds * 1000))
      : undefined;
  }

  async checkHealth() {
    if (!this.isConfigured()) {
      return {
        provider: this.id,
        configured: false,
        healthy: false,
        status: 'NOT_CONFIGURED' as const,
        latencyMs: null,
        message: 'GEMINI_API_KEY is not configured.',
      };
    }

    const start = Date.now();
    const candidates = Array.from(
      new Set([this.getDefaultModel(), ...ACTIVE_GEMINI_FALLBACK_MODELS])
    );
    let lastErr: unknown;

    for (const candidateModel of candidates) {
      try {
        const ai = this.createClient();
        const response = await ai.models.generateContent({
          model: candidateModel,
          contents: 'Respond with OK.',
        });
        const latencyMs = Date.now() - start;
        return {
          provider: this.id,
          configured: true,
          healthy: Boolean(response.text !== undefined),
          status: 'READY' as const,
          latencyMs,
          message: `Connected to ${candidateModel} in ${latencyMs}ms`,
        };
      } catch (err) {
        lastErr = err;
        if (!this.shouldTryAlternateModel(err)) {
          break;
        }
      }
    }

    const latencyMs = Date.now() - start;
    const msg = lastErr instanceof Error ? lastErr.message : 'Gemini health check failed';
    return {
      provider: this.id,
      configured: true,
      healthy: false,
      status: 'ERROR' as const,
      latencyMs,
      message: msg.slice(0, 180),
    };
  }

  async generate(request: AIRequestPayload): Promise<AIResponsePayload> {
    if (!this.isConfigured()) {
      throw new AIProviderError({
        provider: 'gemini',
        message: 'GEMINI_API_KEY is not configured.',
        errorType: 'NOT_CONFIGURED',
        retryable: false,
      });
    }

    const start = Date.now();
    const ai = this.createClient();
    const preferred = normalizeGeminiModelId(request.model || this.getDefaultModel());
    const candidates = Array.from(new Set([preferred, ...ACTIVE_GEMINI_FALLBACK_MODELS]));

    let lastErr: any;
    for (const modelToUse of candidates) {
      try {
        const response = await ai.models.generateContent({
          model: modelToUse,
          contents: request.userContent,
          config: {
            systemInstruction: request.systemInstruction,
            ...(request.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        });

        const latencyMs = Date.now() - start;
        const text = (response.text ?? '').trim();
        const usage = response.usageMetadata;

        return {
          provider: 'gemini',
          model: modelToUse,
          text,
          inputTokens: typeof usage?.promptTokenCount === 'number' ? usage.promptTokenCount : null,
          outputTokens:
            typeof usage?.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : null,
          totalTokens: typeof usage?.totalTokenCount === 'number' ? usage.totalTokenCount : null,
          latencyMs,
        };
      } catch (err: any) {
        lastErr = err;
        if (this.shouldTryAlternateModel(err)) {
          continue;
        }
        break;
      }
    }

    const status = typeof lastErr?.status === 'number' ? lastErr.status : undefined;
    const msg = lastErr instanceof Error ? lastErr.message : 'Gemini API failure';
    const isAuth =
      status === 401 ||
      status === 403 ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('PERMISSION_DENIED');
    const isInvalid = status === 400 || status === 404 || msg.includes('NOT_FOUND');
    const isRate = status === 429 || msg.includes('RESOURCE_EXHAUSTED');

    throw new AIProviderError({
      provider: 'gemini',
      message: msg,
      errorType: isAuth
        ? 'AUTH_ERROR'
        : isInvalid
          ? 'INVALID_REQUEST'
          : isRate
            ? 'RATE_LIMIT'
            : 'TRANSIENT_SERVER_ERROR',
      retryable: !isAuth && !isInvalid,
      statusCode: status,
      retryAfterMs: isRate ? this.extractRetryAfterMs(msg) : undefined,
    });
  }
}

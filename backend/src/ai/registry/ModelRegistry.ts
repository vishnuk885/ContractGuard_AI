import { env } from '../../config/env.ts';
import { db } from '../../db/store.ts';
import { ModelMetadata, ProviderId } from '../../../../shared/types.ts';
import { normalizeGeminiModelId } from '../providers/GeminiProvider.ts';

export const PRICING_VERSION = '2026-11-v1';

interface BaseModelDef {
  provider: ProviderId;
  modelId: string;
  displayName: string;
  family: string;
  contextWindow: number;
  maxOutputTokens: number;
  capabilities: string[];
  roleSuitability: Array<'PRIMARY' | 'VERIFIER' | 'ADJUDICATOR'>;
  privacyClassification: 'CLOUD_API' | 'SELF_HOSTED_LOCAL';
  pricingKnown: boolean;
  inputCostPer1MTokensUsd: number | null;
  outputCostPer1MTokensUsd: number | null;
}

const activePrimaryGemini = normalizeGeminiModelId(process.env.GEMINI_MODEL || env.GEMINI_MODEL);

const BASE_MODELS: BaseModelDef[] = [
  {
    provider: 'gemini',
    modelId: activePrimaryGemini,
    displayName: activePrimaryGemini === 'gemini-4-hydrogen' ? 'Gemini 4 Hydrogen' : `Gemini (${activePrimaryGemini})`,
    family: 'Gemini',
    contextWindow: 1000000,
    maxOutputTokens: 65536,
    capabilities: ['structured_json', 'long_context', 'reasoning', 'contract_analysis'],
    roleSuitability: ['PRIMARY', 'VERIFIER', 'ADJUDICATOR'],
    privacyClassification: 'CLOUD_API',
    pricingKnown: true,
    inputCostPer1MTokensUsd: 0.15,
    outputCostPer1MTokensUsd: 0.6,
  },
  ...(activePrimaryGemini !== 'gemini-3.8-flash'
    ? [
        {
          provider: 'gemini' as const,
          modelId: 'gemini-3.8-flash',
          displayName: 'Gemini 3.8 Flash',
          family: 'Gemini',
          contextWindow: 1000000,
          maxOutputTokens: 32768,
          capabilities: ['structured_json', 'long_context', 'low_latency'],
          roleSuitability: ['PRIMARY', 'VERIFIER'] as Array<'PRIMARY' | 'VERIFIER' | 'ADJUDICATOR'>,
          privacyClassification: 'CLOUD_API' as const,
          pricingKnown: true,
          inputCostPer1MTokensUsd: 0.075,
          outputCostPer1MTokensUsd: 0.3,
        },
      ]
    : []),
  {
    provider: 'groq',
    modelId: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    displayName: 'Groq Fast Inference',
    family: 'Llama',
    contextWindow: 128000,
    maxOutputTokens: 32768,
    capabilities: ['structured_json', 'fast_inference', 'verification'],
    roleSuitability: ['PRIMARY', 'VERIFIER', 'ADJUDICATOR'],
    privacyClassification: 'CLOUD_API',
    pricingKnown: true,
    inputCostPer1MTokensUsd: 0.59,
    outputCostPer1MTokensUsd: 0.79,
  },
  {
    provider: 'openrouter',
    modelId: env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
    displayName: 'OpenRouter Routed Model',
    family: 'OpenAI/Multi',
    contextWindow: 128000,
    maxOutputTokens: 16384,
    capabilities: ['structured_json', 'cross_family_verification', 'adjudication'],
    roleSuitability: ['PRIMARY', 'VERIFIER', 'ADJUDICATOR'],
    privacyClassification: 'CLOUD_API',
    pricingKnown: false,
    inputCostPer1MTokensUsd: null,
    outputCostPer1MTokensUsd: null,
  },
  {
    provider: 'ollama',
    modelId: env.OLLAMA_MODEL || 'llama3.1:8b',
    displayName: 'Ollama Local Model',
    family: 'Llama-Local',
    contextWindow: 128000,
    maxOutputTokens: 8192,
    capabilities: ['structured_json', 'zero_egress_privacy', 'self_hosted'],
    roleSuitability: ['PRIMARY', 'VERIFIER'],
    privacyClassification: 'SELF_HOSTED_LOCAL',
    pricingKnown: true,
    inputCostPer1MTokensUsd: 0,
    outputCostPer1MTokensUsd: 0,
  },
];

function formatGroqDisplayName(modelId: string): string {
  if (modelId === 'llama-3.3-70b-versatile') return 'Llama 3.3 70B Versatile (Groq)';
  if (modelId === 'llama-3.1-8b-instant') return 'Llama 3.1 8B Instant (Groq)';
  return `${modelId} (Groq)`;
}

export class ModelRegistry {
  static async listModels(
    configuredMap: Record<ProviderId, boolean>,
    healthMap?: Partial<Record<ProviderId, 'READY' | 'NOT_CONFIGURED' | 'UNREACHABLE' | 'ERROR'>>,
    modelOverrides?: Partial<Record<ProviderId, string>>
  ): Promise<ModelMetadata[]> {
    const executions = await db.findAll('executions');

    return BASE_MODELS.map((m) => {
      const configured = configuredMap[m.provider];
      const effectiveModelId =
        m.provider === 'groq' && modelOverrides?.groq ? modelOverrides.groq : m.modelId;
      const effectiveDisplayName =
        m.provider === 'groq' ? formatGroqDisplayName(effectiveModelId) : m.displayName;

      const modelExecs = executions.filter(
        (e) => e.provider === m.provider && e.model === effectiveModelId && e.status === 'SUCCESS'
      );
      const avgLatencyMs =
        modelExecs.length > 0
          ? Math.round(modelExecs.reduce((acc, e) => acc + e.latencyMs, 0) / modelExecs.length)
          : null;

      const availability = !configured
        ? 'NOT_CONFIGURED'
        : healthMap?.[m.provider] || 'READY';

      return {
        ...m,
        modelId: effectiveModelId,
        displayName: effectiveDisplayName,
        configured,
        availability,
        avgLatencyMs,
      };
    });
  }

  static estimateCostUsd(
    model: Pick<BaseModelDef, 'pricingKnown' | 'inputCostPer1MTokensUsd' | 'outputCostPer1MTokensUsd'>,
    inputTokens: number | null,
    outputTokens: number | null
  ): number | null {
    if (
      !model.pricingKnown ||
      model.inputCostPer1MTokensUsd === null ||
      model.outputCostPer1MTokensUsd === null ||
      inputTokens === null ||
      outputTokens === null
    ) {
      return null;
    }
    const cost =
      (inputTokens / 1_000_000) * model.inputCostPer1MTokensUsd +
      (outputTokens / 1_000_000) * model.outputCostPer1MTokensUsd;
    return Number(cost.toFixed(6));
  }

  static findModelDef(provider: ProviderId, modelId: string): BaseModelDef | undefined {
    return (
      BASE_MODELS.find((m) => m.provider === provider && m.modelId === modelId) ||
      BASE_MODELS.find((m) => m.provider === provider)
    );
  }
}

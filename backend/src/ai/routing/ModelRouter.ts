import {
  ModelMetadata,
  ProviderId,
  RoutingPolicy,
  SelectionMode,
} from '../../../../shared/types.ts';
import { ModelRegistry } from '../registry/ModelRegistry.ts';

export const ROUTING_POLICY_VERSION = '2026-11-router-v1';

export interface RoutingSelection {
  primary: ModelMetadata | null;
  verifier: ModelMetadata | null;
  adjudicator: ModelMetadata | null;
  selectionReason: string;
  rejectedAlternatives: Array<{ provider: ProviderId; model: string; reason: string }>;
  estimatedTokens: number;
  estimatedCostUsd: number | null;
  routingPolicyVersion: string;
}

export class ModelRouter {
  static selectModels(params: {
    models: ModelMetadata[];
    policy: RoutingPolicy;
    mode: SelectionMode;
    estimatedInputTokens: number;
    manualPrimary?: { provider: ProviderId; model: string };
    manualVerifier?: { provider: ProviderId; model: string };
  }): RoutingSelection {
    const { models, policy, mode, estimatedInputTokens, manualPrimary, manualVerifier } = params;
    const available = models.filter(
      (m) => m.configured && m.availability !== 'UNREACHABLE' && m.availability !== 'ERROR'
    );
    const rejected: Array<{ provider: ProviderId; model: string; reason: string }> = [];

    for (const m of models) {
      if (!m.configured) {
        rejected.push({ provider: m.provider, model: m.modelId, reason: 'Provider not configured' });
      } else if (m.availability === 'UNREACHABLE' || m.availability === 'ERROR') {
        rejected.push({ provider: m.provider, model: m.modelId, reason: `Provider status ${m.availability}` });
      }
    }

    if (available.length === 0) {
      return {
        primary: null,
        verifier: null,
        adjudicator: null,
        selectionReason: 'No configured and reachable AI provider models available.',
        rejectedAlternatives: rejected,
        estimatedTokens: estimatedInputTokens,
        estimatedCostUsd: null,
        routingPolicyVersion: ROUTING_POLICY_VERSION,
      };
    }

    let primary: ModelMetadata | undefined;

    if (mode === 'manual' && manualPrimary) {
      primary = available.find(
        (m) => m.provider === manualPrimary.provider && m.modelId === manualPrimary.model
      );
      if (!primary) {
        primary = available.find((m) => m.provider === manualPrimary.provider);
      }
    }

    if (!primary) {
      const scored = [...available].sort((a, b) => this.scoreModelForPolicy(b, policy) - this.scoreModelForPolicy(a, policy));
      primary = scored[0];
      for (const alt of scored.slice(1)) {
        rejected.push({
          provider: alt.provider,
          model: alt.modelId,
          reason: `Lower rank under ${policy} routing policy than ${primary.provider}:${primary.modelId}`,
        });
      }
    }

    // Select an independent verifier from a DIFFERENT provider & model family when possible
    let verifier: ModelMetadata | null = null;
    if (mode === 'manual' && manualVerifier) {
      verifier =
        available.find(
          (m) => m.provider === manualVerifier.provider && m.modelId === manualVerifier.model
        ) || null;
    }

    if (!verifier) {
      const crossProviderCandidates = available.filter(
        (m) => m.provider !== primary!.provider && m.family !== primary!.family
      );
      if (crossProviderCandidates.length > 0) {
        verifier = [...crossProviderCandidates].sort(
          (a, b) => this.scoreModelForPolicy(b, policy) - this.scoreModelForPolicy(a, policy)
        )[0];
      } else {
        const diffProviderOnly = available.filter((m) => m.provider !== primary!.provider);
        verifier = diffProviderOnly[0] ?? null;
      }
    }

    // Adjudicator: prefer a 3rd provider or strongest available accuracy model
    const thirdProvider = available.find(
      (m) => m.provider !== primary!.provider && (!verifier || m.provider !== verifier.provider)
    );
    const adjudicator = thirdProvider || verifier || primary;

    const estOutput = Math.min(4000, Math.ceil(estimatedInputTokens * 0.35));
    const estCost = ModelRegistry.estimateCostUsd(primary, estimatedInputTokens, estOutput);

    return {
      primary,
      verifier,
      adjudicator,
      selectionReason:
        mode === 'manual'
          ? `Manual selection applied (${primary.provider}:${primary.modelId})`
          : `Selected ${primary.provider}:${primary.modelId} via ${policy} policy (context=${primary.contextWindow})`,
      rejectedAlternatives: rejected,
      estimatedTokens: estimatedInputTokens + estOutput,
      estimatedCostUsd: estCost,
      routingPolicyVersion: ROUTING_POLICY_VERSION,
    };
  }

  private static scoreModelForPolicy(m: ModelMetadata, policy: RoutingPolicy): number {
    let score = 50;
    if (policy === 'privacy_optimized') {
      score += m.privacyClassification === 'SELF_HOSTED_LOCAL' ? 100 : 0;
      score += m.provider === 'gemini' ? 10 : 0;
    } else if (policy === 'cost_optimized') {
      if (m.pricingKnown && m.inputCostPer1MTokensUsd !== null) {
        score += Math.max(0, 40 - m.inputCostPer1MTokensUsd * 40);
      }
      if (m.modelId.includes('lite') || m.privacyClassification === 'SELF_HOSTED_LOCAL') score += 15;
    } else if (policy === 'accuracy_optimized') {
      if (m.contextWindow >= 500000) score += 25;
      if (m.provider === 'gemini' || m.provider === 'openrouter') score += 20;
      if (m.modelId.includes('70b') || m.modelId.includes('hydrogen')) score += 15;
    } else {
      // balanced
      if (m.contextWindow >= 128000) score += 20;
      if (m.pricingKnown && m.inputCostPer1MTokensUsd !== null && m.inputCostPer1MTokensUsd <= 0.6) {
        score += 20;
      }
      if (m.provider === 'gemini') score += 15;
    }
    return score;
  }
}

import { ProviderResponseMetadata } from './openai';

export function parseAnthropicResponse(responseBody: any): ProviderResponseMetadata {
  const usage = responseBody?.usage || {};
  const nonCachedInput = Number(usage.input_tokens || 0);
  const cacheCreation = Number(usage.cache_creation_input_tokens || 0);
  const cachedInputTokens = Number(usage.cache_read_input_tokens || 0);
  const outputTokens = Number(usage.output_tokens || 0);

  // Normalize inputTokens to total input tokens (non-cached + cache read)
  // so CostCalculator treats cachedInputTokens uniformly across all providers.
  const inputTokens = nonCachedInput + cacheCreation + cachedInputTokens;

  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    reasoningTokens: 0,
    model: responseBody?.model || 'unknown',
  };
}

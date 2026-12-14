export interface ProviderResponseMetadata {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  model: string;
}

export const parseOpenAIResponse = (responseBody: any): ProviderResponseMetadata => {
  const usage = responseBody?.usage || {};
  const inputTokens = Number(usage.prompt_tokens || usage.input_tokens || 0);
  const outputTokens = Number(usage.completion_tokens || usage.output_tokens || 0);
  const cachedInputTokens = Number(
    usage.prompt_tokens_details?.cached_tokens ||
      usage.input_tokens_details?.cached_tokens ||
      usage.prompt_cache_hit_tokens ||
      0
  );
  const reasoningTokens = Number(
    usage.completion_tokens_details?.reasoning_tokens ||
      usage.output_tokens_details?.reasoning_tokens ||
      0
  );

  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    reasoningTokens,
    model: responseBody?.model || 'unknown',
  };
};

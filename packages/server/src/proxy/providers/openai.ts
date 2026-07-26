export interface ProviderResponseMetadata {
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export const parseOpenAIResponse = (responseBody: any): ProviderResponseMetadata => {
  return {
    inputTokens: responseBody.usage?.prompt_tokens || 0,
    outputTokens: responseBody.usage?.completion_tokens || 0,
    model: responseBody.model || 'unknown',
  };
};

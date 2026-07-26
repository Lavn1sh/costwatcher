export function parseAnthropicResponse(responseBody: any) {
  let inputTokens = 0;
  let outputTokens = 0;
  let model = 'unknown';

  if (responseBody.model) {
    model = responseBody.model;
  }

  if (responseBody.usage) {
    inputTokens = responseBody.usage.input_tokens || 0;
    outputTokens = responseBody.usage.output_tokens || 0;
  }

  return { inputTokens, outputTokens, model };
}

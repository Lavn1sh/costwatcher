import { describe, it, expect } from 'vitest';
import { parseOpenAIResponse } from '../../src/proxy/providers/openai';
import { parseAnthropicResponse } from '../../src/proxy/providers/anthropic';

describe('Provider Response Parsers', () => {
  it('parses standard OpenAI chat completion usage', () => {
    const parsed = parseOpenAIResponse({
      model: 'gpt-4o-2024-08-06',
      usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
    });
    expect(parsed).toEqual({
      model: 'gpt-4o-2024-08-06',
      inputTokens: 120,
      outputTokens: 45,
    });
  });

  it('defaults gracefully when OpenAI usage is absent', () => {
    const parsed = parseOpenAIResponse({ error: { message: 'rate limit' } });
    expect(parsed).toEqual({
      model: 'unknown',
      inputTokens: 0,
      outputTokens: 0,
    });
  });

  it('parses Anthropic messages API usage', () => {
    const parsed = parseAnthropicResponse({
      model: 'claude-3-5-sonnet-20241022',
      usage: { input_tokens: 340, output_tokens: 210 },
    });
    expect(parsed).toEqual({
      model: 'claude-3-5-sonnet-20241022',
      inputTokens: 340,
      outputTokens: 210,
    });
  });
});

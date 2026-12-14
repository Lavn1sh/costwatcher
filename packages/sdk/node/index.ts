import OpenAI from 'openai';

export interface CostWatcherConfig {
  costwatcherUrl: string;
  teamApiKey: string;
  endUserId?: string;
  tags?: Record<string, string>;
}

/**
 * Initializes an OpenAI client configured to route through CostWatcher.
 */
export function createCostWatcherOpenAI(config: CostWatcherConfig, options?: any) {
  const baseUrl = config.costwatcherUrl.replace(/\/+$/, '');
  const tagHeaders: Record<string, string> = {};
  if (config.tags) {
    for (const [key, value] of Object.entries(config.tags)) {
      tagHeaders[`X-CostWatcher-Tag-${key}`] = value;
    }
  }

  return new OpenAI({
    apiKey: 'costwatcher-managed',
    ...options,
    baseURL: `${baseUrl}/proxy/openai/v1`,
    defaultHeaders: {
      ...options?.defaultHeaders,
      'X-CostWatcher-Key': config.teamApiKey,
      ...(config.endUserId ? { 'X-CostWatcher-End-User': config.endUserId } : {}),
      ...tagHeaders,
    }
  });
}

import OpenAI from 'openai';

export interface CostWatcherConfig {
  costwatcherUrl: string;
  teamApiKey: string;
}

/**
 * Initializes an OpenAI client configured to route through CostWatcher.
 */
export function createCostWatcherOpenAI(config: CostWatcherConfig, options?: any) {
  return new OpenAI({
    ...options,
    baseURL: `${config.costwatcherUrl}/v1`,
    defaultHeaders: {
      ...options?.defaultHeaders,
      'Authorization': `Bearer ${config.teamApiKey}`,
      'X-Provider': 'openai' // Custom header if needed by your deployment
    }
  });
}

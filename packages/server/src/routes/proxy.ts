import { Router } from 'express';
import { ProxyService } from '../proxy/proxyService';
import { KeyResolver } from '../proxy/keyResolver';

export const proxyRouter = Router();
const keyResolver = new KeyResolver();
const proxyService = new ProxyService(keyResolver);

const PROVIDERS = ['openai', 'anthropic', 'gemini', 'groq', 'openrouter', 'together', 'deepseek', 'custom'] as const;

for (const provider of PROVIDERS) {
  proxyRouter.all(`/${provider}/*`, async (req, res) => {
    await proxyService.handleRequest(req, res, provider);
  });
}

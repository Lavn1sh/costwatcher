import { Router } from 'express';
import { ProxyService } from '../proxy/proxyService';
import { KeyResolver } from '../proxy/keyResolver';

export const proxyRouter = Router();
const keyResolver = new KeyResolver();
const proxyService = new ProxyService(keyResolver);

// Proxy OpenAI
proxyRouter.all('/openai/*', async (req, res) => {
  await proxyService.handleRequest(req, res, 'openai');
});

// Proxy Anthropic
proxyRouter.all('/anthropic/*', async (req, res) => {
  await proxyService.handleRequest(req, res, 'anthropic');
});

// Proxy Gemini
proxyRouter.all('/gemini/*', async (req, res) => {
  await proxyService.handleRequest(req, res, 'gemini');
});

// Proxy Groq
proxyRouter.all('/groq/*', async (req, res) => {
  await proxyService.handleRequest(req, res, 'groq');
});

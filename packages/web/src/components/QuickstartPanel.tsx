import { useState } from 'react';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { useToast } from '../contexts/ToastContext';

type SnippetTab = 'curl' | 'node' | 'python' | 'anthropic' | 'gemini';

const TABS: { id: SnippetTab; label: string }[] = [
  { id: 'curl', label: 'cURL' },
  { id: 'node', label: 'Node (OpenAI)' },
  { id: 'python', label: 'Python (OpenAI)' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'gemini', label: 'Gemini' },
];

export function QuickstartPanel({ apiKey }: { apiKey?: string | null }) {
  const toast = useToast();
  const [tab, setTab] = useState<SnippetTab>('curl');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const key = apiKey || '<YOUR_COSTWATCHER_TEAM_KEY>';

  const snippets: Record<SnippetTab, string> = {
    curl: `curl ${origin}/proxy/openai/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "X-CostWatcher-Key: ${key}" \\
  -H "X-CostWatcher-Tag-env: production" \\
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "Hello from CostWatcher!"}]
  }'`,
    node: `import OpenAI from "openai";

const openai = new OpenAI({
  baseURL: "${origin}/proxy/openai/v1",
  apiKey: "costwatcher-managed",
  defaultHeaders: {
    "X-CostWatcher-Key": "${key}",
    "X-CostWatcher-Tag-env": "production",
  },
});

const res = await openai.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "Hello!" }],
});`,
    python: `from openai import OpenAI

client = OpenAI(
    base_url="${origin}/proxy/openai/v1",
    api_key="costwatcher-managed",
    default_headers={
        "X-CostWatcher-Key": "${key}",
        "X-CostWatcher-Tag-env": "production",
    },
)

res = client.chat.completions.create(
    model="gpt-4o-mini",
    messages=[{"role": "user", "content": "Hello!"}],
)`,
    anthropic: `curl ${origin}/proxy/anthropic/v1/messages \\
  -H "Content-Type: application/json" \\
  -H "X-CostWatcher-Key: ${key}" \\
  -H "anthropic-version: 2023-06-01" \\
  -d '{
    "model": "claude-3-5-sonnet-20241022",
    "max_tokens": 256,
    "messages": [{"role": "user", "content": "Hello!"}]
  }'`,
    gemini: `curl ${origin}/proxy/gemini/v1beta/models/gemini-2.5-flash:generateContent \\
  -H "Content-Type: application/json" \\
  -H "X-CostWatcher-Key: ${key}" \\
  -d '{
    "contents": [{"parts": [{"text": "Hello from CostWatcher!"}]}]
  }'`,
  };

  const copySnippet = () => {
    navigator.clipboard.writeText(snippets[tab]);
    toast.success('Snippet copied to clipboard');
  };

  return (
    <div style={{ border: '1px solid var(--color-border)', borderRadius: 8, padding: 16, marginTop: 12 }}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center">
          <Text type="body" weight="semibold">Connect Your App (Quickstart)</Text>
          <Button variant="secondary" label="Copy Snippet" onClick={copySnippet} />
        </HStack>
        <HStack gap={1} style={{ flexWrap: 'wrap' }}>
          {TABS.map((t) => (
            <Button
              key={t.id}
              variant={tab === t.id ? 'secondary' : 'ghost'}
              label={t.label}
              onClick={() => setTab(t.id)}
            />
          ))}
        </HStack>
        <pre
          style={{
            margin: 0,
            padding: 12,
            borderRadius: 6,
            backgroundColor: 'var(--color-background-subtle, #111827)',
            color: 'var(--color-text, #e5e7eb)',
            fontSize: 12,
            overflowX: 'auto',
            lineHeight: 1.5,
          }}
        >
          <code>{snippets[tab]}</code>
        </pre>
      </VStack>
    </div>
  );
}

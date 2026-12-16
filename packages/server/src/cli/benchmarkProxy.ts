/**
 * Zero-dependency proxy latency benchmark script.
 * Measures p50 / p95 / p99 latency of requests routed through CostWatcher `/proxy/openai/v1/chat/completions`.
 *
 * Usage:
 *   COSTWATCHER_URL=http://localhost:3000 COSTWATCHER_KEY=cw_... \
 *     BENCH_REQUESTS=100 BENCH_CONCURRENCY=10 \
 *     npm run bench:proxy --workspace=@costwatcher/server
 */

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function runBenchmark() {
  const baseUrl = (process.env.COSTWATCHER_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const apiKey = process.env.COSTWATCHER_KEY || '';
  const totalRequests = Math.max(1, Number(process.env.BENCH_REQUESTS || 100));
  const concurrency = Math.max(1, Number(process.env.BENCH_CONCURRENCY || 10));
  const targetPath = process.env.BENCH_PATH || '/proxy/openai/v1/chat/completions';

  if (!apiKey) {
    console.error('Error: Set COSTWATCHER_KEY=<your-team-key> to run the proxy benchmark.');
    process.exit(1);
  }

  const latencies: number[] = [];
  let succeeded = 0;
  let failed = 0;
  let nextIdx = 0;

  const payload = JSON.stringify({
    model: process.env.BENCH_MODEL || 'gpt-4o-mini',
    messages: [{ role: 'user', content: 'benchmark ping' }],
  });

  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;

      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}${targetPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CostWatcher-Key': apiKey,
            'X-CostWatcher-Tag-bench': 'true',
          },
          body: payload,
        });
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        if (res.ok) succeeded++;
        else failed++;
      } catch {
        latencies.push(performance.now() - t0);
        failed++;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker()));

  const totalSec = (performance.now() - startedAt) / 1000;
  const sorted = [...latencies].sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length);

  console.log('\nCostWatcher Proxy Benchmark Summary');
  console.log('-----------------------------------');
  console.log(`Target:       ${baseUrl}${targetPath}`);
  console.log(`Requests:     ${totalRequests} (concurrency: ${concurrency})`);
  console.log(`Succeeded:    ${succeeded} | Failed: ${failed}`);
  console.log(`Throughput:   ${(totalRequests / Math.max(0.001, totalSec)).toFixed(1)} req/s`);
  console.log(`Latency avg:  ${avg.toFixed(2)} ms`);
  console.log(`Latency p50:  ${percentile(sorted, 50).toFixed(2)} ms`);
  console.log(`Latency p95:  ${percentile(sorted, 95).toFixed(2)} ms`);
  console.log(`Latency p99:  ${percentile(sorted, 99).toFixed(2)} ms\n`);
}

runBenchmark().catch((err) => {
  console.error(err);
  process.exit(1);
});

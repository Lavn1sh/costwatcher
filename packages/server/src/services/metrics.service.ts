import { ingestionQueue } from '../jobs/queue';
import { RealtimeService } from './realtime.service';

const LATENCY_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 15000, 60000];

const proxyRequestCounters = new Map<string, number>();
let cacheHits = 0;
let cacheMisses = 0;
const latencyBucketCounts = new Array<number>(LATENCY_BUCKETS_MS.length).fill(0);
let latencySumMs = 0;
let latencyCount = 0;

function escapeLabel(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function statusClass(statusCode: number): string {
  if (statusCode >= 500) return '5xx';
  if (statusCode >= 400) return '4xx';
  if (statusCode >= 300) return '3xx';
  if (statusCode >= 200) return '2xx';
  return 'other';
}

export class MetricsService {
  static recordProxyRequest(provider: string, statusCode: number, latencyMs: number): void {
    const key = `${provider}|${statusClass(statusCode)}`;
    proxyRequestCounters.set(key, (proxyRequestCounters.get(key) || 0) + 1);

    const safeLatency = Math.max(0, Number.isFinite(latencyMs) ? latencyMs : 0);
    latencySumMs += safeLatency;
    latencyCount += 1;
    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
      if (safeLatency <= LATENCY_BUCKETS_MS[i]) {
        latencyBucketCounts[i] += 1;
      }
    }
  }

  static recordCacheResult(hit: boolean): void {
    if (hit) cacheHits += 1;
    else cacheMisses += 1;
  }

  static resetForTesting(): void {
    proxyRequestCounters.clear();
    cacheHits = 0;
    cacheMisses = 0;
    latencyBucketCounts.fill(0);
    latencySumMs = 0;
    latencyCount = 0;
  }

  static async renderPrometheusMetrics(): Promise<string> {
    const lines: string[] = [];

    lines.push('# HELP costwatcher_process_uptime_seconds Process uptime in seconds.');
    lines.push('# TYPE costwatcher_process_uptime_seconds gauge');
    lines.push(`costwatcher_process_uptime_seconds ${Math.floor(process.uptime())}`);

    lines.push('# HELP costwatcher_process_resident_memory_bytes Resident memory size in bytes.');
    lines.push('# TYPE costwatcher_process_resident_memory_bytes gauge');
    lines.push(`costwatcher_process_resident_memory_bytes ${process.memoryUsage().rss}`);

    lines.push('# HELP costwatcher_sse_clients Active real-time SSE dashboard subscribers.');
    lines.push('# TYPE costwatcher_sse_clients gauge');
    lines.push(`costwatcher_sse_clients ${RealtimeService.getActiveSubscriberCount()}`);

    lines.push('# HELP costwatcher_proxy_requests_total Total LLM proxy requests handled.');
    lines.push('# TYPE costwatcher_proxy_requests_total counter');
    for (const [key, count] of proxyRequestCounters.entries()) {
      const [provider, sc] = key.split('|');
      lines.push(
        `costwatcher_proxy_requests_total{provider="${escapeLabel(provider)}",status_class="${escapeLabel(sc)}"} ${count}`
      );
    }

    lines.push('# HELP costwatcher_proxy_cache_total Exact-match prompt cache lookups.');
    lines.push('# TYPE costwatcher_proxy_cache_total counter');
    lines.push(`costwatcher_proxy_cache_total{result="hit"} ${cacheHits}`);
    lines.push(`costwatcher_proxy_cache_total{result="miss"} ${cacheMisses}`);

    lines.push('# HELP costwatcher_proxy_latency_ms End-to-end proxy request duration in milliseconds.');
    lines.push('# TYPE costwatcher_proxy_latency_ms histogram');
    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
      lines.push(`costwatcher_proxy_latency_ms_bucket{le="${LATENCY_BUCKETS_MS[i]}"} ${latencyBucketCounts[i]}`);
    }
    lines.push(`costwatcher_proxy_latency_ms_bucket{le="+Inf"} ${latencyCount}`);
    lines.push(`costwatcher_proxy_latency_ms_sum ${latencySumMs}`);
    lines.push(`costwatcher_proxy_latency_ms_count ${latencyCount}`);

    try {
      const counts = await ingestionQueue.getJobCounts('waiting', 'active', 'failed', 'delayed');
      lines.push('# HELP costwatcher_ingestion_queue_jobs BullMQ ingestion queue jobs by state.');
      lines.push('# TYPE costwatcher_ingestion_queue_jobs gauge');
      for (const state of ['waiting', 'active', 'failed', 'delayed'] as const) {
        lines.push(`costwatcher_ingestion_queue_jobs{state="${state}"} ${counts[state] || 0}`);
      }
    } catch {
      // Skip queue metrics if Redis is temporarily unreachable
    }

    return `${lines.join('\n')}\n`;
  }
}

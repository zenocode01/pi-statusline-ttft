import type { MessageUpdateEvent } from "@earendil-works/pi-coding-agent";

type AssistantStreamEvent = MessageUpdateEvent["assistantMessageEvent"];

interface StreamUsageLike {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

/** Per-request streaming performance: prefill latency, prefill throughput, and generation throughput. */
export interface RequestPerformance {
  /** Monotonic timestamp (`performance.now()`) of the model request start. */
  startedAt: number;
  /** Prompt tokens for the request; provider-reported when available, otherwise the estimated context size. */
  promptTokens: number;
  /** Monotonic timestamp of the first streamed content event. */
  firstTokenAt?: number;
  /** Monotonic timestamp of the most recent streamed content event. */
  lastTokenAt?: number;
  /** Characters streamed so far, used to estimate output tokens until the provider reports usage. */
  streamedChars: number;
  usage?: StreamUsageLike;
  /** Time from request start to the first streamed token, i.e. prefill latency. */
  ttftMs?: number;
  /** Prompt tokens divided by prefill latency. */
  prefillRate?: number;
  /** Output tokens divided by streaming duration. */
  outputRate?: number;
  /** Whether the request is still streaming. */
  active: boolean;
}

const CONTENT_START_EVENTS = new Set(["text_start", "thinking_start", "toolcall_start"]);
const CHARS_PER_TOKEN = 4;

export function beginRequestPerformance(promptTokens: number, previous?: RequestPerformance): RequestPerformance {
  return {
    startedAt: performance.now(),
    promptTokens: promptTokens > 0 ? promptTokens : (previous?.promptTokens ?? 0),
    firstTokenAt: undefined,
    lastTokenAt: undefined,
    streamedChars: 0,
    usage: undefined,
    ttftMs: undefined,
    prefillRate: previous?.prefillRate,
    outputRate: previous?.outputRate,
    active: true,
  };
}

export function recordStreamPerformance(
  perf: RequestPerformance | undefined,
  streamEvent: AssistantStreamEvent,
): void {
  if (!perf) return;
  const delta = "delta" in streamEvent ? streamEvent.delta : undefined;
  if (typeof delta === "string" || CONTENT_START_EVENTS.has(streamEvent.type)) {
    const now = performance.now();
    if (perf.firstTokenAt === undefined) {
      perf.firstTokenAt = now;
      perf.ttftMs = now - perf.startedAt;
    }
    if (typeof delta === "string") perf.streamedChars += delta.length;
    perf.lastTokenAt = now;
  }

  const partial = "partial" in streamEvent ? streamEvent.partial : undefined;
  const usage = partial?.usage as StreamUsageLike | undefined;
  if (usage) {
    perf.usage = usage;
    const promptTokens = (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
    if (promptTokens > 0) perf.promptTokens = promptTokens;
  }
  updatePerformanceRates(perf);
}

export function finalizeRequestPerformance(perf: RequestPerformance): void {
  perf.active = false;
  updatePerformanceRates(perf);
}

function updatePerformanceRates(perf: RequestPerformance): void {
  if (perf.firstTokenAt === undefined) return;
  if (perf.ttftMs !== undefined && perf.ttftMs > 0 && perf.promptTokens > 0) {
    perf.prefillRate = perf.promptTokens / (perf.ttftMs / 1000);
  }
  const reportedOutput = perf.usage?.output ?? 0;
  const outputTokens = reportedOutput > 0 ? reportedOutput : perf.streamedChars / CHARS_PER_TOKEN;
  const generationMs = (perf.lastTokenAt ?? perf.firstTokenAt) - perf.firstTokenAt;
  if (outputTokens > 0 && generationMs > 0) perf.outputRate = outputTokens / (generationMs / 1000);
}

export function formatDuration(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1_000)
    .toString()
    .padStart(2, "0");
  return `${minutes}m${seconds}s`;
}

export function formatTokenRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return "0";
  if (rate >= 1_000_000) return `${(rate / 1_000_000).toFixed(1)}m`;
  if (rate >= 1_000) return `${(rate / 1_000).toFixed(1)}k`;
  if (rate >= 100) return rate.toFixed(0);
  return rate.toFixed(1);
}

export function tokenRateColor(rate: number): "success" | "accent" | "warning" {
  if (!Number.isFinite(rate)) return "warning";
  if (rate >= 60) return "success";
  if (rate >= 20) return "accent";
  return "warning";
}

// Smoke test for the local ttft/prefill/speed statusline patch.
// Simulates one streaming request and checks the three numbers + their formatting.
//
// node refuses to strip types inside node_modules, so copy the module under test
// out to a scratch dir first and import it from there.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, "..");
const scratch = join(here, ".smoke");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
cpSync(join(pkg, "src", "performance.ts"), join(scratch, "performance.ts"));

const {
  beginRequestPerformance,
  recordStreamPerformance,
  finalizeRequestPerformance,
  formatDuration,
  formatTokenRate,
  tokenRateColor,
} = await import(pathToFileURL(join(scratch, "performance.ts")).href);
rmSync(scratch, { recursive: true, force: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROMPT_TOKENS = 42_000;
let perf = beginRequestPerformance(PROMPT_TOKENS);

// 300 ms of "prefill" before the first token arrives
await sleep(300);
recordStreamPerformance(perf, { type: "thinking_start", contentIndex: 0 });

// then stream ~1200 chars of output over ~600 ms
for (let i = 0; i < 12; i++) {
  await sleep(50);
  recordStreamPerformance(perf, { type: "thinking_delta", contentIndex: 0, delta: "x".repeat(100) });
}
recordStreamPerformance(perf, { type: "text_start", contentIndex: 1 });
recordStreamPerformance(perf, { type: "text_delta", contentIndex: 1, delta: "hello world" });

finalizeRequestPerformance(perf);

const out = {
  ttftMs: Math.round(perf.ttftMs ?? -1),
  ttftText: formatDuration(perf.ttftMs ?? 0),
  prefillRate: Math.round(perf.prefillRate ?? -1),
  prefillText: formatTokenRate(perf.prefillRate ?? 0),
  outputRate: Math.round(perf.outputRate ?? -1),
  speedText: formatTokenRate(perf.outputRate ?? 0),
  speedColor: tokenRateColor(perf.outputRate ?? 0),
  active: perf.active,
  promptTokens: perf.promptTokens,
};

// Expectations: ttft ~300ms, prefill ~42000/0.3 = 140k tok/s, output ~305 tokens / 0.6s ~ 500 tok/s
const fail = [];
if (out.ttftMs < 250 || out.ttftMs > 500) fail.push(`ttft out of range: ${out.ttftMs}ms`);
if (out.prefillRate < 80_000 || out.prefillRate > 200_000) fail.push(`prefill rate out of range: ${out.prefillRate}`);
if (out.outputRate < 200 || out.outputRate > 900) fail.push(`output rate out of range: ${out.outputRate}`);
if (out.active !== false) fail.push("request still marked active after finalize");
if (!out.ttftText || !out.prefillText || !out.speedText) fail.push("a formatter returned empty text");

console.log(JSON.stringify(out, null, 1));
if (fail.length) {
  console.log("SMOKE FAIL:\n  " + fail.join("\n  "));
  process.exitCode = 1;
} else {
  console.log("SMOKE OK: ttft / prefill / speed all compute and format");
}

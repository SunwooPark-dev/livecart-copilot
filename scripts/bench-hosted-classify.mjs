// 20-call hosted latency run for /api/classify, mimicking the browser chain:
// tier=primary (Carbon, client abort 8 s) -> tier=lite (flash-lite, client abort 9 s).
// After Carbon fails it is skipped for 60 s, as in src/ai/proxyCloud.ts.
// Usage: node scripts/bench-hosted-classify.mjs [baseUrl] [calls] [spacingMs]
const base = process.argv[2] ?? "https://livecart-copilot.vercel.app";
const calls = Number(process.argv[3] ?? 20);
const spacing = Number(process.argv[4] ?? 4500);
const comments = [
  "2 x Jacket please!",
  "Does the Wool Cardigan come in medium?",
  "[NAME], [PHONE], send 1 Leather Bag to [ADDRESS]",
  "FREE FOLLOWERS click bit.ly/xyz",
  "I'll take the Vintage Coat",
];
async function tier(prompt, t, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const r = await fetch(`${base}/api/classify`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ prompt, tier: t }),
      signal: ctl.signal,
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && j.ok, status: r.status, model: j.model ?? null, ms: performance.now() - t0 };
  } catch (e) {
    return { ok: false, status: e.name === "AbortError" ? "client-timeout" : "network", ms: performance.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
let carbonSkipUntil = 0;
const rows = [];
for (let i = 0; i < calls; i++) {
  const prompt = `Comment:\n${comments[i % comments.length]}`;
  const t0 = performance.now();
  let route = "failed", model = null, steps = [];
  if (Date.now() >= carbonSkipUntil) {
    const p = await tier(prompt, "primary", 8000);
    steps.push(`carbon:${p.status}:${Math.round(p.ms)}`);
    if (p.ok) { route = "proxy-carbon"; model = p.model; } else carbonSkipUntil = Date.now() + 60_000;
  } else steps.push("carbon:skipped");
  if (route === "failed") {
    const l = await tier(prompt, "lite", 9000);
    steps.push(`lite:${l.status}:${Math.round(l.ms)}`);
    if (l.ok) { route = "proxy-flash-lite"; model = l.model; }
  }
  const ms = Math.round(performance.now() - t0);
  rows.push({ i: i + 1, route, model, ms, steps: steps.join(" ") });
  console.log(JSON.stringify(rows.at(-1)));
  if (i < calls - 1) await new Promise((r) => setTimeout(r, spacing));
}
const all = rows.map((r) => r.ms);
const byRoute = {};
for (const r of rows) (byRoute[r.route] ??= []).push(r.ms);
console.log("SUMMARY", JSON.stringify({
  base, calls, at: new Date().toString(),
  endToEnd: { p50: pct(all, 50), p95: pct(all, 95), max: Math.max(...all) },
  byRoute: Object.fromEntries(Object.entries(byRoute).map(([k, v]) => [k, { n: v.length, p50: pct(v, 50), p95: pct(v, 95) }])),
}));

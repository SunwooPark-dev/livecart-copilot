import type { IncomingMessage, ServerResponse } from "node:http";
import { createGeminiCaller } from "./lib/callGemini.js";
import { corsHeaders, handleClassify } from "./lib/handleClassify.js";
import { createRateStore } from "./lib/proxyCore.js";

export const config = { maxDuration: 30 };
export const maxDuration = 30;
// Per-tier server timeouts (7 s / 8 s) keep every request well under this limit.

const store = createRateStore();

function vercelHosts(): string[] {
  const hosts = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean) as string[];
  return hosts.map((host) => (host.startsWith("http") ? host : `https://${host}`));
}

function headerOf(req: IncomingMessage | Request, name: string): string | null {
  const headers = req.headers as { get?: (key: string) => string | null } & Record<string, string | string[] | undefined>;
  if (typeof headers.get === "function") return headers.get(name);
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function clientIp(req: IncomingMessage | Request): string {
  const forwarded = headerOf(req, "x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return headerOf(req, "x-real-ip") || "unknown";
}

async function readNodeBody(req: IncomingMessage): Promise<unknown> {
  const maybe = (req as IncomingMessage & { body?: unknown }).body;
  if (maybe !== undefined && maybe !== null) {
    if (typeof maybe === "string") {
      try {
        return JSON.parse(maybe);
      } catch {
        return null;
      }
    }
    if (typeof maybe === "object") return maybe;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readWebBody(req: Request): Promise<unknown> {
  const raw = await req.text();
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function run(method: string, req: IncomingMessage | Request, body: unknown) {
  const apiKey = process.env.GEMINI_API_KEY;
  return handleClassify({
    method,
    origin: headerOf(req, "origin"),
    referer: headerOf(req, "referer"),
    ip: clientIp(req),
    body,
    apiKey,
    extras: vercelHosts(),
    store,
    log: (entry) => console.log(JSON.stringify({ classify: entry })),
    callModel: apiKey ? createGeminiCaller(apiKey) : async () => ({ text: "" }),
  });
}

function asWebResponse(result: Awaited<ReturnType<typeof handleClassify>>): Response {
  const headers = corsHeaders(result.allowOrigin);
  headers["content-type"] = "application/json; charset=utf-8";
  return new Response(Object.keys(result.body).length ? JSON.stringify(result.body) : null, {
    status: result.status,
    headers,
  });
}

export default async function handler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse,
): Promise<void> {
  try {
    const result = await run(req.method ?? "GET", req, req.method === "POST" ? await readNodeBody(req) : null);
    for (const [name, value] of Object.entries(corsHeaders(result.allowOrigin))) {
      res.setHeader(name, value);
    }
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.statusCode = result.status;
    res.end(Object.keys(result.body).length ? JSON.stringify(result.body) : "");
  } catch {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "unavailable", fallback: true }));
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    return asWebResponse(await run("POST", request, await readWebBody(request)));
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "unavailable", fallback: true }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
}

export async function OPTIONS(request: Request): Promise<Response> {
  return asWebResponse(await run("OPTIONS", request, null));
}

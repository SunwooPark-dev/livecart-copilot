import { createGeminiCaller } from "./lib/callGemini";
import { corsHeaders, handleClassify } from "./lib/handleClassify";
import { createRateStore } from "./lib/proxyCore";

export const config = { maxDuration: 30 };
export const maxDuration = 30;

const store = createRateStore();

function vercelHosts(): string[] {
  const hosts = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean) as string[];
  return hosts.map((host) => (host.startsWith("http") ? host : `https://${host}`));
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "unknown";
}

async function readBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function handle(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  const result = await handleClassify({
    method: request.method,
    origin: request.headers.get("origin"),
    referer: request.headers.get("referer"),
    ip: clientIp(request),
    body: request.method === "POST" ? await readBody(request) : null,
    apiKey,
    extras: vercelHosts(),
    store,
    callModel: apiKey ? createGeminiCaller(apiKey) : async () => ({ text: "" }),
  });
  const headers = corsHeaders(result.allowOrigin);
  headers["content-type"] = "application/json; charset=utf-8";
  return new Response(Object.keys(result.body).length ? JSON.stringify(result.body) : null, {
    status: result.status,
    headers,
  });
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handle(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}

export default async function handler(req: Request): Promise<Response> {
  return handle(req);
}

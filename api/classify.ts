import { createGeminiCaller } from "./lib/callGemini";
import { corsHeaders, handleClassify } from "./lib/handleClassify";
import { createRateStore } from "./lib/proxyCore";

export const config = { maxDuration: 30 };

const store = createRateStore();

type NodeReq = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type NodeRes = {
  status: (code: number) => NodeRes;
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
};

function header(req: NodeReq, name: string): string | null {
  const value = req.headers[name] ?? req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function clientIp(req: NodeReq): string {
  const forwarded = header(req, "x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return header(req, "x-real-ip") || "unknown";
}

function vercelHosts(): string[] {
  const hosts = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean) as string[];
  return hosts.map((host) => (host.startsWith("http") ? host : `https://${host}`));
}

async function readBody(req: NodeReq): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") {
      try {
        return JSON.parse(req.body);
      } catch {
        return null;
      }
    }
    return req.body;
  }
  return null;
}

export default async function handler(req: NodeReq, res: NodeRes): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY;
  const result = await handleClassify({
    method: req.method ?? "GET",
    origin: header(req, "origin"),
    referer: header(req, "referer"),
    ip: clientIp(req),
    body: await readBody(req),
    apiKey,
    extras: vercelHosts(),
    store,
    callModel: apiKey ? createGeminiCaller(apiKey) : async () => ({ text: "" }),
  });
  for (const [name, value] of Object.entries(corsHeaders(result.allowOrigin))) {
    res.setHeader(name, value);
  }
  res.status(result.status).end(Object.keys(result.body).length ? JSON.stringify(result.body) : "");
}

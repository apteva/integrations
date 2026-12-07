import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import nanogpt from "../src/apps/nano-gpt.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

type Captured = { url: URL; method: string; headers: Headers; body: string };

const requests: Captured[] = [];
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      requests.push({ url: new URL(req.url), method: req.method, headers: req.headers, body: await req.text() });
      return Response.json({ ok: true });
    },
  });
});
afterAll(() => server.stop(true));

async function run(name: string, input: Record<string, unknown>) {
  const tool = nanogpt.tools.find((t) => t.name === name) as AppToolTemplate | undefined;
  if (!tool) throw new Error(`missing tool ${name}`);
  requests.length = 0;
  const result = await executeTool({
    app: { ...nanogpt, base_url: `http://127.0.0.1:${server.port}/api` } as AppTemplate,
    tool,
    credentials: { fields: { token: "sk-nano-test" } },
    input,
  });
  expect(result.success).toBe(true);
  expect(requests).toHaveLength(1);
  const req = requests[0];
  expect(req.headers.get("authorization")).toBe("Bearer sk-nano-test");
  return req;
}

describe("NanoGPT catalog", () => {
  test("has a dot-free name, Bearer token auth and unique snake_case tools", () => {
    expect(nanogpt.slug).toBe("nano-gpt");
    expect(nanogpt.name).not.toContain(".");
    expect(nanogpt.base_url).toBe("https://api.nano-gpt.com/api");
    expect(nanogpt.auth.headers.Authorization).toBe("Bearer {{token}}");
    const names = nanogpt.tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  test("chat_completion sends NanoGPT extras in the body and X-Provider as a header", async () => {
    const body = {
      model: "moonshotai/kimi-latest",
      messages: [{ role: "user", content: "Hi" }],
      models: ["deepseek/deepseek-v4-flash-latest"],
      web_search: true,
      reasoning_effort: "high",
      min_p: 0.05,
    };
    const req = await run("chat_completion", { ...body, x_provider: "together", x_billing_mode: "paygo" });
    expect(req.method).toBe("POST");
    expect(req.url.pathname).toBe("/api/v1/chat/completions");
    expect(req.headers.get("x-provider")).toBe("together");
    expect(req.headers.get("x-billing-mode")).toBe("paygo");
    expect(JSON.parse(req.body)).toEqual(body);
  });

  test("list_models sends detailed as a query param", async () => {
    const req = await run("list_models", { detailed: true });
    expect(req.method).toBe("GET");
    expect(req.url.pathname).toBe("/api/v1/models");
    expect(req.url.searchParams.get("detailed")).toBe("true");
  });

  test("check_balance posts to /check-balance with x-api-key too", async () => {
    const req = await run("check_balance", {});
    expect(req.method).toBe("POST");
    expect(req.url.pathname).toBe("/api/check-balance");
    expect(req.headers.get("x-api-key")).toBe("sk-nano-test");
  });

  test("get_video_status polls the unified status endpoint", async () => {
    const req = await run("get_video_status", { requestId: "vid_m1abc123def456" });
    expect(req.method).toBe("GET");
    expect(req.url.pathname).toBe("/api/video/status");
    expect(Object.fromEntries(req.url.searchParams)).toEqual({ requestId: "vid_m1abc123def456" });
  });

  test("get_usage passes the date range in the query string", async () => {
    const req = await run("get_usage", { from: "2026-05-01", to: "2026-05-31", group_by: "model" });
    expect(req.url.pathname).toBe("/api/v1/usage");
    expect(Object.fromEntries(req.url.searchParams)).toEqual({ from: "2026-05-01", to: "2026-05-31", group_by: "model" });
  });
});

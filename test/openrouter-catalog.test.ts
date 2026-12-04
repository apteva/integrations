import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import openrouter from "../src/apps/openrouter.json";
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
  const tool = openrouter.tools.find((t) => t.name === name) as AppToolTemplate | undefined;
  if (!tool) throw new Error(`missing tool ${name}`);
  requests.length = 0;
  const result = await executeTool({
    app: { ...openrouter, base_url: `http://127.0.0.1:${server.port}/api/v1` } as AppTemplate,
    tool,
    credentials: { fields: { token: "sk-or-v1-test" } },
    input,
  });
  expect(result.success).toBe(true);
  expect(requests).toHaveLength(1);
  const req = requests[0];
  expect(req.headers.get("authorization")).toBe("Bearer sk-or-v1-test");
  return req;
}

describe("OpenRouter catalog", () => {
  test("uses the openrouter slug, Bearer token auth and unique snake_case tools", () => {
    expect(openrouter.slug).toBe("openrouter");
    expect(openrouter.base_url).toBe("https://openrouter.ai/api/v1");
    expect(openrouter.auth.credential_fields.map((f) => f.name)).toEqual(["token"]);
    const names = openrouter.tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
    const chat = openrouter.tools.find((t) => t.name === "chat_completion")!;
    expect(chat.input_schema.properties).not.toHaveProperty("stream");
  });

  test("chat_completion sends routing extras in the body and attribution headers", async () => {
    const body = {
      model: "openai/gpt-4",
      models: ["anthropic/claude-3.5-sonnet"],
      messages: [{ role: "user", content: "Hi" }],
      provider: { order: ["openai"], allow_fallbacks: false, sort: "price" },
      reasoning: { effort: "high" },
      plugins: [{ id: "web" }],
      response_format: { type: "json_schema", json_schema: { name: "x", schema: { type: "object" } } },
      top_k: 40,
    };
    const req = await run("chat_completion", { ...body, http_referer: "https://example.com", x_title: "Example App" });
    expect(req.method).toBe("POST");
    expect(req.url.pathname).toBe("/api/v1/chat/completions");
    expect(req.headers.get("http-referer")).toBe("https://example.com");
    expect(req.headers.get("x-title")).toBe("Example App");
    expect(JSON.parse(req.body)).toEqual(body);
  });

  test("get_generation puts the id in the query string", async () => {
    const req = await run("get_generation", { id: "gen-123" });
    expect(req.method).toBe("GET");
    expect(req.url.pathname).toBe("/api/v1/generation");
    expect(Object.fromEntries(req.url.searchParams)).toEqual({ id: "gen-123" });
  });

  test("list_model_endpoints fills author and slug path params", async () => {
    const req = await run("list_model_endpoints", { author: "openai", slug: "gpt-4" });
    expect(req.method).toBe("GET");
    expect(req.url.pathname).toBe("/api/v1/models/openai/gpt-4/endpoints");
  });

  test("list_models forwards filters as query params", async () => {
    const req = await run("list_models", { output_modalities: "image", supported_parameters: "tools" });
    expect(req.url.pathname).toBe("/api/v1/models");
    expect(Object.fromEntries(req.url.searchParams)).toEqual({ output_modalities: "image", supported_parameters: "tools" });
  });

  test("key management create and update hit /keys", async () => {
    let req = await run("create_key", { name: "agent key", limit: 10, limit_reset: "monthly" });
    expect(req.method).toBe("POST");
    expect(req.url.pathname).toBe("/api/v1/keys");
    expect(JSON.parse(req.body)).toEqual({ name: "agent key", limit: 10, limit_reset: "monthly" });

    req = await run("update_key", { hash: "abc123", disabled: true });
    expect(req.method).toBe("PATCH");
    expect(req.url.pathname).toBe("/api/v1/keys/abc123");
    expect(JSON.parse(req.body)).toEqual({ disabled: true });
  });
});

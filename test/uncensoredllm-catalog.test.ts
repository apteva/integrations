import { expect, test } from "bun:test";
import app from "../src/apps/uncensoredllm.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("uncensoredllm builds chat, account, media, batch and admin requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: u.search, b: await r.text(),
        auth: r.headers.get("Authorization"), ct: r.headers.get("Content-Type"),
        session: r.headers.get("x-session-id"), redact: r.headers.get("x-redact"),
        cache: r.headers.get("x-response-cache"), av: r.headers.get("anthropic-version"),
      });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(t => t.name === name) as AppToolTemplate;
      if (!tool) throw new Error(`missing tool ${name}`);
      return executeTool({
        app: { ...app, base_url: base } as AppTemplate,
        tool,
        credentials: { fields: { token: "sk-ullm-live-test" } },
        input,
      });
    };

    const messages = [{ role: "user", content: "Hello" }];
    expect((await run("chat_completion", {
      model: "glm-5.3-uncensored", messages, max_tokens: 128, models: ["kimi-k3-uncensored"],
      transforms: ["middle-out"], routing: "latency", session_id_header: "chat-42", redact: "secrets", response_cache: "on",
    })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/v1/chat/completions", q: "", auth: "Bearer sk-ullm-live-test", session: "chat-42", redact: "secrets", cache: "on" });
    expect(JSON.parse(reqs[0].b)).toEqual({ model: "glm-5.3-uncensored", messages, max_tokens: 128, models: ["kimi-k3-uncensored"], transforms: ["middle-out"], routing: "latency" });

    expect((await run("create_message", { model: "glm-5.3-uncensored", max_tokens: 64, messages, anthropic_version: "2023-06-01" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/messages", av: "2023-06-01", auth: "Bearer sk-ullm-live-test" });
    expect(JSON.parse(reqs[1].b)).toEqual({ model: "glm-5.3-uncensored", max_tokens: 64, messages });

    expect((await run("get_credits", {})).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/v1/credits", q: "", auth: "Bearer sk-ullm-live-test" });

    expect((await run("list_generations", { kind: "video", status: "succeeded", limit: 5 })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "GET", p: "/v1/generations" });
    expect(Object.fromEntries(new URLSearchParams(reqs[3].q))).toEqual({ kind: "video", status: "succeeded", limit: "5" });

    expect((await run("get_request", { request_id: "req_abc123" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "GET", p: "/v1/requests/req_abc123", q: "" });

    expect((await run("cancel_batch", { batch_id: "batch_0123456789abcdef01234567" })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "POST", p: "/v1/batches/batch_0123456789abcdef01234567/cancel" });

    expect((await run("update_key", { key_id: "k7m2p4q8r9s1", status: "revoked", budget_usd: 5 })).success).toBe(true);
    expect(reqs[6]).toMatchObject({ m: "PATCH", p: "/v1/keys/k7m2p4q8r9s1" });
    expect(JSON.parse(reqs[6].b)).toEqual({ status: "revoked", budget_usd: 5 });

    expect((await run("transcribe_audio", { file: "data:audio/mpeg;base64,SUQz", filename: "a.mp3", model: "whisper-large-v3-turbo", language: "en" })).success).toBe(true);
    expect(reqs[7]).toMatchObject({ m: "POST", p: "/v1/audio/transcriptions" });
    expect(reqs[7].ct).toContain("multipart/form-data");
    expect(reqs[7].b).toContain('name="model"');
    expect(reqs[7].b).toContain("whisper-large-v3-turbo");
    expect(reqs[7].b).toContain('name="file"');
  } finally {
    server.stop(true);
  }
});

test("uncensoredllm catalog tools are unique and path params are declared", () => {
  const names = app.tools.map(t => t.name);
  expect(new Set(names).size).toBe(names.length);
  for (const tool of app.tools) {
    const props = (tool.input_schema as any).properties || {};
    for (const m of tool.path.matchAll(/\{(\w+)\}/g)) expect(props[m[1]]).toBeDefined();
  }
});

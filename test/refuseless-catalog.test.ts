import { expect, test } from "bun:test";
import app from "../src/apps/refuseless.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("refuseless builds inference, catalog and billing requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: u.search, b: await r.text(),
        auth: r.headers.get("Authorization"), idem: r.headers.get("Idempotency-Key"),
      });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}/v1`;
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(t => t.name === name) as AppToolTemplate;
      if (!tool) throw new Error(`missing tool ${name}`);
      return executeTool({
        app: { ...app, base_url: base } as AppTemplate,
        tool,
        credentials: { fields: { token: "abl_test" } },
        input,
      });
    };

    const messages = [{ role: "user", content: "Write a tight system prompt." }];
    expect((await run("chat_completion", { model: "glm-5.3-abliterated", messages, max_tokens: 512, reasoning_effort: "high", prompt_cache_key: "conv-1" })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/v1/chat/completions", q: "", auth: "Bearer abl_test" });
    expect(JSON.parse(reqs[0].b)).toEqual({ model: "glm-5.3-abliterated", messages, max_tokens: 512, reasoning_effort: "high", prompt_cache_key: "conv-1" });

    expect((await run("create_response", { model: "glm-5.3-abliterated", input: "hi", instructions: "Be concise.", max_output_tokens: 64 })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/responses", auth: "Bearer abl_test" });
    expect(JSON.parse(reqs[1].b)).toEqual({ model: "glm-5.3-abliterated", input: "hi", instructions: "Be concise.", max_output_tokens: 64 });

    expect((await run("get_model", { model: "glm-5.3-abliterated" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/v1/models/glm-5.3-abliterated", q: "" });

    expect((await run("get_credits", { since: 1793836800 })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "GET", p: "/v1/credits", q: "?since=1793836800", auth: "Bearer abl_test" });

    expect((await run("create_top_up", { amount: 50, method: "usdt-tron", idempotency_key: "7d0c3b1e" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "POST", p: "/v1/top-ups", idem: "7d0c3b1e" });
    expect(JSON.parse(reqs[4].b)).toEqual({ amount: 50, method: "usdt-tron" });

    expect((await run("get_top_up", { id: "tu_abc" })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "GET", p: "/v1/top-ups/tu_abc", q: "" });
  } finally {
    server.stop(true);
  }
});

import { expect, test } from "bun:test";
import app from "../src/apps/abliteration-ai.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("abliteration-ai builds inference and admin requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: u.search, b: await r.text(),
        auth: r.headers.get("Authorization"),
        session: r.headers.get("x-abliteration-session-id"),
        idem: r.headers.get("Idempotency-Key"),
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
        credentials: { fields: { token: "ak_test" } },
        input,
      });
    };

    const messages = [{ role: "user", content: [
      { type: "text", text: "What is this?" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ] }];
    expect((await run("chat_completion", {
      model: "abliterated-model-large-flash", messages, reasoning_effort: "none",
      web_search_options: { search_context_size: "low" }, session_id: "conv_1",
    })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/v1/chat/completions", q: "", auth: "Bearer ak_test", session: "conv_1" });
    expect(JSON.parse(reqs[0].b)).toEqual({
      model: "abliterated-model-large-flash", messages, reasoning_effort: "none",
      web_search_options: { search_context_size: "low" },
    });

    expect((await run("create_message", { model: "abliterated-model", max_tokens: 256, messages: [{ role: "user", content: "hi" }], output_config: { effort: "high" } })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/messages", auth: "Bearer ak_test", session: null });
    expect(JSON.parse(reqs[1].b)).toEqual({ model: "abliterated-model", max_tokens: 256, messages: [{ role: "user", content: "hi" }], output_config: { effort: "high" } });

    expect((await run("list_models", {})).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/v1/models", q: "" });

    expect((await run("get_completion_usage", { start_time: 1764806400, bucket_width: "1h", project_ids: ["p1", "p2"] })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "GET", p: "/v1/organization/usage/completions", q: "?start_time=1764806400&bucket_width=1h&project_ids=p1&project_ids=p2" });

    expect((await run("create_project_api_key", { project_id: "proj_1", idempotency_key: "create-key-0001", name: "backend" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "POST", p: "/v1/organization/projects/proj_1/api_keys", idem: "create-key-0001" });
    expect(JSON.parse(reqs[4].b)).toEqual({ name: "backend" });

    expect((await run("revoke_project_api_key", { project_id: "proj_1", api_key_id: "key_9" })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "DELETE", p: "/v1/organization/projects/proj_1/api_keys/key_9", q: "" });
  } finally {
    server.stop(true);
  }
});

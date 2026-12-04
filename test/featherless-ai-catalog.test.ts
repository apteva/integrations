import { expect, test } from "bun:test";
import app from "../src/apps/featherless-ai.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("featherless-ai builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, raw: r.url, q: u.searchParams, b: await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { token: "fk" } },
        input,
      });

    const chat = {
      model: "Qwen/Qwen3-32B",
      messages: [{ role: "user", content: "Hi" }],
      top_k: 40,
      min_p: 0.05,
      repetition_penalty: 1.1,
      chat_template_kwargs: { enable_thinking: false },
    };
    expect((await run("chat_completion", chat)).success).toBe(true);
    expect(reqs[0].m).toBe("POST");
    expect(reqs[0].p).toBe("/v1/chat/completions");
    expect(reqs[0].auth).toBe("Bearer fk");
    expect(JSON.parse(reqs[0].b)).toEqual(chat);

    expect((await run("list_models", { capabilities: "chat,tool-use", context_length_min: 32768, per_page: 100 })).success).toBe(true);
    expect(reqs[1].m).toBe("GET");
    expect(reqs[1].p).toBe("/v1/models");
    expect(reqs[1].q.get("capabilities")).toBe("chat,tool-use");
    expect(reqs[1].q.get("context_length_min")).toBe("32768");
    expect(reqs[1].q.get("per_page")).toBe("100");

    expect((await run("get_model", { model_id: "meta-llama/Meta-Llama-3-8B-Instruct" })).success).toBe(true);
    expect(reqs[2].m).toBe("GET");
    expect(reqs[2].raw).toContain("/v1/models/meta-llama%2FMeta-Llama-3-8B-Instruct");

    expect((await run("get_credit_balance", {})).success).toBe(true);
    expect(reqs[3].p).toBe("/credits/balance");
    expect(reqs[3].auth).toBe("Bearer fk");

    expect((await run("list_usage_requests", { start: 1756684800, end: 1759276800, limit: 100 })).success).toBe(true);
    expect(reqs[4].p).toBe("/usage/activity/requests");
    expect(Object.fromEntries(reqs[4].q)).toEqual({ start: "1756684800", end: "1759276800", limit: "100" });

    const cls = {
      model: "featherless-ai/Qwen3.6-35B-A3B-classifier",
      messages: [{ role: "user", content: "Great product" }],
      questions: { sentiment: { type: "choice", instructions: "Sentiment", criteria: { positive: "good", negative: "bad" } } },
    };
    expect((await run("classify", cls)).success).toBe(true);
    expect(reqs[5].m).toBe("POST");
    expect(reqs[5].p).toBe("/v1/classifier");
    expect(JSON.parse(reqs[5].b)).toEqual(cls);
  } finally {
    server.stop(true);
  }
});

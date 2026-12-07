import { expect, test } from "bun:test";
import app from "../src/apps/hemmingway.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("hemmingway builds standard and Unlocked requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization"), adult: r.headers.get("X-Unlocked-Adult") });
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
        tool: tool.base_url ? { ...tool, base_url: base } : tool,
        credentials: { fields: { token: "hemmingway_live_test" } },
        input,
      });
    };

    const messages = [{ role: "system", content: "You are an editor." }, { role: "user", content: "<the post>" }];
    expect((await run("chat_completion", { model: "hemmingway-1.5", messages, reasoning_effort: "xhigh", min_p: 0.05 })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/v1/chat/completions", q: "", auth: "Bearer hemmingway_live_test", adult: null });
    expect(JSON.parse(reqs[0].b)).toEqual({ model: "hemmingway-1.5", messages, reasoning_effort: "xhigh", min_p: 0.05 });

    expect((await run("list_models", {})).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "GET", p: "/v1/models", q: "", auth: "Bearer hemmingway_live_test" });

    expect((await run("unlocked_chat_completion", { model: "hemmingway-1", messages, adult_confirmed: "true", enable_thinking: false })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/v1/chat/completions", auth: "Bearer hemmingway_live_test", adult: "true" });
    expect(JSON.parse(reqs[2].b)).toEqual({ model: "hemmingway-1", messages, enable_thinking: false });
  } finally {
    server.stop(true);
  }

  const unlocked = app.tools.find(t => t.name === "unlocked_chat_completion")!;
  expect(unlocked.base_url).toBe("https://wise.hemmingway.io/v1");
  expect(app.base_url).toBe("https://hemmingway.io/v1");
});

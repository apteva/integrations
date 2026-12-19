import { expect, test } from "bun:test";
import app from "../src/apps/lunomi.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("Lunomi checks the key through the catalog and sends a bounded chat request", async () => {
  expect(app.base_url).toBe("https://api.lunomi.io/v1");
  const schema = app.tools.find(tool => tool.name === "chat_completion")?.input_schema;
  expect(schema?.required).toEqual(["model", "messages", "max_tokens"]);
  expect(schema?.properties.max_tokens).toMatchObject({ type: "integer", minimum: 1, maximum: 32768 });
  expect(schema?.properties.messages?.minItems).toBe(1);
  const requests: { method: string; path: string; auth: string | null; body: string }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      requests.push({
        method: request.method, path: url.pathname + url.search,
        auth: request.headers.get("Authorization"), body: await request.text(),
      });
      return Response.json(app.tools.find(tool => "/v1" + tool.path === url.pathname)?.mock_response);
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(entry => entry.name === name) as AppToolTemplate;
      if (!tool) throw new Error(`Missing tool ${name}`);
      return executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/v1` } as AppTemplate,
        tool, credentials: { fields: { token: "fixture" } }, input,
      });
    };
    expect((await run(app.health_check.tool, {})).success).toBe(true);
    expect(requests).toEqual([{ method: "GET", path: "/v1/models", auth: "Bearer fixture", body: "" }]);
    const input = {
      model: "qwen4-35b-a3b-uncensored-nothink",
      messages: [{ role: "user", content: "Name a bookstore." }], max_tokens: 64,
    };
    expect((await run("chat_completion", input)).success).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ method: "POST", path: "/v1/chat/completions", auth: "Bearer fixture" });
    expect(JSON.parse(requests[1].body)).toEqual(input);
  } finally {
    server.stop(true);
  }
});

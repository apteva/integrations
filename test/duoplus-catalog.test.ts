import { expect, test } from "bun:test";
import app from "../src/apps/duoplus.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("duoplus builds platform and gateway requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: u.search, b: await r.text(),
        key: r.headers.get("DuoPlus-API-Key"), lang: r.headers.get("Lang"), auth: r.headers.get("Authorization"),
        region: r.headers.get("Region"), cloudIp: r.headers.get("CloudIP"),
      });
      if (u.pathname === "/agent-command") return Response.json({ state: "SUCCEEDED", success: true, result_json: "{}" });
      return Response.json({ code: 200, message: "success", data: { list: [] } });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(t => t.name === name) as AppToolTemplate;
      return executeTool({
        app: { ...app, base_url: base } as AppTemplate,
        tool: tool.base_url ? { ...tool, base_url: base } : tool,
        credentials: { fields: { api_key: "dk" } },
        input,
      });
    };

    expect((await run("list_phones", { image_id: ["7Uw0M"], page: 1, pagesize: 100 })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/api/v1/cloudPhone/list", q: "", key: "dk", lang: "en", auth: null });
    expect(JSON.parse(reqs[0].b)).toEqual({ image_id: ["7Uw0M"], page: 1, pagesize: 100 });

    expect((await run("execute_adb_command", { image_ids: ["7Uw0M"], command: "input tap 500 800" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/api/v1/cloudPhone/command", key: "dk" });
    expect(JSON.parse(reqs[1].b)).toEqual({ image_ids: ["7Uw0M"], command: "input tap 500 800" });

    expect((await run("power_on_phones", { image_ids: ["a", "b"] })).success).toBe(true);
    expect(reqs[2].p).toBe("/api/v1/cloudPhone/powerOn");

    const payload = { task_type: "ai", task_id: "t-1", action: "execute", action_name: "CLICK_COORDINATE", params: { x: 500, y: 420 } };
    expect((await run("gateway_submit", { region: "sg", cloud_ip: "10.0.0.10", operation: "submit", command_id: "c-1", task_id: "t-1", action: "execute", payload })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/agent-command", auth: "Bearer dk", key: null, lang: null, region: "sg", cloudIp: "10.0.0.10" });
    expect(JSON.parse(reqs[3].b)).toEqual({ operation: "submit", command_id: "c-1", task_id: "t-1", action: "execute", payload });
  } finally {
    server.stop(true);
  }
});

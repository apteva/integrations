import { expect, test } from "bun:test";
import app from "../src/apps/geelark.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("geelark builds token-auth requests with traceId header", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization"), trace: r.headers.get("traceId"), ct: r.headers.get("Content-Type") });
      if (u.pathname === "/open/v1/phone/delete") return Response.json({ code: 43009, msg: "env is started", data: null });
      return Response.json({ code: 0, msg: "success", data: { taskId: "t1" } });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "tok" } },
        input,
      });

    expect((await run("list_phones", { trace_id: "db6094ab-3797-4186-84d5-b0b58eebad56", page: 1, pageSize: 10, openStatus: 1 })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/open/v1/phone/list", q: "", auth: "Bearer tok", trace: "db6094ab-3797-4186-84d5-b0b58eebad56" });
    expect(JSON.parse(reqs[0].b)).toEqual({ page: 1, pageSize: 10, openStatus: 1 });

    expect((await run("execute_shell", { trace_id: "u2", id: "528715748189668352", cmd: "input tap 500 800" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/open/v1/shell/execute", auth: "Bearer tok", trace: "u2" });
    expect(JSON.parse(reqs[1].b)).toEqual({ id: "528715748189668352", cmd: "input tap 500 800" });

    expect((await run("take_screenshot", { trace_id: "u3", id: "p1" })).success).toBe(true);
    expect(reqs[2].p).toBe("/open/v1/phone/screenShot");
    expect(JSON.parse(reqs[2].b)).toEqual({ id: "p1" });

    const del = await run("delete_phones", { trace_id: "u4", ids: ["p1"] });
    expect(reqs[3].p).toBe("/open/v1/phone/delete");
    expect(JSON.parse(reqs[3].b)).toEqual({ ids: ["p1"] });
    expect(del.success).toBe(false);
  } finally {
    server.stop(true);
  }
});

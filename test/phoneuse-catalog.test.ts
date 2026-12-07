import { expect, test } from "bun:test";
import app from "../src/apps/phoneuse.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("phoneuse builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization"), idem: r.headers.get("Idempotency-Key") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "pbk_test" } },
        input,
      });

    expect((await run("list_devices", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/devices", q: "", auth: "Bearer pbk_test" });

    expect((await run("release_device", { deviceId: "dev1", leaseId: "lease1" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "DELETE", p: "/v1/devices/dev1/lease", q: "" });
    expect(JSON.parse(reqs[1].b)).toEqual({ leaseId: "lease1" });

    expect((await run("tap", { deviceId: "dev1", x: 500, y: 250, idempotencyKey: "k-1" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/v1/devices/dev1/actions" });
    expect(JSON.parse(reqs[2].b)).toEqual({ action: "tap", x: 500, y: 250, idempotencyKey: "k-1" });

    const key = "store.v2.e22bfe7f226ee0e308ab9fe3.6f1c2a52-3b6e-4d0c-9a57-0d3c8f0b1e11";
    expect((await run("install_app", { idempotency_key: key, appId: "telegram", buildId: "v12.10.1", deviceId: "dev1", scopeId: "user_0" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/v1/app-store/installations", idem: key });
    expect(JSON.parse(reqs[3].b)).toEqual({ appId: "telegram", buildId: "v12.10.1", deviceId: "dev1", scopeId: "user_0" });

    expect((await run("get_run", { runId: "run1", waitMs: 5000, sinceState: "running" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "GET", p: "/v1/runs/run1", q: "?waitMs=5000&sinceState=running" });
  } finally {
    server.stop(true);
  }
});

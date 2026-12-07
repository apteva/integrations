import { expect, test } from "bun:test";
import app from "../src/apps/kobiton.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("kobiton builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(t => t.name === name) as AppToolTemplate & { base_url?: string };
      expect(tool).toBeDefined();
      const t = tool.base_url ? { ...tool, base_url: base } : tool;
      return executeTool({
        app: { ...app, base_url: `${base}/v1` } as AppTemplate,
        tool: t as AppToolTemplate,
        credentials: { fields: { username: "user@example.com", password: "k" } },
        input,
      });
    };
    const auth = `Basic ${Buffer.from("user@example.com:k").toString("base64")}`;

    expect((await run("list_devices", { platformName: "Android", isOnline: true })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/devices", auth });
    expect(new URLSearchParams(reqs[0].q).get("platformName")).toBe("Android");
    expect(new URLSearchParams(reqs[0].q).get("isOnline")).toBe("true");

    expect((await run("create_app_upload_url", { filename: "app.apk", appId: 7 })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/apps/uploadUrl", q: "", auth });
    expect(JSON.parse(reqs[1].b)).toEqual({ filename: "app.apk", appId: 7 });

    expect((await run("update_session", { sessionId: 42, state: "PASSED", name: "n" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "PUT", p: "/v1/sessions/42" });
    expect(JSON.parse(reqs[2].b)).toEqual({ state: "PASSED", name: "n" });

    const configuration = { deviceName: "Pixel 6", testFramework: "UIAUTOMATOR", app: "kobiton-store:v100" };
    expect((await run("start_native_test_session", { configuration })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/hub/session", auth });
    expect(JSON.parse(reqs[3].b)).toEqual({ configuration });

    expect((await run("terminate_session", { sessionId: 42 })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "DELETE", p: "/v1/sessions/42/terminate" });
  } finally {
    server.stop(true);
  }
});

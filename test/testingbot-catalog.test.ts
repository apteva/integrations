import { expect, test } from "bun:test";
import app from "../src/apps/testingbot.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("testingbot builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      const ct = r.headers.get("Content-Type") || "";
      const form = ct.startsWith("multipart/form-data") ? await r.formData() : null;
      reqs.push({ m: r.method, p: u.pathname, q: u.search, ct, form, b: form ? "" : await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/v1` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "key", api_secret: "secret" } },
        input,
      });
    const auth = `Basic ${Buffer.from("key:secret").toString("base64")}`;

    expect((await run("list_tests", { offset: 10, count: 5, build: "ci-1" })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/tests", auth });
    expect(Object.fromEntries(new URLSearchParams(reqs[0].q))).toEqual({ offset: "10", count: "5", build: "ci-1" });

    const capabilities = [{ platformName: "Android", version: "14", deviceName: "Pixel 8" }];
    expect((await run("run_maestro", { id: 17876, capabilities, priority: "high" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/app-automate/maestro/17876/run", q: "", auth });
    expect(JSON.parse(reqs[1].b)).toEqual({ capabilities, priority: "high" });

    const b64 = Buffer.from("APKDATA").toString("base64");
    expect((await run("upload_to_storage", { file: b64, filename: "app.apk" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/v1/storage", auth });
    expect(reqs[2].ct.startsWith("multipart/form-data")).toBe(true);
    const f = reqs[2].form.get("file") as File;
    expect(f.name).toBe("app.apk");
    expect(await f.text()).toBe("APKDATA");

    expect((await run("update_test", { id: "abc", test: { success: false, status_message: "x" } })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "PUT", p: "/v1/tests/abc" });
    expect(JSON.parse(reqs[3].b)).toEqual({ test: { success: false, status_message: "x" } });
  } finally {
    server.stop(true);
  }
});

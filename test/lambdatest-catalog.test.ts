import { expect, test } from "bun:test";
import app from "../src/apps/lambdatest.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("lambdatest builds requests across its hosts", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      const ct = r.headers.get("Content-Type") || "";
      let b: any;
      if (ct.startsWith("multipart/form-data")) {
        const f = await r.formData();
        const file = f.get("appFile") as File | null;
        b = { type: f.get("type"), name: f.get("name"), fileName: file?.name, fileText: file ? await file.text() : null };
      } else {
        b = await r.text();
      }
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b, ct, auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    // Tools on other hosts carry their own base_url; point those at the mock
    // with a path prefix so the host routing stays visible in assertions.
    const hostPrefix: Record<string, string> = {
      "https://manual-api.lambdatest.com": "/manual",
      "https://mobile-api.lambdatest.com": "/mobile",
      "https://api.lambdatest.com": "/api",
    };
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = { ...(app.tools.find(t => t.name === name) as any) };
      if (tool.base_url) tool.base_url = base + hostPrefix[tool.base_url];
      return executeTool({
        app: { ...app, base_url: `${base}/v1` } as AppTemplate,
        tool: tool as AppToolTemplate,
        credentials: { fields: { username: "user", password: "key" } },
        input,
      });
    };
    const auth = `Basic ${Buffer.from("user:key").toString("base64")}`;

    expect((await run("list_devices", { region: "us", os: "android" })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/list", q: "?region=us&os=android", auth });

    expect((await run("upload_framework_file", { appFile: Buffer.from("APK").toString("base64"), filename: "tests.apk", type: "espresso-android", name: "suite" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/manual/app/uploadFramework", auth });
    expect(reqs[1].b).toEqual({ type: "espresso-android", name: "suite", fileName: "tests.apk", fileText: "APK" });

    expect((await run("run_xcui_build", { app: "lt://A", testSuite: "lt://T", device: ["iPhone 11-14"], build: "b", devicelog: true, "only-testing": ["C/t"] })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/mobile/framework/v1/xcui/build", q: "", auth });
    expect(JSON.parse(reqs[2].b)).toEqual({ app: "lt://A", testSuite: "lt://T", device: ["iPhone 11-14"], build: "b", devicelog: true, "only-testing": ["C/t"] });

    expect((await run("delete_apps", { appIds: "APP1,APP2" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "DELETE", p: "/manual/app/delete", q: "", auth });
    expect(JSON.parse(reqs[3].b)).toEqual({ appIds: "APP1,APP2" });

    expect((await run("stop_session", { test_id: "TID" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "PUT", p: "/v1/sessions/TID/stop", auth });
  } finally {
    server.stop(true);
  }
});

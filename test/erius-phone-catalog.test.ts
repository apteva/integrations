import { expect, test } from "bun:test";
import app from "../src/apps/erius-phone.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("erius-phone builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), key: r.headers.get("X-API-Key"), ct: r.headers.get("Content-Type") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "ek" } },
        input,
      });

    expect((await run("list_devices", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/devices", q: "", key: "ek" });

    expect((await run("tap", { id: "dev_7f3a", x: 180, y: 320, of: [355, 768], verify: true })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/device/dev_7f3a/tap", q: "" });
    expect(JSON.parse(reqs[1].b)).toEqual({ x: 180, y: 320, of: [355, 768], verify: true });

    expect((await run("take_screenshot", { id: "dev_7f3a", format: "jpeg", quality: 70, scale: 0.5 })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/device/dev_7f3a/screenshot", q: "?format=jpeg&quality=70&scale=0.5" });

    const apk = Buffer.from("PK-apk").toString("base64");
    expect((await run("install_apk", { id: "dev_7f3a", grant: 1, apk: { _binary: true, base64: apk, mimeType: "application/vnd.android.package-archive" } })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/device/dev_7f3a/install", q: "?grant=1", b: "PK-apk", ct: "application/vnd.android.package-archive" });

    expect((await run("uninstall_app", { id: "dev_7f3a", package: "org.fdroid.fdroid" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "DELETE", p: "/device/dev_7f3a/apps/org.fdroid.fdroid", q: "" });
  } finally {
    server.stop(true);
  }
});

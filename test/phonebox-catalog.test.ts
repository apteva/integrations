import { expect, test } from "bun:test";
import app from "../src/apps/phonebox.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("phonebox builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization"), idem: r.headers.get("Idempotency-Key"), ct: r.headers.get("Content-Type") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "pbx_test" } },
        input,
      });

    expect((await run("create_phone", { idempotency_key: "create-001", name: "agent", country: "US", wait: true })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/v1/phones", q: "", auth: "Bearer pbx_test", idem: "create-001" });
    expect(JSON.parse(reqs[0].b)).toEqual({ name: "agent", country: "US", wait: true });

    expect((await run("tap", { id: "ph_abc", type: "tap", target: { text: "Sign in" }, observe: "none" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/phones/ph_abc/actions" });
    expect(JSON.parse(reqs[1].b)).toEqual({ actions: [{ type: "tap", target: { text: "Sign in" } }], observe: "none" });

    expect((await run("swipe", { id: "ph_abc", from: { x: 500, y: 1800 }, to: { x: 500, y: 400 }, duration_ms: 300 })).success).toBe(true);
    expect(JSON.parse(reqs[2].b)).toEqual({ actions: [{ type: "swipe", from: { x: 500, y: 1800 }, to: { x: 500, y: 400 }, duration_ms: 300 }] });

    expect((await run("take_screenshot", { id: "ph_abc", format: "jpeg", max_width: 720 })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "GET", p: "/v1/phones/ph_abc/screenshot", q: "?format=jpeg&max_width=720" });

    const bytes = Buffer.from("hello").toString("base64");
    expect((await run("upload_file", { id: "ph_abc", path: "/sdcard/Download/a.txt", content: { _binary: true, base64: bytes, mimeType: "application/octet-stream" } })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "PUT", p: "/v1/phones/ph_abc/files", q: "?path=%2Fsdcard%2FDownload%2Fa.txt", b: "hello", ct: "application/octet-stream" });
  } finally {
    server.stop(true);
  }
});

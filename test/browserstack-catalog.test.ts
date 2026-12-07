import { expect, test } from "bun:test";
import app from "../src/apps/browserstack.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("browserstack builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      const ct = r.headers.get("Content-Type") || "";
      let b: any;
      if (ct.startsWith("multipart/form-data")) {
        const f = await r.formData();
        const file = f.get("file") as File | null;
        b = { custom_id: f.get("custom_id"), fileName: file?.name, fileText: file ? await file.text() : null };
      } else {
        b = await r.text();
      }
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b, ct, auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: base } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { username: "user", password: "key" } },
        input,
      });
    const auth = `Basic ${Buffer.from("user:key").toString("base64")}`;

    expect((await run("list_builds", { limit: 5, status: "done" })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/app-automate/builds.json", q: "?limit=5&status=done", auth });

    expect((await run("upload_app", { file: Buffer.from("APK").toString("base64"), filename: "app.apk", custom_id: "MyApp" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/app-automate/upload", auth });
    expect(reqs[1].ct).toStartWith("multipart/form-data");
    expect(reqs[1].b).toEqual({ custom_id: "MyApp", fileName: "app.apk", fileText: "APK" });

    expect((await run("run_espresso_build", { app: "bs://a", testSuite: "bs://t", devices: ["Google Pixel 7-13.0"], project: "p" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/app-automate/espresso/v2/build", q: "", auth });
    expect(JSON.parse(reqs[2].b)).toEqual({ app: "bs://a", testSuite: "bs://t", devices: ["Google Pixel 7-13.0"], project: "p" });

    expect((await run("update_session", { session_id: "abc", status: "failed", reason: "boom" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "PUT", p: "/app-automate/sessions/abc.json", auth });
    expect(JSON.parse(reqs[3].b)).toEqual({ status: "failed", reason: "boom" });
  } finally {
    server.stop(true);
  }
});

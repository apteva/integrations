import { expect, test } from "bun:test";
import app from "../src/apps/pcloudy.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("pcloudy builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method,
        p: u.pathname,
        q: u.search,
        ct: r.headers.get("Content-Type"),
        b: await r.text(),
        auth: r.headers.get("Authorization"),
        token: r.headers.get("token"),
      });
      return Response.json({ result: { token: "t1", code: 200 } });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { username: "me@example.com", password: "key123" } },
        input,
      });
    const basic = `Basic ${Buffer.from("me@example.com:key123").toString("base64")}`;

    expect((await run("get_access_token", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/api/access", q: "", auth: basic });

    expect((await run("book_device", { token: "t1", id: "797", duration: 30 })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/api/book_device", q: "" });
    expect(JSON.parse(reqs[1].b)).toEqual({ token: "t1", id: "797", duration: 30 });

    expect((await run("execute_adb", { token: "t1", rid: 3732053, adbCommand: "adb devices" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/api/v2/execute-adb", token: "t1" });
    expect(JSON.parse(reqs[2].b)).toEqual({ rid: 3732053, adbCommand: "adb devices" });

    const apk = Buffer.from("fake-apk").toString("base64");
    expect(
      (await run("upload_file", { token: "t1", file: apk, filename: "demo.apk", source_type: "raw", filter: "all" })).success,
    ).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/api/upload_file" });
    expect(reqs[3].ct).toContain("multipart/form-data");
    expect(reqs[3].b).toContain('name="token"');
    expect(reqs[3].b).toContain('name="source_type"');
    expect(reqs[3].b).toContain('filename="demo.apk"');
    expect(reqs[3].b).toContain("fake-apk");
  } finally {
    server.stop(true);
  }
});

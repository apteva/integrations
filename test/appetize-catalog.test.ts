import { expect, test } from "bun:test";
import app from "../src/apps/appetize.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("appetize builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, ct: r.headers.get("Content-Type"), b: await r.text(), key: r.headers.get("X-API-KEY") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "k" } },
        input,
      });

    expect((await run("create_app", { platform: "android", url: "https://x.test/a.apk", timeout: 300, appPermissions: { adbConnect: "public" } })).success).toBe(true);
    expect(reqs[0].m).toBe("POST");
    expect(reqs[0].p).toBe("/v1/apps");
    expect(reqs[0].key).toBe("k");
    expect(JSON.parse(reqs[0].b)).toEqual({ platform: "android", url: "https://x.test/a.apk", timeout: 300, appPermissions: { adbConnect: "public" } });

    expect((await run("list_app_builds", { platform: "ios", appId: "com.example.app", latest: true, tags: "beta" })).success).toBe(true);
    expect(reqs[1].m).toBe("GET");
    expect(reqs[1].p).toBe("/v2/apps/ios/com.example.app/builds");
    expect(new URLSearchParams(reqs[1].q).get("latest")).toBe("true");
    expect(new URLSearchParams(reqs[1].q).get("tags")).toBe("beta");

    expect((await run("list_sessions", { startDate: "2026-01-01", platform: "android", order: "asc" })).success).toBe(true);
    expect(reqs[2].p).toBe("/v2/sessions");
    expect(Object.fromEntries(new URLSearchParams(reqs[2].q))).toEqual({ startDate: "2026-01-01", platform: "android", order: "asc" });

    expect((await run("upload_build_file", { file: Buffer.from("apkbytes").toString("base64"), platform: "android" })).success).toBe(true);
    expect(reqs[3].m).toBe("POST");
    expect(reqs[3].p).toBe("/v2/builds");
    expect(reqs[3].ct).toContain("multipart/form-data");
    expect(reqs[3].b).toContain('name="platform"');
    expect(reqs[3].b).toContain('name="file"');
    expect(reqs[3].key).toBe("k");

    expect((await run("delete_build", { buildId: "b1" })).success).toBe(true);
    expect(reqs[4].m).toBe("DELETE");
    expect(reqs[4].p).toBe("/v2/builds/b1");
    expect(reqs[4].q).toBe("");
  } finally {
    server.stop(true);
  }
});

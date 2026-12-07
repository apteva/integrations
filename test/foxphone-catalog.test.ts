import { expect, test } from "bun:test";
import app from "../src/apps/foxphone.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("foxphone builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), key: r.headers.get("X-API-Key"), auth: r.headers.get("Authorization") });
      return Response.json({ code: 200, data: {}, message: "success" });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/public_api/v1` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "fk" } },
        input,
      });

    expect((await run("list_phones", { page_num: 1, page_size: 20, search: "test" })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/public_api/v1/phones", q: "?page_num=1&page_size=20&search=test", key: "fk", auth: null });

    expect((await run("bind_proxy", { proxy_id: 42, pod_ids: ["pod-1"] })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/public_api/v1/proxies/42/bind" });
    expect(JSON.parse(reqs[1].b)).toEqual({ pod_ids: ["pod-1"] });

    expect((await run("install_app", { source: "official", package_name: "com.example.app", version_code: 100, pod_ids: ["pod-1"] })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/public_api/v1/phones/actions/install-app" });
    expect(JSON.parse(reqs[2].b)).toEqual({ source: "official", package_name: "com.example.app", version_code: 100, pod_ids: ["pod-1"] });
  } finally {
    server.stop(true);
  }
});

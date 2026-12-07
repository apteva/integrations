import { expect, test } from "bun:test";
import app from "../src/apps/genymotion.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("genymotion builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), key: r.headers.get("x-api-token") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/cloud` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "k" } },
        input,
      });

    expect((await run("list_recipes", { source: "official", search: "Pixel", page_size: 10 })).success).toBe(true);
    expect(reqs[0].m).toBe("GET");
    expect(reqs[0].p).toBe("/cloud/v3/recipes/");
    expect(Object.fromEntries(new URLSearchParams(reqs[0].q))).toEqual({ source: "official", search: "Pixel", page_size: "10" });
    expect(reqs[0].key).toBe("k");

    expect((await run("start_instance", { uuid: "r-1", instance_name: "ci", rename_on_conflict: true, timeouts: { global: 3600, inactivity: 0 } })).success).toBe(true);
    expect(reqs[1].m).toBe("POST");
    expect(reqs[1].p).toBe("/cloud/v1/recipes/r-1/start-disposable");
    expect(JSON.parse(reqs[1].b)).toEqual({ instance_name: "ci", rename_on_conflict: true, timeouts: { global: 3600, inactivity: 0 } });

    expect((await run("list_instances", { state: "ONLINE", ordering: "-created_at" })).success).toBe(true);
    expect(reqs[2].p).toBe("/cloud/v2/instances");
    expect(Object.fromEntries(new URLSearchParams(reqs[2].q))).toEqual({ state: "ONLINE", ordering: "-created_at" });

    expect((await run("stop_instance", { uuid: "i-9" })).success).toBe(true);
    expect(reqs[3].m).toBe("POST");
    expect(reqs[3].p).toBe("/cloud/v1/instances/i-9/stop-disposable");
    expect(reqs[3].key).toBe("k");
  } finally {
    server.stop(true);
  }
});

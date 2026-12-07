import { expect, test } from "bun:test";
import app from "../src/apps/testgrid.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("testgrid builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, ct: r.headers.get("Content-Type"), b: await r.text() });
      return Response.json({ success: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { user_token: "ut1", subdomain: "acme" } },
        input,
      });

    expect((await run("list_devices", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/api/get-user-devices", q: "" });
    expect(reqs[0].ct).toContain("multipart/form-data");
    expect(reqs[0].b).toContain('name="user_token"');
    expect(reqs[0].b).toContain("ut1");

    expect((await run("execute_adb_command", { device_id: 1, command: "shell getprop ro.product.model" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/api/execute-shell-adb-native/1" });
    expect(reqs[1].b).toContain('name="command"');
    expect(reqs[1].b).toContain("shell getprop ro.product.model");
    expect(reqs[1].b).not.toContain('name="device_id"');

    expect(
      (await run("run_ci_build", {
        application_token: "a", version_token: "v", version_module_id: "9", s_device: "AOAIG3", process_type: "oaa", app_build_id: "77",
      })).success,
    ).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/ci/app_build_run" });
    for (const f of ["user_token", "application_token", "version_token", "version_module_id", "s_device", "process_type", "app_build_id"]) {
      expect(reqs[2].b).toContain(`name="${f}"`);
    }

    expect((await run("save_config", { key: "env", value: "staging" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/api/save-config", ct: "application/x-www-form-urlencoded" });
    expect(Object.fromEntries(new URLSearchParams(reqs[3].b))).toEqual({ user_token: "ut1", key: "env", value: "staging" });
  } finally {
    server.stop(true);
  }
});

test("testgrid base_url uses tenant subdomain", () => {
  expect(app.base_url).toBe("https://{{credential.subdomain}}.testgrid.io");
});

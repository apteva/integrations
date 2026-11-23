import { expect, test } from "bun:test";
import app from "../src/apps/bitbar.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("bitbar builds requests", async () => {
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
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/api` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "k" } },
        input,
      });
    const auth = `Basic ${Buffer.from("k:").toString("base64")}`;

    const body = { osType: "ANDROID", frameworkId: 252, projectId: 9, deviceGroupId: 3, files: [{ id: 11 }, { id: 12, action: "RUN_TEST" }] };
    expect((await run("start_test_run", body)).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/api/me/runs", q: "", auth });
    expect(reqs[0].ct).toContain("application/json");
    expect(JSON.parse(reqs[0].b)).toEqual(body);

    expect((await run("create_device_group", { displayName: "Pixels", osType: "ANDROID" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/api/me/device-groups", auth });
    expect(reqs[1].ct).toContain("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(reqs[1].b))).toEqual({ displayName: "Pixels", osType: "ANDROID" });

    expect((await run("list_device_session_files", { projectId: 1, runId: 2, deviceSessionId: 3, limit: 50 })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/api/me/projects/1/runs/2/device-sessions/3/output-file-set/files", q: "?limit=50", auth });

    expect((await run("upload_file", { file: Buffer.from("IPA").toString("base64"), filename: "app.ipa" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/api/me/files" });
    expect(((reqs[3].form as FormData).get("file") as File).name).toBe("app.ipa");

    expect((await run("rename_file", { id: 5, name: "new.apk" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "POST", p: "/api/me/files/5", q: "?name=new.apk", b: "" });

    expect((await run("abort_test_run", { projectId: 1, runId: 2 })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "POST", p: "/api/me/projects/1/runs/2/abort", b: "" });
  } finally {
    server.stop(true);
  }
});

import { expect, test } from "bun:test";
import app from "../src/apps/aws-device-farm.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("aws-device-farm builds SigV4 JSON-protocol requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: u.search, b: await r.text(),
        auth: r.headers.get("Authorization"), target: r.headers.get("X-Amz-Target"),
        ct: r.headers.get("Content-Type"), token: r.headers.get("X-Amz-Security-Token"),
      });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) => executeTool({
      app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
      tool: app.tools.find(t => t.name === name) as AppToolTemplate,
      // region omitted on purpose: the catalog default (us-west-2) must be applied.
      credentials: { fields: { access_key_id: "AKIDTEST", secret_access_key: "secret", session_token: "sess" } },
      input,
    });

    expect(app.base_url).toBe("https://devicefarm.us-west-2.amazonaws.com");
    expect(app.auth.aws_sigv4.service).toBe("devicefarm");

    expect((await run("list_projects", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "POST", p: "/", q: "", b: "{}", target: "DeviceFarm_20150623.ListProjects", ct: "application/x-amz-json-1.1", token: "sess" });
    expect(reqs[0].auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\/\d{8}\/us-west-2\/devicefarm\/aws4_request,/);

    const projectArn = "arn:aws:devicefarm:us-west-2:123456789012:project:abc";
    expect((await run("create_upload", { projectArn, name: "app.apk", type: "ANDROID_APP", contentType: "application/octet-stream" })).success).toBe(true);
    expect(reqs[1].target).toBe("DeviceFarm_20150623.CreateUpload");
    expect(JSON.parse(reqs[1].b)).toEqual({ projectArn, name: "app.apk", type: "ANDROID_APP", contentType: "application/octet-stream" });

    const run1 = {
      projectArn, appArn: "arn:aws:devicefarm:us-west-2:123456789012:upload:abc/app",
      devicePoolArn: "arn:aws:devicefarm:us-west-2::devicepool:top",
      name: "smoke", test: { type: "BUILTIN_FUZZ", parameters: { event_count: "500" } },
      configuration: { billingMethod: "METERED" },
    };
    expect((await run("schedule_run", run1)).success).toBe(true);
    expect(reqs[2].target).toBe("DeviceFarm_20150623.ScheduleRun");
    expect(JSON.parse(reqs[2].b)).toEqual(run1);

    expect((await run("list_artifacts", { arn: "arn:aws:devicefarm:us-west-2:123456789012:run:abc/def", type: "SCREENSHOT" })).success).toBe(true);
    expect(reqs[3].target).toBe("DeviceFarm_20150623.ListArtifacts");
    expect(JSON.parse(reqs[3].b)).toEqual({ arn: "arn:aws:devicefarm:us-west-2:123456789012:run:abc/def", type: "SCREENSHOT" });
  } finally {
    server.stop(true);
  }
});

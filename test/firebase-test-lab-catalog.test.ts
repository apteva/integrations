import { expect, test } from "bun:test";
import app from "../src/apps/firebase-test-lab.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("firebase-test-lab builds Testing and Tool Results requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.search, b: await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const run = (name: string, input: Record<string, unknown>) => {
      const tool = app.tools.find(t => t.name === name) as AppToolTemplate;
      // Tool Results tools carry their own base_url; point both hosts at the mock.
      const mocked = tool.base_url ? { ...tool, base_url: `${base}/toolresults/v1beta3` } : tool;
      return executeTool({
        app: { ...app, base_url: base } as AppTemplate,
        tool: mocked,
        credentials: { fields: { token: "ya29.test", project_id: "my-proj" } },
        input,
      });
    };

    expect((await run("get_test_environment_catalog", { environmentType: "ANDROID", includeViewableModels: true })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/testEnvironmentCatalog/ANDROID", auth: "Bearer ya29.test" });
    const q0 = new URLSearchParams(reqs[0].q);
    expect(q0.get("projectId")).toBe("my-proj");
    expect(q0.get("includeViewableModels")).toBe("true");

    const matrix = {
      testSpecification: { androidRoboTest: { appApk: { gcsPath: "gs://b/app.apk" } }, testTimeout: "300s" },
      environmentMatrix: { androidDeviceList: { androidDevices: [{ androidModelId: "oriole", androidVersionId: "33", locale: "en", orientation: "portrait" }] } },
      resultStorage: { googleCloudStorage: { gcsPath: "gs://b/results/" } },
    };
    expect((await run("create_test_matrix", { ...matrix, requestId: "req-1" })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/projects/my-proj/testMatrices", q: "?requestId=req-1" });
    expect(JSON.parse(reqs[1].b)).toEqual(matrix);

    expect((await run("cancel_test_matrix", { testMatrixId: "matrix-1" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/v1/projects/my-proj/testMatrices/matrix-1:cancel" });

    expect((await run("get_apk_details", { gcsPath: "gs://b/app.apk", bundle_gcs_path: "gs://b/app.aab" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/v1/applicationDetailService/getApkDetails" });
    expect(new URLSearchParams(reqs[3].q).get("bundleLocation.gcsPath")).toBe("gs://b/app.aab");
    expect(JSON.parse(reqs[3].b)).toEqual({ gcsPath: "gs://b/app.apk" });

    expect((await run("list_result_test_cases", { historyId: "h1", executionId: "e1", stepId: "s1", pageSize: 50 })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "GET", p: "/toolresults/v1beta3/projects/my-proj/histories/h1/executions/e1/steps/s1/testCases", q: "?pageSize=50", auth: "Bearer ya29.test" });

    const tr = app.tools.filter(t => (t as any).base_url);
    expect(tr.every(t => (t as any).base_url === "https://toolresults.googleapis.com/toolresults/v1beta3")).toBe(true);
  } finally {
    server.stop(true);
  }
});

import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

test("RunPod lifecycle operations address the Serverless management API", async () => {
  const app = getAppTemplate("runpod")!;
  const originalFetch = globalThis.fetch;
  try {
    let request: Request;
    globalThis.fetch = (async (url, options) => {
      request = new Request(url, options);
      return request.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ id: "disposable" });
    }) as typeof fetch;
    const workload = {
      name: "compute-fixture", type: "QUEUE", image: "worker@sha256:" + "a".repeat(64),
      gpu: { pools: ["ADA_24"], count: 1 }, workers: { min: 0, max: 1, idleTimeout: 10 },
      scaling: { type: "QUEUE_DELAY", queueDelay: 1 },
    };
    for (const [operation, method, suffix, input, body] of [
      ["create_endpoint", "POST", "", workload, workload],
      ["list_endpoints", "GET", "", {}, undefined],
      ["get_endpoint", "GET", "/disposable", { endpointId: "disposable" }, undefined],
      ["list_endpoint_workers", "GET", "/disposable/workers", { endpointId: "disposable" }, undefined],
      ["update_endpoint", "PATCH", "/disposable", { endpointId: "disposable", workers: { min: 0, max: 1 } }, { workers: { min: 0, max: 1 } }],
      ["update_endpoint_in_place", "PATCH", "/disposable", { endpointId: "disposable", timeout: 5000 }, { timeout: 5000 }],
      ["delete_endpoint", "DELETE", "/disposable", { endpointId: "disposable" }, undefined],
    ] as const) {
      const tool = app.tools.find((candidate) => candidate.name === operation)!;
      const result = await executeTool({ app, tool, credentials: { fields: { api_key: "fixture" } }, input });
      expect(result.success).toBe(true);
      expect(request!.method).toBe(method);
      expect(request!.url).toBe("https://api.runpod.io/v2/serverless" + suffix);
      expect(request!.headers.get("Authorization")).toBe("Bearer fixture");
      if (body === undefined) expect(request!.body).toBeNull();
      else expect(await request!.json()).toEqual(body);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

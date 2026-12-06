import { expect, test } from "bun:test";
import runpod from "../src/apps/runpod.json";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

test("RunPod catalog exposes direct chat and keeps queue operations", () => {
  const operation = runpod.tools.find((tool) => tool.name === "chat_completion");
  expect(operation).toMatchObject({
    method: "POST",
    base_url: "https://{endpointId}.api.runpod.ai",
    path: "/v1/chat/completions",
    hostname_param: "endpointId",
    timeout_ms: 450000,
    input_schema: {
      required: ["endpointId", "messages"],
      properties: { stream: { const: false } },
    },
  });
  const queue = runpod.tools.find((tool) => tool.name === "run_endpoint_async");
  const poll = runpod.tools.find((tool) => tool.name === "get_job_status");
  expect(queue?.path).toBe("https://api.runpod.ai/v2/{endpointId}/run");
  expect(poll?.path).toBe("https://api.runpod.ai/v2/{endpointId}/status/{jobId}");
});

test("RunPod direct chat uses the endpoint host and sends only the workload fields", async () => {
  const app = getAppTemplate("runpod");
  const tool = app?.tools.find((entry) => entry.name === "chat_completion");
  if (!app || !tool) throw new Error("Missing RunPod chat operation");
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = (async (url, init) => {
      calls++;
      expect(String(url)).toBe("https://chat-test.api.runpod.ai/v1/chat/completions");
      expect(init?.redirect).toBe("manual");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer fixture-token");
      expect(JSON.parse(String(init?.body))).toEqual({ messages: [{ role: "user", content: "Hi" }], stream: false });
      return Response.json({ choices: [], usage: { prompt_tokens: 3 } });
    }) as typeof fetch;
    const credentials = { fields: { api_key: "fixture-token" } };
    const input = { endpointId: "chat-test", messages: [{ role: "user", content: "Hi" }], stream: false };
    const result = await executeTool({ app, tool, credentials, input });
    expect(result.data).toEqual({ choices: [], usage: { prompt_tokens: 3 } });
    expect(input.endpointId).toBe("chat-test");
    await expect(executeTool({ app, tool, credentials, input: { ...input, endpointId: "two.labels" } })).rejects.toThrow("DNS label");
    expect(calls).toBe(1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

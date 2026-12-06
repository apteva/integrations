import { expect, test } from "bun:test";
import runpod from "../src/apps/runpod.json";

test("RunPod catalog exposes direct chat and keeps queue operations", () => {
  const operation = runpod.tools.find((tool) => tool.name === "chat_completion");
  expect(operation).toMatchObject({
    method: "POST",
    path: "https://{endpointId}.api.runpod.ai/v1/chat/completions",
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

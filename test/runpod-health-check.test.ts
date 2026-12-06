import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";

test("RunPod credential validation uses the read-only Serverless v2 endpoint list", () => {
  expect(getAppTemplate("runpod")?.health_check).toEqual({
    method: "GET",
    base_url: "https://api.runpod.io/v2",
    path: "/serverless",
    expect_status: [200],
  });
});

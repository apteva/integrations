import { describe, expect, test } from "bun:test";
import scaleway from "../src/apps/scaleway.json";
import { executeTool } from "../src/http-executor.js";
import type { AppTemplate, AppToolTemplate } from "../src/types.js";

const create = scaleway.tools.find(tool => tool.name === "elastic_metal_server_create")!;

describe("Scaleway Elastic Metal cloud-init contract", () => {
  test("declares user_data as a base64 string", () => {
    expect(create.input_schema.properties.user_data).toMatchObject({ type: "string" });
  });

  test("serializes cloud-init bytes directly without wrapping or double encoding", async () => {
    const cloudInit = "#cloud-config\nssh_authorized_keys:\n  - ssh-ed25519 AAAA fixture\n# café\n";
    const encoded = Buffer.from(cloudInit).toString("base64");
    const input = {
      zone: "fr-par-1", offer_id: "offer-1", project_id: "project-1",
      name: "metal-test", description: "Managed by Apteva Instances",
      install: { os_id: "os-1", hostname: "metal-test", ssh_key_ids: ["key-1"], user: "root" },
      user_data: encoded,
    };
    const originalFetch = globalThis.fetch;
    let request: { url: string; method: string; body: string; contentType: string | null } | undefined;
    globalThis.fetch = async (url, init) => {
      request = {
        url: String(url), method: String(init?.method), body: String(init?.body),
        contentType: new Headers(init?.headers).get("content-type"),
      };
      return Response.json({ id: "server-fixture" }, { status: 201 });
    };
    try {
      const result = await executeTool({
        app: scaleway as AppTemplate, tool: create as AppToolTemplate,
        credentials: { fields: { token: "test-token" } }, input,
      });
      expect(result.success).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(request).toMatchObject({
      url: "https://api.scaleway.com/baremetal/v1/zones/fr-par-1/servers",
      method: "POST", contentType: "application/json",
    });
    const body = JSON.parse(request!.body);
    const { zone, ...expected } = input;
    expect(body).toEqual(expected);
    expect(Buffer.from(body.user_data, "base64").toString()).toBe(cloudInit);
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";
import type { AppTemplate, AppToolTemplate } from "../src/types.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function shopify(): AppTemplate {
  const value = getAppTemplate("shopify");
  if (!value) throw new Error("Missing shopify integration");
  return value;
}

function tool(name: string): AppToolTemplate {
  const value = shopify().tools.find((candidate) => candidate.name === name);
  if (!value) throw new Error(`Missing shopify tool: ${name}`);
  return value;
}

type Captured = { url: string; init: RequestInit };

function recordFetch(apiResponse: unknown): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    const body = String(url).endsWith("/admin/oauth/access_token")
      ? { access_token: "shpat-exchanged", scope: "read_products", expires_in: 86399 }
      : apiResponse;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return calls;
}

function credentials(fields: Record<string, string> = {}) {
  return { fields: { shop: "acme-dev", client_id: "cid", client_secret: "csecret", ...fields } };
}

describe("shopify catalog", () => {
  test("uses real Admin API routes, never the old generated ones", () => {
    const catalog = shopify();
    expect(new Set(catalog.tools.map(({ name }) => name)).size).toBe(catalog.tools.length);
    expect(new Set(catalog.tools.map(({ method, path }) => `${method} ${path}`)).size).toBe(catalog.tools.length);
    for (const candidate of catalog.tools) {
      expect(candidate.path).toMatch(/^\/[a-z_{}\/]+\.json$/);
      for (const match of candidate.path.matchAll(/\{([^}]+)\}/g)) {
        expect(candidate.input_schema.properties?.[match[1]]).toBeDefined();
        expect(candidate.input_schema.required).toContain(match[1]);
      }
    }
  });

  test("addresses the shop from its credentials", () => {
    const catalog = shopify();
    expect(catalog.base_url).toBe(
      "https://{{credential.shop}}.myshopify.com/admin/api/{{credential.api_version}}",
    );
    expect(catalog.base_url).not.toContain("{shop}");
    expect(catalog.auth.oauth2).toBeUndefined();
    expect(catalog.auth.token_exchange?.body_params.grant_type).toBe("client_credentials");
  });

  test("exchanges the client credentials, then calls the shop with the token and default version", async () => {
    const calls = recordFetch({ products: [] });
    const result = await executeTool({
      app: shopify(),
      tool: tool("list_products"),
      credentials: credentials(),
      input: { limit: 50, since_id: "123" },
    });

    expect(result.success).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://acme-dev.myshopify.com/admin/oauth/access_token");
    expect(new URLSearchParams(String(calls[0].init.body)).get("grant_type")).toBe("client_credentials");
    expect(calls[1].url).toBe(
      "https://acme-dev.myshopify.com/admin/api/2026-10/products.json?limit=50&since_id=123",
    );
    expect(new Headers(calls[1].init.headers).get("X-Shopify-Access-Token")).toBe("shpat-exchanged");
  });

  test("puts path parameters in the path and the rest in the body", async () => {
    const calls = recordFetch({ variant: { id: 9 } });
    await executeTool({
      app: shopify(),
      tool: tool("update_product_variant"),
      credentials: credentials({ api_version: "2026-07" }),
      input: { variant_id: "9", variant: { price: "19.90" } },
    });

    expect(calls[1].url).toBe("https://acme-dev.myshopify.com/admin/api/2026-07/variants/9.json");
    expect(calls[1].init.method).toBe("PUT");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ variant: { price: "19.90" } });
  });

  test("runs GraphQL and reports throttling as a failure", async () => {
    const calls = recordFetch({
      data: null,
      errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }],
    });
    const result = await executeTool({
      app: shopify(),
      tool: tool("graphql"),
      credentials: credentials(),
      input: { query: "query { shop { currencyCode } }", variables: {} },
    });

    expect(calls[1].url).toBe("https://acme-dev.myshopify.com/admin/api/2026-10/graphql.json");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      query: "query { shop { currencyCode } }",
      variables: {},
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.data)).toContain("THROTTLED");
  });
});

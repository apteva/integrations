import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

type Seen = { url: URL; method: string; headers: Headers; body: any };
async function call(slug: string, name: string, fields: Record<string, string>, input: Record<string, unknown>): Promise<Seen> {
  const app = getAppTemplate(slug)!;
  const tool = app.tools.find(t => t.name === name);
  if (!tool) throw new Error(`missing ${slug}.${name}`);
  let seen: Seen | undefined;
  globalThis.fetch = (async (url: any, init: any) => {
    const raw = init?.body;
    seen = { url: new URL(String(url)), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof raw === "string" && raw ? JSON.parse(raw) : raw };
    return Response.json({ ok: true });
  }) as typeof fetch;
  await executeTool({ app, tool, credentials: { fields }, input });
  return seen!;
}

const SLUGS = { "browser-use-cloud": 62, kernel: 79, tinyfish: 55, "cloudflare-browser-run": 28 };

describe("browser provider catalogs added 2026-12", () => {
  test("load with unique tools, declared path params and no unions", () => {
    for (const [slug, count] of Object.entries(SLUGS)) {
      const app = getAppTemplate(slug)!;
      expect(app.tools).toHaveLength(count);
      expect(new Set(app.tools.map(t => t.name)).size).toBe(count);
      for (const t of app.tools) {
        for (const [, p] of t.path.matchAll(/\{([^}]+)\}/g)) {
          expect(t.input_schema.properties?.[p]).toBeDefined();
          expect(t.input_schema.required).toContain(p);
        }
        const schema = JSON.stringify(t.input_schema);
        expect(schema).not.toMatch(/"(anyOf|oneOf|allOf|\$ref)"/);
      }
      const src = readFileSync(new URL(`../src/apps/${slug}.json`, import.meta.url), "utf8");
      const embedded = readFileSync(new URL(`../../server/integrations-catalog/${slug}.json`, import.meta.url), "utf8");
      expect(embedded).toBe(src);
    }
  });

  test("Browser Use Cloud uses the v4 API, its key header and the chosen region", async () => {
    let r = await call("browser-use-cloud", "create_browser", { api_key: "bu_k" }, { timeout: 30, proxyCountryCode: "fr" });
    expect([r.method, r.url.href]).toEqual(["POST", "https://api.browser-use.com/api/v4/browsers"]);
    expect(r.headers.get("X-Browser-Use-API-Key")).toBe("bu_k");
    expect(r.body).toEqual({ timeout: 30, proxyCountryCode: "fr" });
    r = await call("browser-use-cloud", "get_run_status", { api_key: "bu_k", api_host: "api.eu.browser-use.com" }, { run_id: "r1" });
    expect(r.url.href).toBe("https://api.eu.browser-use.com/api/v4/runs/r1/status");
    r = await call("browser-use-cloud", "get_account", { api_key: "bu_k" }, {});
    expect(r.url.href).toBe("https://api.browser-use.com/api/v2/billing/account");
  });

  test("Kernel sends a bearer key and real field names", async () => {
    let r = await call("kernel", "create_browser", { api_key: "kk" }, { headless: true, timeout_seconds: 300 });
    expect([r.method, r.url.href]).toEqual(["POST", "https://api.onkernel.com/browsers"]);
    expect(r.headers.get("Authorization")).toBe("Bearer kk");
    r = await call("kernel", "click_mouse", { api_key: "kk" }, { id_or_name: "b1", x: 10, y: 20 });
    expect(r.url.pathname).toBe("/browsers/b1/computer/click_mouse");
    expect(r.body).toEqual({ x: 10, y: 20 });
    expect(getAppTemplate("kernel")!.tools.find(t => t.name === "click_mouse")!.input_schema.required).toEqual(["id_or_name", "x", "y"]);
  });

  test("TinyFish routes each product to its own host", async () => {
    let r = await call("tinyfish", "create_browser_session", { api_key: "tf" }, { url: "example.com" });
    expect([r.method, r.url.href]).toEqual(["POST", "https://api.browser.tinyfish.ai/"]);
    expect(r.headers.get("X-API-Key")).toBe("tf");
    r = await call("tinyfish", "search_web", { api_key: "tf" }, { query: "apteva", domain_type: "news" });
    expect(r.url.origin + r.url.pathname).toBe("https://api.search.tinyfish.ai/");
    expect(r.url.searchParams.get("query")).toBe("apteva");
    r = await call("tinyfish", "start_agent_run", { api_key: "tf" }, { url: "https://example.com", goal: "Find the price" });
    expect(r.url.href).toBe("https://agent.tinyfish.ai/v1/automation/run-async");
  });

  test("Cloudflare Browser Run puts the account in the path and cacheTTL in the query", async () => {
    const r = await call("cloudflare-browser-run", "take_screenshot", { token: "cf", account_id: "acc123" }, { url: "https://example.com", cacheTTL: 0, screenshotOptions: { fullPage: true } });
    expect(r.url.origin + r.url.pathname).toBe("https://api.cloudflare.com/client/v4/accounts/acc123/browser-run/screenshot");
    expect(r.url.searchParams.get("cacheTTL")).toBe("0");
    expect(r.headers.get("Authorization")).toBe("Bearer cf");
    expect(r.body).toEqual({ url: "https://example.com", screenshotOptions: { fullPage: true } });
  });
});

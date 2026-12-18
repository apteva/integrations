import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

type Captured = { method: string; path: string; body: string };
let seen: Captured;
let server: ReturnType<typeof Bun.serve>;
beforeAll(() => {
  server = Bun.serve({ port: 0, async fetch(req) {
    const url = new URL(req.url);
    seen = { method: req.method, path: url.pathname, body: await req.text() };
    return new Response(null, { status: 204 });
  } });
});
afterAll(() => server.stop(true));

const app = getAppTemplate("google-search-console")!;
async function call(name: string, input: Record<string, unknown>) {
  const tool = app.tools.find(t => t.name === name)!;
  await executeTool({ app: { ...app, base_url: `http://localhost:${server.port}` }, tool, credentials: { fields: { token: "t" } }, input });
  return seen;
}

describe("Google Search Console", () => {
  test("covers every Search Console API method", () => {
    expect(app.tools.map(t => t.name).sort()).toEqual([
      "add_site", "delete_site", "delete_sitemap", "get_site", "get_sitemap", "inspect_url",
      "list_sitemaps", "list_sites", "query_search_analytics", "submit_sitemap",
    ]);
  });

  test("add and delete a property, encoding it once", async () => {
    let r = await call("add_site", { siteUrl: "sc-domain:example.com" });
    expect([r.method, r.path, r.body]).toEqual(["PUT", "/webmasters/v3/sites/sc-domain%3Aexample.com", ""]);
    r = await call("delete_site", { siteUrl: "https://www.example.com/" });
    expect([r.method, r.path]).toEqual(["DELETE", "/webmasters/v3/sites/https%3A%2F%2Fwww.example.com%2F"]);
  });

  test("submit a sitemap without a body", async () => {
    const r = await call("submit_sitemap", { siteUrl: "https://www.example.com/", feedpath: "https://www.example.com/sitemap.xml" });
    expect([r.method, r.path, r.body]).toEqual(["PUT", "/webmasters/v3/sites/https%3A%2F%2Fwww.example.com%2F/sitemaps/https%3A%2F%2Fwww.example.com%2Fsitemap.xml", ""]);
  });

  test("search analytics sends the full query body", async () => {
    const input = {
      startDate: "2026-12-01", endDate: "2026-12-07", dimensions: ["query", "brandedClassification"],
      type: "web", scope: "generativeAi", dataState: "all", rowLimit: 25000, startRow: 25000,
      dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "page", operator: "contains", expression: "/blog/" }],
        filterLists: [{ dimension: "country", expressions: ["FRA", "BEL"] }] }],
    };
    const r = await call("query_search_analytics", { siteUrl: "sc-domain:example.com", ...input });
    expect(r.path).toBe("/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query");
    expect(JSON.parse(r.body)).toEqual(input);
  });

  test("server ships an identical copy", () => {
    const src = readFileSync(new URL("../src/apps/google-search-console.json", import.meta.url), "utf8");
    const embedded = readFileSync(new URL("../../server/integrations-catalog/google-search-console.json", import.meta.url), "utf8");
    expect(embedded).toBe(src);
  });
});

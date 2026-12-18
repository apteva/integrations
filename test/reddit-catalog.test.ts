import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

async function call(name: string, input: Record<string, unknown>) {
  const app = getAppTemplate("reddit")!;
  const tool = app.tools.find(t => t.name === name)!;
  let seen: { url: URL; method: string; headers: Headers; body: string } | undefined;
  globalThis.fetch = (async (url: any, init: any) => {
    seen = { url: new URL(String(url)), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: String(init?.body ?? "") };
    return Response.json({ json: { errors: [] } });
  }) as typeof fetch;
  await executeTool({ app, tool, credentials: { fields: { token: "tok" } }, input });
  return seen!;
}

describe("reddit catalog", () => {
  test("uses Reddit OAuth with refresh tokens and drops vote", () => {
    const app = getAppTemplate("reddit")!;
    const oauth = (app.auth as any).oauth2;
    expect(oauth.authorize_url).toBe("https://www.reddit.com/api/v1/authorize");
    expect(oauth.token_url).toBe("https://www.reddit.com/api/v1/access_token");
    expect(oauth.extra_authorize_params).toEqual({ duration: "permanent" });
    expect(oauth.token_auth_basic_only).toBe(true);
    expect(oauth.scopes).toEqual(["identity", "read", "submit", "edit"]);
    expect(app.tools.map(t => t.name)).toEqual(["get_me", "get_subreddit_posts", "search", "get_comments", "get_user_about", "submit_post", "comment", "delete_post"]);
    expect(app.description).not.toContain("MCP server");
    const src = readFileSync(new URL("../src/apps/reddit.json", import.meta.url), "utf8");
    expect(readFileSync(new URL("../../server/integrations-catalog/reddit.json", import.meta.url), "utf8")).toBe(src);
  });

  test("writes are form posts with api_type=json", async () => {
    const r = await call("comment", { thing_id: "t3_abc", text: "Nice & clear" });
    expect(r.method).toBe("POST");
    expect(r.url.pathname).toBe("/api/comment");
    expect(r.url.searchParams.get("api_type")).toBe("json");
    expect(r.headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(r.body))).toEqual({ thing_id: "t3_abc", text: "Nice & clear" });
    expect(r.headers.get("Authorization")).toBe("Bearer tok");
    expect(r.headers.get("User-Agent")).toBe("server:ai.apteva.reddit:v1.0");
  });

  test("reads ask for raw JSON and pass paging", async () => {
    const r = await call("search", { q: "subreddit:golang generics", sort: "new", after: "t3_x", limit: 100 });
    expect(r.url.origin + r.url.pathname).toBe("https://oauth.reddit.com/search");
    expect(Object.fromEntries(r.url.searchParams)).toEqual({ raw_json: "1", q: "subreddit:golang generics", sort: "new", after: "t3_x", limit: "100" });
  });
});

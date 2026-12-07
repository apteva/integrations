import { expect, test } from "bun:test";
import app from "../src/apps/fanvue.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

const tool = (name: string) => {
  const t = app.tools.find(t => t.name === name);
  if (!t) throw new Error(`missing tool ${name}`);
  return t as AppToolTemplate;
};

test("fanvue catalog shape", () => {
  const names = app.tools.map(t => t.name);
  expect(new Set(names).size).toBe(names.length);
  for (const t of app.tools) {
    expect(t.name).toMatch(/^[a-z][a-z0-9_]*$/);
    for (const [, p] of t.path.matchAll(/\{(\w+)\}/g)) {
      expect(Object.keys(t.input_schema.properties)).toContain(p);
    }
  }
  expect(app.auth.oauth2.pkce).toBe(true);
  expect(app.auth.oauth2.token_auth_basic_only).toBe(true);
  expect(app.auth.oauth2.scopes).toContain("offline_access");
});

test("fanvue builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({
        m: r.method, p: u.pathname, q: Object.fromEntries(u.searchParams), b: await r.text(),
        auth: r.headers.get("Authorization"), ver: r.headers.get("X-Fanvue-API-Version"),
        idem: r.headers.get("Idempotency-Key"),
      });
      return Response.json({ uuid: "x" });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: tool(name),
        credentials: { fields: { token: "fv-token" } },
        input,
      });

    expect((await run("get_current_user", {})).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/v1/users/me", auth: "Bearer fv-token", ver: app.auth.headers["X-Fanvue-API-Version"] });

    const post = { text: "New set is live", mediaUuids: ["11111111-1111-1111-1111-111111111111"], price: 500, audience: "subscribers" };
    expect((await run("create_post", post)).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/v1/posts" });
    expect(JSON.parse(reqs[1].b)).toEqual(post);

    expect((await run("list_posts", { cursor: "abc", size: 20 })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "GET", p: "/v1/posts", q: { cursor: "abc", size: "20" } });

    expect((await run("send_mass_message", { idempotency_key: "k1", text: "Hi all", includedLists: { smartListIds: ["subscribers"] } })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/v1/chats/mass-messages", idem: "k1" });
    expect(JSON.parse(reqs[3].b)).toEqual({ text: "Hi all", includedLists: { smartListIds: ["subscribers"] } });

    expect((await run("create_creator_post", { creatorUserUuid: "c1", text: "From the agency" })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "POST", p: "/v1/creators/c1/posts" });
    expect(JSON.parse(reqs[4].b)).toEqual({ text: "From the agency" });

    expect((await run("get_earnings", { startDate: "2026-11-01T00:00:00Z", endDate: "2026-12-01T00:00:00Z" })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "GET", p: "/v1/insights/earnings", q: { startDate: "2026-11-01T00:00:00Z", endDate: "2026-12-01T00:00:00Z" } });

    expect((await run("delete_post_comment", { uuid: "p1", commentUuid: "cm1" })).success).toBe(true);
    expect(reqs[6]).toMatchObject({ m: "DELETE", p: "/v1/posts/p1/comments/cm1" });

    const body = { action: "unpublish", experienceUuid: "e1" };
    expect((await run("mint_experience_request_token", { body })).success).toBe(true);
    expect(reqs[7]).toMatchObject({ m: "POST", p: "/v1/experiences/request-token" });
    expect(JSON.parse(reqs[7].b)).toEqual(body);
  } finally {
    server.stop(true);
  }
});

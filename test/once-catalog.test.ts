import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps";
import { executeTool } from "../src/http-executor";

const app = getAppTemplate("once")!;
const tool = (name: string) => app.tools.find(t => t.name === name)!;

// Echo only synthetic requests from the local executor. Never contact ONCE.
async function request(name: string, input: Record<string, unknown> = {}) {
  const definition = tool(name);
  expect(definition.base_url).toBeUndefined();
  expect(definition.path.startsWith("/")).toBe(true);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      return Response.json({
        path: url.pathname,
        method: req.method,
        query: Object.fromEntries(url.searchParams),
        auth: req.headers.get("authorization"),
        body: req.method === "POST" ? await req.json() : null,
      });
    },
  });
  try {
    const result = await executeTool({
      app: { ...app, base_url: "http://127.0.0.1:" + server.port + new URL(app.base_url).pathname },
      tool: definition,
      credentials: { fields: { token: "mock-token" } },
      input,
    });
    return result.data;
  } finally {
    server.stop(true);
  }
}

test("ONCE checks the account with bearer auth and omits it on public metadata", async () => {
  expect(app.base_url).toBe("https://once.app/v1");
  expect(app.health_check?.tool).toBe("get_account");
  expect(await request("get_account")).toMatchObject({
    method: "GET", path: "/v1/me", auth: "Bearer mock-token", query: {},
  });
  expect(await request("get_metadata_rules")).toMatchObject({ path: "/v1/metadata-rules", auth: null });
});

test("ONCE sends artwork, remote audio and audio checks as JSON", async () => {
  const artwork = { type: "coverArt", file_name: "test.jpg", data_base64: "AAE=", mime_type: "image/jpeg" };
  const audio = { type: "audio", url: "https://example.org/demo.wav" };
  const check = { file_url: "/api/files/audio/demo.wav", track_index: 0 };
  for (const [name, path, body] of [
    ["upload_file", "/v1/files", artwork],
    ["import_file_from_url", "/v1/files/from-url", audio],
    ["detect_audio_ai", "/v1/audio/ai-detection", check],
    ["check_audio_match", "/v1/audio/acr-check", check],
  ] as const) {
    expect(await request(name, body)).toMatchObject({ method: "POST", path, query: {}, body });
  }
});

test("ONCE drafts, quotes and paid submissions use distinct payloads and preserve AI disclosure", async () => {
  const release = {
    title: "Test", primary_artist_name: "Example", genre: "Pop", release_date: "2030-07-12",
    cover_art_file_url: "/api/files/cover-art/demo.jpg", distribution_store_ids: [1, 9],
  };
  const tracks = [{
    title: "Demo", explicit_flag: false, contains_ai: true, writers: [{ name: "Test Writer" }],
    audio_file_url: "/api/files/audio/demo.wav",
  }];
  const draft = { release, tracks, mode: "delta" };
  expect(await request("save_draft", draft)).toMatchObject({ path: "/v1/drafts", body: draft });
  const quote = { tracks, token_offset: false };
  expect(await request("quote_release", quote)).toMatchObject({ path: "/v1/releases/quote", body: quote });

  const schema = tool("submit_release").input_schema;
  expect(schema.required).toContain("approved");
  expect(schema.properties).toMatchObject({ approved: { const: true } });
  const submission = { ...quote, release, release_id: "draft-1" };
  expect(await request("submit_release", { ...submission, approved: true })).toEqual({
    path: "/v1/releases", method: "POST", query: {}, auth: "Bearer mock-token", body: submission,
  });
  const matched = { ...submission, rights_confirmed: true };
  expect(await request("submit_release", { ...matched, approved: true })).toMatchObject({ body: matched });
});

test("ONCE resolves release IDs in paths and keeps report filters in the query", async () => {
  const id = "1883294b-c807-4d40-bd4a-9741fa3eca63";
  expect(await request("get_release_status", { id })).toMatchObject({
    method: "GET", path: `/v1/releases/${id}/status`, query: {},
  });
  expect(await request("get_release_analytics", { id, from_date: "2026-01-01", include_tracks: false }))
    .toMatchObject({ path: `/v1/releases/${id}/analytics`, query: { from_date: "2026-01-01", include_tracks: "false" } });
  expect(await request("list_royalty_lines", { release_id: id, cursor: "a+b=", limit: 25 }))
    .toMatchObject({ path: "/v1/royalties/lines", query: { release_id: id, cursor: "a+b=", limit: "25" } });
});

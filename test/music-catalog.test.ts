import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps";
import { executeTool } from "../src/http-executor";
import { generateMcpServer } from "../src/mcp-generator";
import { exchangeCode, getAuthorizationUrl, refreshAccessToken } from "../src/oauth";
import type { Connection } from "../src/types";

type RequestRecord = { url: URL; method: string; headers: Headers; body: Record<string, unknown> };

async function withMock(run: (base: string, requests: RequestRecord[]) => Promise<void>) {
  const requests: RequestRecord[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const text = await req.text();
      const body = text.startsWith("{") ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
      requests.push({ url, method: req.method, headers: req.headers, body });
      if (url.pathname === "/v1/music") {
        return new Response(new Uint8Array([0, 1]), { headers: { "Content-Type": "audio/mpeg" } });
      }
      if (url.pathname === "/token") return Response.json({ access_token: "mock-access" });
      if (url.pathname.includes("lyria-4")) {
        return Response.json({ candidates: [{ content: { role: "model", parts: [
          { text: "plan" }, { inlineData: { mimeType: "audio/mpeg", data: "AAE=" }, thoughtSignature: "opaque" },
        ] } }] });
      }
      return Response.json({ id: "job-1", status: "queued" });
    },
  });
  try {
    await run("http://127.0.0.1:" + server.port, requests);
  } finally {
    server.stop(true);
  }
}

function call(base: string, slug: string, name: string, input: Record<string, unknown>) {
  const app = getAppTemplate(slug)!;
  const tool = app.tools.find(t => t.name === name)!;
  expect(tool.base_url).toBeUndefined();
  expect(tool.path.startsWith("/")).toBe(true);
  return executeTool({
    app: { ...app, base_url: base + new URL(app.base_url).pathname },
    tool, input, credentials: { fields: { api_key: "test-key" } },
  });
}

test("Eleven Music defaults to v2.5 on the wire and preserves explicit legacy plans", () =>
  withMock(async (base, requests) => {
    await call(base, "elevenlabs", "create_composition_plan", { prompt: "test" });
    const output = await call(base, "elevenlabs", "generate_music", {
      prompt: "test", force_instrumental: true, output_format: "mp3_44100_128",
    });
    const plan = { chunks: [{ duration_ms: 5000 }] };
    await call(base, "elevenlabs", "generate_music", { composition_plan: plan, seed: 0 });
    await call(base, "elevenlabs", "create_composition_plan", { prompt: "test", model_id: "music_v1" });
    await call(base, "elevenlabs", "generate_music", { composition_plan: { sections: [] }, model_id: "music_v1" });
    expect(requests.map(r => r.url.pathname)).toEqual(["/v1/music/plan", "/v1/music", "/v1/music", "/v1/music/plan", "/v1/music"]);
    expect(requests.every(r => r.method === "POST" && r.headers.get("xi-api-key") === "test-key")).toBe(true);
    expect(requests[0].body).toEqual({ prompt: "test", model_id: "music_v2_5" });
    expect(requests[1].body).toEqual({ prompt: "test", force_instrumental: true, model_id: "music_v2_5" });
    expect(requests[1].url.searchParams.get("output_format")).toBe("mp3_44100_128");
    expect(output.data).toMatchObject({ _binary: true, mimeType: "audio/mpeg", base64: "AAE=" });
    expect(requests[2].body).toEqual({ composition_plan: plan, seed: 0, model_id: "music_v2_5" });
    expect(requests[3].body.model_id).toBe("music_v1");
    expect(requests[4].body).toEqual({ model_id: "music_v1", composition_plan: { sections: [] } });
  }));

test("Mureka V9.6 submits one track by default and polls the correct task family", () =>
  withMock(async (base, requests) => {
    expect(getAppTemplate("mureka")!.base_url).toBe("https://api.mureka.ai/v1");
    await call(base, "mureka", "generate_lyrics", { prompt: "test" });
    for (const kind of ["song", "instrumental"]) {
      const input = kind === "song" ? { lyrics: "test", gender: "female" } : { n: 2, stream: false };
      const job = await call(base, "mureka", "generate_" + kind, { prompt: "test", duration: 120, ...input });
      const { id } = job.data as { id: string };
      await call(base, "mureka", "get_" + kind + "_task", { task_id: id });
    }
    expect(requests.map(r => r.method + " " + r.url.pathname + r.url.search)).toEqual([
      "POST /v1/lyrics/generate", "POST /v1/song/generate", "GET /v1/song/query/job-1",
      "POST /v1/instrumental/generate", "GET /v1/instrumental/query/job-1",
    ]);
    expect(requests.every(r => r.headers.get("authorization") === "Bearer test-key")).toBe(true);
    expect(requests[1].body).toEqual({ model: "mureka-9.6", n: 1, prompt: "test", lyrics: "test", gender: "female", duration: 120 });
    expect(requests[3].body).toEqual({ model: "mureka-9.6", n: 2, prompt: "test", duration: 120, stream: false });
  }));

test("Lyria 4 keeps the signed audio part intact across edit turns", () =>
  withMock(async (base, requests) => {
    const turn = { role: "user", parts: [{ text: "test" }] };
    const generated = await call(base, "gemini", "generate_music", { contents: [turn] });
    const previous = (generated.data as { candidates: { content: unknown }[] }).candidates[0].content;
    const edit = { contents: [turn, previous, { role: "user", parts: [{ text: "edit" }] }],
      generationConfig: { responseFormat: { audio: { mimeType: "AUDIO_WAV" } } } };
    await call(base, "gemini", "generate_music", edit);
    for (const r of requests) {
      expect(r.method).toBe("POST");
      expect(r.url.pathname).toBe("/v1beta/models/lyria-4:generateContent");
      expect(r.headers.get("x-goog-api-key")).toBe("test-key");
    }
    expect(requests[1].body).toEqual(edit);
    expect(previous).toMatchObject({ parts: [{ text: "plan" }, { thoughtSignature: "opaque", inlineData: { data: "AAE=" } }] });
  }));

test("Suno delegates discovery to the hosted MCP server and uses a public OAuth client", () =>
  withMock(async (base, requests) => {
    const app = getAppTemplate("suno")!;
    expect(app.kind).toBe("remote_mcp");
    expect(app.auth.oauth2!.pkce).toBe(true);
    const codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const opts = { app, clientId: "test-client", redirectUri: "https://example.test/return", codeVerifier };
    const auth = new URL(getAuthorizationUrl({ ...opts, state: "test-state" }));
    expect(auth.origin + auth.pathname).toBe("https://studio-api-prod.suno.com/api/v2/external/oauth/authorize/");
    expect(auth.searchParams.get("client_id")).toBe("test-client");
    expect(auth.searchParams.get("resource")).toBe("https://api.suno.com/mcp");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    expect(auth.searchParams.get("code_challenge")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(auth.href).not.toContain(codeVerifier);
    expect(() => getAuthorizationUrl({ ...opts, codeVerifier: undefined })).toThrow("PKCE");
    expect(() => getAuthorizationUrl({ ...opts, codeVerifier: "short" })).toThrow("PKCE");
    const mock = structuredClone(app);
    mock.auth.oauth2!.token_url = base + "/token";
    await expect(exchangeCode({ ...opts, app: mock, code: "test-code", codeVerifier: undefined })).rejects.toThrow("PKCE");
    expect(requests).toHaveLength(0);
    const tokens = await exchangeCode({ ...opts, app: mock, code: "test-code" });
    await refreshAccessToken({ app: mock, clientId: opts.clientId, refreshToken: "test-refresh" });
    expect(requests[0].body.code_verifier).toBe(codeVerifier);
    expect(requests[1].body).not.toHaveProperty("code_verifier");
    for (const r of requests) {
      expect(r.body.resource).toBe("https://api.suno.com/mcp");
      expect(r.body).not.toHaveProperty("client_secret");
    }
    const server = generateMcpServer({ id: "local", credentials: tokens } as Connection, app);
    expect(server.tools).toEqual([]);
    expect(server.remote).toEqual({ transport: "http", url: "https://api.suno.com/mcp", headers: { Authorization: "Bearer mock-access" } });
  }));

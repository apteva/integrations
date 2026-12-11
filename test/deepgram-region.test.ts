import { afterEach, describe, expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

async function calledUrl(name: string, fields: Record<string, string>, input: Record<string, unknown> = {}) {
  const app = getAppTemplate("deepgram")!;
  const tool = app.tools.find(t => t.name === name)!;
  let called = "";
  globalThis.fetch = (async (url: any) => { called = String(url); return Response.json({}); }) as typeof fetch;
  await executeTool({ app, tool, credentials: { fields }, input });
  return new URL(called);
}

describe("Deepgram region", () => {
  const audio = { url: "https://example.com/audio.wav" };
  test("a connection without a region transcribes on the global host", async () => {
    const url = await calledUrl("listen", { api_key: "k" }, audio);
    expect(url.origin + url.pathname).toBe("https://api.deepgram.com/v1/listen");
  });
  test("an EU connection transcribes on the EU host", async () => {
    const url = await calledUrl("listen", { api_key: "k", api_host: "api.eu.deepgram.com" }, audio);
    expect(url.origin + url.pathname).toBe("https://api.eu.deepgram.com/v1/listen");
  });
  test("every other tool stays on the global host", async () => {
    const app = getAppTemplate("deepgram")!;
    expect(app.tools.filter(t => t.base_url).map(t => t.name)).toEqual(["listen"]);
    const url = await calledUrl("list_projects", { api_key: "k", api_host: "api.eu.deepgram.com" });
    expect(url.origin).toBe("https://api.deepgram.com");
  });
});

import { expect, test } from "bun:test";
import app from "../src/apps/elevenlabs.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("create_ivc_voice sends repeated multipart parts named files", async () => {
  let received: { method: string; path: string; form: FormData } | null = null;
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      received = { method: r.method, path: new URL(r.url).pathname, form: await r.formData() };
      return Response.json({ voice_id: "v1", requires_verification: false });
    },
  });
  try {
    const mp3 = Buffer.from("ID3 fake mp3 bytes").toString("base64");
    const result = await executeTool({
      app: { ...app, base_url: `http://127.0.0.1:${server.port}/v1` } as AppTemplate,
      tool: app.tools.find(t => t.name === "create_ivc_voice") as AppToolTemplate,
      credentials: { fields: { api_key: "xi-test" } },
      input: {
        name: "Test voice",
        files: [`data:audio/mpeg;base64,${mp3}`, `data:audio/mpeg;base64,${mp3}`],
        filename: "sample.mp3",
        remove_background_noise: true,
      },
    });
    expect(result.success).toBe(true);
    expect(received!.method).toBe("POST");
    expect(received!.path).toBe("/v1/voices/add");

    const form = received!.form;
    expect(form.has("files[]")).toBe(false);
    const files = form.getAll("files") as File[];
    expect(files.length).toBe(2);
    expect(files.map(f => f.name)).toEqual(["1-sample.mp3", "2-sample.mp3"]);
    expect(files[0].type).toBe("audio/mpeg");
    expect(Buffer.from(await files[0].arrayBuffer()).toString()).toBe("ID3 fake mp3 bytes");
    expect(form.get("name")).toBe("Test voice");
    expect(form.get("remove_background_noise")).toBe("true");
    expect(form.has("filename")).toBe(false);
  } finally {
    server.stop(true);
  }
});

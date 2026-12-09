import { expect, test } from "bun:test";
import app from "../src/apps/elevenlabs.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("elevenlabs speech-to-text tools build requests", async () => {
  const reqs: { method: string; path: string; query: Record<string, string>; key: string | null; form?: FormData }[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      const isForm = (r.headers.get("content-type") || "").startsWith("multipart/form-data");
      reqs.push({
        method: r.method,
        path: u.pathname,
        query: Object.fromEntries(u.searchParams),
        key: r.headers.get("xi-api-key"),
        form: isForm ? await r.formData() : undefined,
      });
      return Response.json({ text: "Hello world!", language_code: "en", words: [] });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/v1` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { api_key: "xi-test" } },
        input,
      });

    const mp3 = Buffer.from("ID3 fake mp3 bytes").toString("base64");
    expect((await run("speech_to_text", {
      model_id: "scribe_v2",
      file: `data:audio/mpeg;base64,${mp3}`,
      filename: "call.mp3",
      diarize: true,
      num_speakers: 2,
      keyterms: ["Apteva", "Fanvue"],
      additional_formats: [{ format: "srt" }],
      enable_logging: false,
    })).success).toBe(true);
    const first = reqs[0];
    expect(first).toMatchObject({ method: "POST", path: "/v1/speech-to-text", query: { enable_logging: "false" }, key: "xi-test" });
    const form = first.form!;
    const file = form.get("file") as File;
    expect(file.name).toBe("call.mp3");
    expect(file.type).toBe("audio/mpeg");
    expect(form.get("model_id")).toBe("scribe_v2");
    expect(form.get("diarize")).toBe("true");
    expect(form.get("num_speakers")).toBe("2");
    expect(form.getAll("keyterms")).toEqual(["Apteva", "Fanvue"]);
    expect(JSON.parse(form.get("additional_formats") as string)).toEqual([{ format: "srt" }]);
    expect(form.has("filename")).toBe(false);
    expect(form.has("enable_logging")).toBe(false);

    expect((await run("speech_to_text", { model_id: "scribe_v3", source_url: "https://example.com/talk.mp4", secondary_language_codes: ["fr", "de"] })).success).toBe(true);
    expect(reqs[1].form!.has("file")).toBe(false);
    expect(reqs[1].form!.get("source_url")).toBe("https://example.com/talk.mp4");
    expect(reqs[1].form!.getAll("secondary_language_codes")).toEqual(["fr", "de"]);

    expect((await run("get_transcript", { transcription_id: "tr_1" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ method: "GET", path: "/v1/speech-to-text/transcripts/tr_1" });

    expect((await run("delete_transcript", { transcription_id: "tr_1" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ method: "DELETE", path: "/v1/speech-to-text/transcripts/tr_1" });
  } finally {
    server.stop(true);
  }
});

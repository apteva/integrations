import { expect, test } from "bun:test";
import app from "../src/apps/arliai.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("arliai builds requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: u.searchParams, b: await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ ok: true });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}` } as AppTemplate,
        tool: app.tools.find((t) => t.name === name) as AppToolTemplate,
        credentials: { fields: { token: "ak" } },
        input,
      });

    const chat = {
      multi_models: ["Gemma-4-31B-Lilith-v1.0", "GLM-4.7"],
      messages: [{ role: "user", content: "Hi" }],
      min_p: 0.05,
      top_k: 40,
      bad_words: ["foo"],
      hide_thinking: true,
      structured_outputs: { choice: ["yes", "no"] },
    };
    expect((await run("chat_completion", chat)).success).toBe(true);
    expect(reqs[0].m).toBe("POST");
    expect(reqs[0].p).toBe("/v1/chat/completions");
    expect(reqs[0].auth).toBe("Bearer ak");
    expect(JSON.parse(reqs[0].b)).toEqual(chat);

    expect((await run("get_model_status", {})).success).toBe(true);
    expect(reqs[1].m).toBe("GET");
    expect(reqs[1].p).toBe("/model/all");

    const emb = { model: "EMB", input: ["a", "b"], encoding_format: "base64", embed_dtype: "float16" };
    expect((await run("create_embedding", emb)).success).toBe(true);
    expect(reqs[2].p).toBe("/v1/embeddings");
    expect(JSON.parse(reqs[2].b)).toEqual(emb);

    const img = { model: "IMG", prompt: "a lighthouse", size: "1024x1024", n: 1, num_inference_steps: 30, guidance_scale: 3 };
    expect((await run("generate_image", img)).success).toBe(true);
    expect(reqs[3].m).toBe("POST");
    expect(reqs[3].p).toBe("/v1/images/generations");
    expect(JSON.parse(reqs[3].b)).toEqual(img);

    const t2i = { sd_model_checkpoint: "SDX", prompt: "a cat", width: 1024, height: 1024, steps: 20, enable_hr: true };
    expect((await run("txt2img", t2i)).success).toBe(true);
    expect(reqs[4].p).toBe("/v1/txt2img");
    expect(JSON.parse(reqs[4].b)).toEqual(t2i);

    expect((await run("list_control_models", { model: "SDX", unit_type: "t2i adapter" })).success).toBe(true);
    expect(reqs[5].m).toBe("GET");
    expect(reqs[5].p).toBe("/v1/control-models");
    expect(Object.fromEntries(reqs[5].q)).toEqual({ model: "SDX", unit_type: "t2i adapter" });
    expect(reqs[5].b).toBe("");
  } finally {
    server.stop(true);
  }
});

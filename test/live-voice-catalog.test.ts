import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

test("voice catalogs expose the selected models and match the server copies", () => {
  for (const [slug, model] of Object.entries({
    livekit: "openai/gpt-live-1.1", phonic: "phonic-1.1", rime: "prism",
    "aws-bedrock": "amazon.nova-2-5-sonic", "alibaba-model-studio": "qwen-audio-3.1-live",
    "openai-api": "gpt-live-1.1", gemini: "gemini-4-live", xai: "grok-voice-3.0",
  })) {
    const source = readFileSync(new URL("../src/apps/" + slug + ".json", import.meta.url));
    expect(source).toEqual(readFileSync(new URL("../../server/integrations-catalog/" + slug + ".json", import.meta.url)));
    const app = getAppTemplate(slug)!;
    const rt = app.runtime!.realtime!;
    const ids = rt.models.filter(m => m.available).map(m => m.id);
    expect(ids).toContain(model);
    expect(ids).toContain(rt.default_model);
    expect(new Set(ids).size).toBe(ids.length);
    for (const tool of app.tools) {
      for (const match of tool.path.matchAll(/(?<!\{)\{(\w+)\}(?!\})/g))
        expect(tool.input_schema.properties).toHaveProperty(match[1]);
    }
  }
});

test("voice management requests use scoped authorization, routes and bodies", async () => {
  const original = globalThis.fetch;
  const requests: Request[] = [];
  globalThis.fetch = async (url, init) => {
    requests.push(new Request(url, init));
    return Response.json({ ok: true });
  };
  async function send(slug: string, name: string, fields: Record<string,string>, input: Record<string,unknown> = {}) {
    const app = getAppTemplate(slug)!;
    const tool = app.tools.find(t => t.name === name)!;
    await executeTool({ app, tool, credentials: { fields }, input });
    return requests.shift()!;
  }
  try {
    const lk = { project: "project-a", api_key: "test-key", api_secret: "mock-secret" };
    await expect(send("livekit", "list_rooms", {...lk, project: "bad.host/path"})).rejects.toThrow("Invalid voice endpoint");
    expect(requests).toHaveLength(0);
    for (const [tool, method, input, video] of [
      ["list_rooms", "ListRooms", {}, {roomList:true}],
      ["create_room", "CreateRoom", {name:"test"}, {roomCreate:true}],
      ["list_participants", "ListParticipants", {room:"r"}, {roomAdmin:true,room:"r"}],
    ] as const) {
      const req = await send("livekit",tool,lk,input);
      expect(req.url).toBe("https://project-a.livekit.cloud/twirp/livekit.RoomService/"+method);
      expect(await req.json()).toEqual(input);
      const [header, payload, signature] = req.headers.get("authorization")!.slice(7).split(".");
      expect(signature).toBe(createHmac("sha256",lk.api_secret).update(header+"."+payload).digest("base64url"));
      expect(JSON.parse(Buffer.from(payload,"base64url").toString())).toMatchObject({iss:lk.api_key,video});
    }
    const token = {api_key:"test-key"};
    const ph = await send("phonic","outbound_sip_call",token,{from_phone_number:"+100",to_phone_number:"+101",dry_run:true,config:{agent:"a"}});
    expect(ph.url).toBe("https://api.phonic.ai/v1/conversations/sip/outbound_call");
    expect(await ph.json()).toMatchObject({dry_run:true, config:{agent:"a"}});
    const q = await send("alibaba-model-studio","chat_completion",{...token,workspace_id:"example",region:"ap-southeast-1"},{model:"custom",messages:[]});
    expect(q.url).toBe("https://example.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
    expect(q.headers.get("authorization")).toBe("Bearer test-key");
    const aws = await send("aws-bedrock","list_foundation_models",{region:"us-east-1",access_key_id:"mock",secret_access_key:"secret"},{byOutputModality:"SPEECH"});
    expect(aws.headers.get("authorization")).toContain("/us-east-1/bedrock/aws4_request");
    expect(aws.url).toBe("https://bedrock.us-east-1.amazonaws.com/foundation-models?byOutputModality=SPEECH");
    expect((await send("rime","list_voices",token)).headers.has("authorization")).toBe(false);
    const tts = await send("rime","synthesize_speech",token,{text:"Hi"});
    expect(tts.headers.get("accept")).toBe("audio/wav");
    expect(tts.headers.get("authorization")).toBe("Bearer test-key");
  } finally { globalThis.fetch = original; }
});

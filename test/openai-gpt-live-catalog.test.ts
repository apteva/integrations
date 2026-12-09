import { expect, test } from "bun:test";
import openai from "../src/apps/openai-api.json";

test("OpenAI realtime catalog offers GPT-Live 1.1 alongside GPT-Live 1", () => {
  const models = openai.runtime.realtime.models;
  const live11 = models.find((m) => m.id === "gpt-live-1.1");
  expect(live11).toMatchObject({ available: true, voices: ["brise", "sillage"], default_voice: "brise" });
  expect(models.find((m) => m.id === "gpt-live-1")).toBeDefined();
  expect(openai.runtime.realtime.default_model).toBe("gpt-realtime-2.1");
});

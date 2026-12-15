import { expect, test } from "bun:test";
import openai from "../src/apps/openai-api.json";

test("OpenAI realtime catalog offers GPT-Live 1.1 alongside GPT-Live 1", () => {
  const models = openai.runtime.realtime.models;
  const live11 = models.find((m) => m.id === "gpt-live-1.1");
  expect(live11).toMatchObject({ available: true, default_voice: "brise" });
  const voices = live11?.voices ?? [];
  expect(new Set(voices).size).toBe(voices.length);
  for (const voice of ["brise", "sillage", "pearl", "noeul"]) expect(voices).toContain(voice);
  expect(models.find((m) => m.id === "gpt-live-1")?.voices).toEqual(["brise", "sillage"]);
  expect(openai.runtime.realtime.default_model).toBe("gpt-realtime-2.1");
});

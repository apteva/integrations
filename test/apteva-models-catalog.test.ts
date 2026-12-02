import { describe, expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";

describe("Apteva Models integration catalog", () => {
  const app = getAppTemplate("apteva-models")!;

  test("is an LLM provider agents can run on with a person's own key", () => {
    expect(app).toBeTruthy();
    expect(app.runtime).toMatchObject({
      role: "llm",
      provider_key: "apteva-models",
      env: {
        APTEVA_MODELS_API_KEY: "{{credentials.api_key}}",
        APTEVA_MODELS_BASE_URL: "{{credentials.base_url}}",
      },
    });
  });

  test("lets the service's address be changed on the connection", () => {
    expect(app.base_url).toBe("{{credential.base_url}}");
    const field = app.auth.credential_fields?.find((f) => f.name === "base_url");
    expect(field?.required).toBe(false);
    expect(field?.default).toBe("https://services.apteva.ai/models/v1");
    // The address is not a secret: it may be shown back to the person.
    expect((field as { exposure?: string } | undefined)?.exposure).toBe("public");
  });

  test("asks only for the key", () => {
    const required = (app.auth.credential_fields ?? []).filter((f) => f.required).map((f) => f.name);
    expect(required).toEqual(["api_key"]);
    expect(app.auth.headers).toMatchObject({ Authorization: "Bearer {{api_key}}" });
  });

  test("offers chat and the model list", () => {
    expect(app.tools.map((tool) => tool.name)).toEqual(["chat_completion", "list_models"]);
  });
});

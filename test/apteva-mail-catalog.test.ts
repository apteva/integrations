import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";

const base = "http://127.0.0.1:5280/api/apps/api/_install/1/gw/mail";

async function call(name: string, input: Record<string, unknown>, check: (url: string, init?: RequestInit) => void) {
  const app = getAppTemplate("apteva-mail")!;
  const tool = app.tools.find(t => t.name === name)!;
  const original = globalThis.fetch;
  globalThis.fetch = async (target, init) => {
    check(String(target), init);
    return Response.json({ ok: true });
  };
  try {
    return await executeTool({ app, tool, input, credentials: { fields: { api_key: "key_test", base_url: base } } });
  } finally {
    globalThis.fetch = original;
  }
}

test("Apteva Mail sends the key as X-API-Key to the configured gateway URL", async () => {
  const result = await call("send_email", { from: "bot@acme.apteva.dev", to: ["a@example.com"], subject: "Hi", text: "Hello" }, (url, init) => {
    expect(url).toBe(`${base}/v1/messages`);
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("x-api-key")).toBe("key_test");
    expect(headers.get("authorization")).toBeNull();
    expect(JSON.parse(String(init?.body))).toEqual({ from: "bot@acme.apteva.dev", to: ["a@example.com"], subject: "Hi", text: "Hello" });
  });
  expect(result.success).toBe(true);
});

test("Apteva Mail fills path ids and sends list filters as a query", async () => {
  await call("reply_to_message", { message_id: 42, text: "Sure" }, (url, init) => {
    expect(url).toBe(`${base}/v1/messages/42/reply`);
    expect(JSON.parse(String(init?.body))).toEqual({ text: "Sure" });
  });
  await call("list_messages", { direction: "in", limit: 5 }, url => {
    const u = new URL(url);
    expect(u.pathname).toBe("/api/apps/api/_install/1/gw/mail/v1/messages");
    expect(u.searchParams.get("direction")).toBe("in");
    expect(u.searchParams.get("limit")).toBe("5");
  });
  await call("list_messages", { direction: "in", after_id: 19 }, url => {
    const u = new URL(url);
    expect(u.searchParams.get("after_id")).toBe("19");
    expect(u.searchParams.has("offset")).toBe(false);
  });
});

test("Apteva Mail sends threading headers with send_email", async () => {
  await call("send_email", { from: "bot@acme.apteva.dev", to: ["a@example.com"], subject: "Re: Hi", text: "Yes", in_reply_to: "<b@x>", references: "<a@x> <b@x>" }, (_url, init) => {
    expect(JSON.parse(String(init?.body))).toMatchObject({ in_reply_to: "<b@x>", references: "<a@x> <b@x>" });
  });
  const app = getAppTemplate("apteva-mail")!;
  const list = app.tools.find(t => t.name === "list_messages")!;
  expect(Object.keys((list.input_schema as any).properties).sort()).toEqual(["after_id", "direction", "limit"]);
});

test("Apteva Mail has only the gateway's tools and no webhooks", () => {
  const app = getAppTemplate("apteva-mail")!;
  expect(app.webhooks).toBeUndefined();
  expect(app.tools.map(t => t.name).sort()).toEqual(["get_domain", "get_message", "get_usage", "list_messages", "reply_to_message", "send_email"]);
  expect(app.auth.credential_fields).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "base_url", required: false, default: "https://services.apteva.ai/mail" }),
  ]));
});

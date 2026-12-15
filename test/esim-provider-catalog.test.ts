import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getAppTemplate } from "../src/apps/index.js";
import { executeTool } from "../src/http-executor.js";
import type { ConnectionCredentials } from "../src/types.js";

const slugs = ["esim-access", "fully-signal", "gigs-telecom", "megaesim", "airalo", "esimerge", "telnyx"];

async function captureRequests(run: (requests: Request[]) => Promise<void>, respond?: (request: Request) => Response) {
  const originalFetch = globalThis.fetch;
  const requests: Request[] = [];
  globalThis.fetch = async (url, init) => {
    const request = new Request(url, init);
    requests.push(request);
    return respond?.(request) ?? Response.json({ ok: true });
  };
  try {
    await run(requests);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function call(slug: string, name: string, input: Record<string, unknown>, credentials: ConnectionCredentials = { fields: { api_key: "test-key" } }) {
  const app = getAppTemplate(slug)!;
  const tool = app.tools.find((candidate) => candidate.name === name)!;
  return executeTool({ app, tool, credentials, input });
}

test("eSIM connector definitions match the embedded catalog and declare all path inputs", () => {
  for (const slug of slugs) {
    const source = readFileSync(new URL(`../src/apps/${slug}.json`, import.meta.url));
    expect(source).toEqual(readFileSync(new URL(`../../server/integrations-catalog/${slug}.json`, import.meta.url)));
    const app = getAppTemplate(slug)!;
    expect(app.tools.some((tool) => tool.name === app.health_check?.tool)).toBe(true);
    expect(new Set(app.tools.map((tool) => tool.name)).size).toBe(app.tools.length);
    for (const tool of app.tools) {
      for (const [, param] of tool.path.matchAll(/(?<!\{)\{(\w+)\}/g)) {
        expect(tool.input_schema.required).toContain(param);
      }
    }
  }
});

test("eSIM Access passes the provider transaction ID and handles its success flag", async () => {
  await captureRequests(async (requests) => {
    const input = { transactionId: "purchase-1", packageInfoList: [{ packageCode: "plan-a", count: 2 }] };
    const order = await call("esim-access", "order_esims", input);
    expect(order.success).toBe(true);
    expect(order.data).toMatchObject({ obj: { orderNo: "order-1" } });
    const sms = await call("esim-access", "send_sms_to_esim", { esimTranNo: "profile-1", message: "Your plan is active" });
    expect(sms.success).toBe(false);
    expect(sms.data).toMatchObject({ message: "Profile does not support SMS" });
    expect(await requests[0].json()).toEqual(input);
    expect(await requests[1].json()).toEqual({ esimTranNo: "profile-1", message: "Your plan is active" });
  }, (request) => {
    expect(request.headers.get("RT-AccessCode")).toBe("test-key");
    expect(request.method).toBe("POST");
    if (new URL(request.url).pathname.endsWith("/esim/order")) {
      return Response.json({ success: true, errorCode: null, obj: { orderNo: "order-1" } });
    }
    expect(request.url).toBe("https://api.esimaccess.com/api/v1/open/esim/sendSms");
    return Response.json({ success: false, errorCode: "400", errorMsg: "Profile does not support SMS" });
  });
});

test("Fully Signal purchases eSIMs and numbers separately and can clear inbound call forwarding", async () => {
  await captureRequests(async (requests) => {
    await call("fully-signal", "order_esim", { package_id: "travel-5g", idempotency_key: "data-order" });
    await call("fully-signal", "order_phone_number", { location: "location-id", plan: "number-plan", idempotency_key: "number-order" });
    await call("fully-signal", "update_phone_number", { id: "number/id", forward_calls_to: null });
    await call("fully-signal", "list_sms", { id: "number-1", direction: "inbound" });

    const [order, number, forwarding, sms] = requests;
    expect(order.url).toBe("https://fullysignal.com/api/v1/orders");
    expect(await order.json()).toEqual({ package_id: "travel-5g" });
    expect(number.url).toBe("https://fullysignal.com/api/v1/numbers");
    expect(number.headers.get("Idempotency-Key")).toBe("number-order");
    expect(await number.json()).toEqual({ location: "location-id", plan: "number-plan" });
    expect(forwarding.url).toBe("https://fullysignal.com/api/v1/numbers/number%2Fid");
    expect(forwarding.method).toBe("PATCH");
    expect(await forwarding.json()).toEqual({ forward_calls_to: null });
    expect(sms.url).toBe("https://fullysignal.com/api/v1/numbers/number-1/sms?direction=inbound");
  });
});

test("Gigs uses project-scoped provisioning, activation and usage routes", async () => {
  await captureRequests(async (requests) => {
    const credentials = { fields: { api_key: "gigs-key", project_id: "project-a" } };
    await call("gigs-telecom", "list_plans", { coverageCountry: "ES,FR", simType: "eSIM" }, credentials);
    await call("gigs-telecom", "create_subscription", { plan: "plan-a", user: "user-a", sim: "auto", idempotency_key: "create-subscription" }, credentials);
    await call("gigs-telecom", "get_sim_credentials", { sim: "sim-a" }, credentials);
    await call("gigs-telecom", "get_subscription_usage", { subscription: "subscription-a", aggregation: "daily,country" }, credentials);

    const [plans, subscription, install, usage] = requests;
    expect(plans.url).toBe("https://api.gigs.com/projects/project-a/plans?coverageCountry=ES%2CFR&simType=eSIM");
    expect(subscription.url).toBe("https://api.gigs.com/projects/project-a/subscriptions");
    expect(subscription.headers.get("Authorization")).toBe("Bearer gigs-key");
    expect(subscription.headers.get("Idempotency-Key")).toBe("create-subscription");
    expect(await subscription.json()).toEqual({ plan: "plan-a", user: "user-a", sim: "auto" });
    expect(install.url).toBe("https://api.gigs.com/projects/project-a/sims/sim-a/credentials");
    expect(usage.url).toBe("https://api.gigs.com/projects/project-a/subscriptions/subscription-a/usage?aggregation=daily%2Ccountry");
  });
});

test("MegaEsim and eSimerge keep their distinct purchase and idempotency contracts", async () => {
  await captureRequests(async (requests) => {
    const megaOrder = { planId: 73, idempotencyKey: "mega-order", activation: { startDate: "2027-01-15", durationMonths: 2 } };
    await call("megaesim", "order_esim", megaOrder);
    await call("megaesim", "get_esim_usage", { iccid: "8912345678901234567", refresh: 1 });
    await call("esimerge", "list_plans", { type: "calling", country: "ES", page: 2 });
    await call("esimerge", "top_up_esim", { esim_id: "profile-id", topup_package_id: "topup-id", idempotency_key: "same-topup" });

    const [mega, usage, plans, topup] = requests;
    expect(mega.url).toBe("https://api.megaesim.us/api/v1/orders");
    expect(await mega.json()).toEqual(megaOrder);
    expect(usage.url).toBe("https://api.megaesim.us/api/v1/esims/8912345678901234567/usage?refresh=1");
    expect(plans.url).toBe("https://portal.esimerge.com/api/public/v1/catalog?type=calling&country=ES&page=2");
    expect(topup.url).toBe("https://portal.esimerge.com/api/public/v1/orders/topup");
    expect(topup.headers.get("Idempotency-Key")).toBe("same-topup");
    expect(await topup.json()).toEqual({ esim_id: "profile-id", topup_package_id: "topup-id" });
  });
});

test("Airalo reuses its access token and sends purchases as multipart forms", async () => {
  await captureRequests(async (requests) => {
    const credentials = { fields: { client_id: "test-client", client_secret: "test-secret" } };
    expect((await call("airalo", "order_esims", { package_id: "plan-a", quantity: 2, "copy_address[]": ["first@example.com", "second@example.com"] }, credentials)).success).toBe(true);
    expect((await call("airalo", "get_esim_usage", { sim_iccid: "8912345678901234567" }, credentials)).success).toBe(true);

    expect(requests).toHaveLength(3);
    const [token, order, usage] = requests;
    expect(token.url).toBe("https://partners-api.airalo.com/v2/token");
    expect(Object.fromEntries(new URLSearchParams(await token.text()))).toEqual({ client_id: "test-client", client_secret: "test-secret", grant_type: "client_credentials" });
    expect(order.url).toBe("https://partners-api.airalo.com/v2/orders");
    expect(order.headers.get("Authorization")).toBe("Bearer short-lived-token");
    const form = await order.formData();
    expect(form.get("quantity")).toBe("2");
    expect(form.get("package_id")).toBe("plan-a");
    expect(form.getAll("copy_address[]")).toEqual(["first@example.com", "second@example.com"]);
    expect(usage.url).toBe("https://partners-api.airalo.com/v2/sims/8912345678901234567/usage");
    expect(usage.headers.get("Authorization")).toBe("Bearer short-lived-token");
  }, (request) => request.url.endsWith("/token")
    ? Response.json({ data: { access_token: "short-lived-token", expires_in: 86400 } })
    : Response.json({ data: {} }));
});

test("Telnyx purchases and activates eSIMs while keeping Mobile Voice and SMS on their own routes", async () => {
  await captureRequests(async (requests) => {
    const credentials = { fields: { token: "telnyx-key", connection_id: "existing-call-control" } };
    const order = { amount: 2, product: "whitelabel", whitelabel_name: "Example", status: "standby", tags: ["travel"] };
    await call("telnyx", "purchase_esims", order, credentials);
    await call("telnyx", "get_esim_activation_code", { id: "sim-a" }, credentials);
    await call("telnyx", "enable_sim_voice", { id: "sim-a", mobile_voice_connection_id: "mobile-voice-a" }, credentials);
    await call("telnyx", "send_sms", { from: "+15555550100", to: "+15555550101", text: "Hi" }, credentials);

    const [purchase, activation, voice, sms] = requests;
    expect(purchase.url).toBe("https://api.telnyx.com/v2/actions/purchase/esims");
    expect(purchase.headers.get("Authorization")).toBe("Bearer telnyx-key");
    expect(await purchase.json()).toEqual(order);
    expect(activation.url).toBe("https://api.telnyx.com/v2/sim_cards/sim-a/activation_code");
    expect(voice.url).toBe("https://api.telnyx.com/v2/sim_cards/sim-a/actions/enable_voice");
    expect(await voice.json()).toEqual({ connection_id: "mobile-voice-a" });
    expect(sms.url).toBe("https://api.telnyx.com/v2/messages");
  });
});

import { expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";

test("Facebook login asks for the insights permissions Social reads", () => {
  const scopes = getAppTemplate("facebook-api")?.auth.oauth2?.scopes ?? [];
  // Page Insights (page_media_view, ...) and Instagram account insights
  // fail with (#10) without these.
  expect(scopes).toContain("read_insights");
  expect(scopes).toContain("instagram_manage_insights");
  expect(new Set(scopes).size).toBe(scopes.length);
});

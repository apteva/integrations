import { describe, expect, test } from "bun:test";
import { getAppTemplate } from "../src/apps/index.js";

describe("Notion integration catalog", () => {
  // Notion answers 400 missing_version to any request without this header.
  test("sends the API version Notion requires on every call", () => {
    const app = getAppTemplate("notion");
    if (!app) throw new Error("Missing Notion integration catalog");
    expect(app.auth.headers).toMatchObject({
      Authorization: "Bearer {{token}}",
      "Notion-Version": "2022-06-28",
    });
  });

  test("has the tools an import reads with", () => {
    const names = getAppTemplate("notion")!.tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["search", "list_blocks", "get_database"]));
  });
});

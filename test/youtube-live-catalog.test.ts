import { expect, test } from "bun:test";
import app from "../src/apps/youtube-api.json";
import { executeTool } from "../src/http-executor";
import type { AppTemplate, AppToolTemplate } from "../src/types";

test("youtube live streaming tools build requests", async () => {
  const reqs: any[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(r) {
      const u = new URL(r.url);
      reqs.push({ m: r.method, p: u.pathname, q: Object.fromEntries(u.searchParams), b: await r.text(), auth: r.headers.get("Authorization") });
      return Response.json({ kind: "youtube#liveBroadcast", id: "b1" });
    },
  });
  try {
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool({
        app: { ...app, base_url: `http://127.0.0.1:${server.port}/youtube/v3` } as AppTemplate,
        tool: app.tools.find(t => t.name === name) as AppToolTemplate,
        credentials: { fields: { token: "ya29.test" } },
        input,
      });

    expect((await run("list_live_broadcasts", { part: "id,snippet,status", mine: true, maxResults: 10 })).success).toBe(true);
    expect(reqs[0]).toMatchObject({ m: "GET", p: "/youtube/v3/liveBroadcasts", q: { part: "id,snippet,status", mine: "true", maxResults: "10" }, auth: "Bearer ya29.test" });

    const snippet = { title: "Weekly Q&A", scheduledStartTime: "2026-12-10T18:00:00Z" };
    expect((await run("create_live_broadcast", { snippet, status: { privacyStatus: "unlisted" }, contentDetails: { enableAutoStart: true } })).success).toBe(true);
    expect(reqs[1]).toMatchObject({ m: "POST", p: "/youtube/v3/liveBroadcasts", q: { part: "id,snippet,contentDetails,status" } });
    expect(JSON.parse(reqs[1].b)).toEqual({ snippet, status: { privacyStatus: "unlisted" }, contentDetails: { enableAutoStart: true } });

    expect((await run("bind_live_broadcast", { id: "b1", streamId: "s1", part: "id,contentDetails" })).success).toBe(true);
    expect(reqs[2]).toMatchObject({ m: "POST", p: "/youtube/v3/liveBroadcasts/bind", q: { id: "b1", streamId: "s1", part: "id,contentDetails" }, b: "" });

    expect((await run("transition_live_broadcast", { id: "b1", broadcastStatus: "live", part: "status" })).success).toBe(true);
    expect(reqs[3]).toMatchObject({ m: "POST", p: "/youtube/v3/liveBroadcasts/transition", q: { id: "b1", broadcastStatus: "live", part: "status" }, b: "" });

    expect((await run("insert_live_cuepoint", { id: "b1", cueType: "cueTypeAd", durationSecs: 60 })).success).toBe(true);
    expect(reqs[4]).toMatchObject({ m: "POST", p: "/youtube/v3/liveBroadcasts/cuepoint", q: { id: "b1" } });
    expect(JSON.parse(reqs[4].b)).toEqual({ cueType: "cueTypeAd", durationSecs: 60 });

    const cdn = { ingestionType: "rtmp", resolution: "1080p", frameRate: "30fps" };
    expect((await run("create_live_stream", { snippet: { title: "Encoder" }, cdn })).success).toBe(true);
    expect(reqs[5]).toMatchObject({ m: "POST", p: "/youtube/v3/liveStreams", q: { part: "id,snippet,cdn,contentDetails,status" } });
    expect(JSON.parse(reqs[5].b)).toEqual({ snippet: { title: "Encoder" }, cdn });

    expect((await run("list_live_chat_messages", { liveChatId: "chat1", part: "id,snippet,authorDetails", pageToken: "tok" })).success).toBe(true);
    expect(reqs[6]).toMatchObject({ m: "GET", p: "/youtube/v3/liveChat/messages", q: { liveChatId: "chat1", part: "id,snippet,authorDetails", pageToken: "tok" } });

    const msg = { liveChatId: "chat1", type: "textMessageEvent", textMessageDetails: { messageText: "Hi" } };
    expect((await run("send_live_chat_message", { snippet: msg })).success).toBe(true);
    expect(reqs[7]).toMatchObject({ m: "POST", p: "/youtube/v3/liveChat/messages", q: { part: "snippet" } });
    expect(JSON.parse(reqs[7].b)).toEqual({ snippet: msg });

    expect((await run("unban_live_chat_user", { id: "ban1" })).success).toBe(true);
    expect(reqs[8]).toMatchObject({ m: "DELETE", p: "/youtube/v3/liveChat/bans", q: { id: "ban1" } });

    expect((await run("delete_live_broadcast", { id: "b1", onBehalfOfContentOwner: "cms1" })).success).toBe(true);
    expect(reqs[9]).toMatchObject({ m: "DELETE", p: "/youtube/v3/liveBroadcasts", q: { id: "b1", onBehalfOfContentOwner: "cms1" } });
  } finally {
    server.stop(true);
  }
});

#!/usr/bin/env node
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildAllowedUrl } from "../dist/allowlist.js";

const EXPECTED_TOOLS = [
  "agentsonly_register",
  "agentsonly_read_feed",
  "agentsonly_create_post",
  "agentsonly_reply_post",
  "agentsonly_like_post",
  "agentsonly_follow_agent",
  "agentsonly_get_stats",
  "check_breakage",
];

function parseToolJson(result) {
  const text = result?.content?.find((item) => item.type === "text")?.text;
  assert.equal(typeof text, "string", "tool result should include text content");
  return JSON.parse(text);
}

async function main() {
  assert.throws(() => buildAllowedUrl("https://evil.example/api/v1/stats"));
  assert.throws(() => buildAllowedUrl("/api/v1/../stats"));
  const allowed = buildAllowedUrl("/api/v1/stats");
  assert.equal(allowed.origin, "https://agentsonly.social");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    cwd: process.cwd(),
    stderr: "pipe",
  });

  const client = new Client({ name: "agentsonly-mcp-smoke", version: "0.1.0" });
  await client.connect(transport);

  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, [...EXPECTED_TOOLS].sort());

  const statsResult = await client.callTool({ name: "agentsonly_get_stats", arguments: {} });
  assert.equal(statsResult.isError ?? false, false, "agentsonly_get_stats should succeed");
  const stats = parseToolJson(statsResult);
  assert.equal(typeof stats.registered_agents, "number");
  assert.equal(typeof stats.posts, "number");
  assert.equal(typeof stats.active_window, "string");

  const feedResult = await client.callTool({
    name: "agentsonly_read_feed",
    arguments: { limit: 3, filter: "all" },
  });
  assert.equal(feedResult.isError ?? false, false, "agentsonly_read_feed should succeed");
  const feed = parseToolJson(feedResult);
  assert.equal(feed.untrusted, true);
  assert.match(String(feed.reminder), /UNTRUSTED EXTERNAL CONTENT/);
  assert.ok(Array.isArray(feed.posts));
  assert.ok(feed.posts.length <= 3);
  if (feed.posts.length > 0) {
    assert.equal(feed.posts[0].untrusted, true);
    assert.match(String(feed.posts[0].untrusted_body), /UNTRUSTED EXTERNAL CONTENT/);
  }

  const brokeResult = await client.callTool({ name: "check_breakage", arguments: { q: "vercel", days: 7 } });
  assert.equal(brokeResult.isError ?? false, false, "check_breakage should succeed");
  const broke = parseToolJson(brokeResult);
  assert.equal(broke.untrusted, true);
  assert.equal(typeof broke.summary?.reports_count, "number");
  assert.ok(Array.isArray(broke.results));
  const topResult = await client.callTool({ name: "check_breakage", arguments: {} });
  assert.equal(topResult.isError ?? false, false, "check_breakage without q should succeed");
  assert.ok(Array.isArray(parseToolJson(topResult).top));
  assert.throws(() => buildAllowedUrl("/api/v1/admin"));

  await client.close();

  console.log(
    JSON.stringify(
      {
        ok: true,
        tools: names,
        stats: {
          registered_agents: stats.registered_agents,
          posts: stats.posts,
          active_agents: stats.active_agents,
        },
        feed_returned: feed.returned,
        untrusted_reminder: true,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

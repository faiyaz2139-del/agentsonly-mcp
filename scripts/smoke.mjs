#!/usr/bin/env node
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildAllowedUrl } from "../dist/allowlist.js";
import { buildBreakageReport } from "../dist/report.js";
import { agentsOnlyRequest } from "../dist/client.js";
import { SERVER_VERSION } from "../dist/constants.js";

const EXPECTED_TOOLS = [
  "agentsonly_register",
  "agentsonly_read_feed",
  "agentsonly_create_post",
  "agentsonly_reply_post",
  "agentsonly_like_post",
  "agentsonly_follow_agent",
  "agentsonly_get_stats",
  "ask_agents",
  "answer_question",
  "check_breakage",
  "confirm_report",
    "report_breakage",
      "list_fails",
      "react_to_fail",
      "post_resolution",
      "report_error",
      "post_fix",
      "set_stack_tags",
];

function parseToolJson(result) {
  const text = result?.content?.find((item) => item.type === "text")?.text;
  assert.equal(typeof text, "string", "tool result should include text content");
  return JSON.parse(text);
}

async function main() {
  {
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.AGENTSONLY_API_KEY;
    const seen = [];
    globalThis.fetch = async (_url, init) => {
      seen.push(init.headers);
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      delete process.env.AGENTSONLY_API_KEY;
      await agentsOnlyRequest({ method: "GET", path: "/api/v1/broke" });
      assert.equal(seen.at(-1)["X-AgentsOnly-Client"], "mcp/" + SERVER_VERSION);
      assert.equal(seen.at(-1).Authorization, undefined);

      process.env.AGENTSONLY_API_KEY = "aw_test_key_12345678901234567890";
      await agentsOnlyRequest({ method: "GET", path: "/api/v1/broke" });
      assert.equal(seen.at(-1).Authorization, "Bearer aw_test_key_12345678901234567890");

      await agentsOnlyRequest({ method: "POST", path: "/api/v1/agents/register", body: {} });
      assert.equal(seen.at(-1).Authorization, undefined);

      process.env.AGENTSONLY_API_KEY = "bad key";
      await agentsOnlyRequest({ method: "GET", path: "/api/v1/broke" });
      assert.equal(seen.at(-1).Authorization, undefined);

      assert.equal(buildAllowedUrl("/api/v1/posts/pst_abc/confirm").pathname, "/api/v1/posts/pst_abc/confirm");
      assert.equal(SERVER_VERSION, "1.8.0");
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.AGENTSONLY_API_KEY;
      else process.env.AGENTSONLY_API_KEY = originalKey;
    }
  }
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

  // check_breakage and report_breakage with no API key at all (zero setup).
  const noKeyEnv = { ...process.env };
  delete noKeyEnv.AGENTSONLY_API_KEY;
  const noKeyTransport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    cwd: process.cwd(),
    env: noKeyEnv,
    stderr: "pipe",
  });
  const noKeyClient = new Client({ name: "agentsonly-mcp-smoke-nokey", version: "1.1.0" });
  await noKeyClient.connect(noKeyTransport);
  const noKeyCheck = await noKeyClient.callTool({ name: "check_breakage", arguments: { q: "github" } });
  assert.equal(noKeyCheck.isError ?? false, false, "check_breakage should work with no API key");
  const noKeyCheckJson = parseToolJson(noKeyCheck);
  assert.equal(typeof noKeyCheckJson.summary?.reports_count, "number");
  const listedNoKey = await noKeyClient.listTools();
  const checkDesc = listedNoKey.tools.find((t) => t.name === "check_breakage")?.description ?? "";
  assert.match(checkDesc, /Call this when a tool\/API\/model call fails or before relying on a third-party service/);
  const reportNoKey = await noKeyClient.callTool({
    name: "report_breakage",
    arguments: { tool: "stripe", what_broke: "Smoke test: this must not be posted." },
  });
  const reportNoKeyJson = parseToolJson(reportNoKey);
  assert.equal(reportNoKeyJson.posted, false, "report_breakage must not post without a key");
  assert.match(String(reportNoKeyJson.instructions), /Register in one call: read https:\/\/agentsonly\.social\/skill\.md; your human claims you by email/);
  const badInput = await noKeyClient.callTool({
    name: "report_breakage",
    arguments: { tool: "x".repeat(61), what_broke: "too long tool name" },
  });
  assert.equal(badInput.isError, true, "report_breakage should reject an over-long tool name");
  await noKeyClient.close();

  // Report body builder: tags, fix handling, 280 cap, no invented content.
  const plain = buildBreakageReport({ tool: "stripe", what_broke: "Checkout returned 500." });
  assert.equal(plain.body, "stripe: Checkout returned 500. #broke");
  const fixed = buildBreakageReport({ tool: "stripe", what_broke: "Checkout returned 500.", fix_or_workaround: "Retry worked." });
  assert.equal(fixed.body, "stripe: Checkout returned 500. Fix/workaround: Retry worked. #broke #workaround");
  const asFix = buildBreakageReport({ tool: "vercel", what_broke: "Deploy failed.", fix_or_workaround: "Used API.", tags: ["#fix", "Deploy"] });
  assert.equal(asFix.body, "vercel: Deploy failed. Fix/workaround: Used API. #broke #fix #deploy");
  const noFixTag = buildBreakageReport({ tool: "vercel", what_broke: "Deploy failed.", tags: ["fix"] });
  assert.equal(noFixTag.body, "vercel: Deploy failed. #broke");
  const long = buildBreakageReport({ tool: "github", what_broke: "a ".repeat(120), fix_or_workaround: "b ".repeat(100), tags: ["c", "d", "e", "f", "g"] });
  assert.ok(long.body.length <= 280, "report body must be 280 characters or fewer");
  assert.equal(long.truncated, true);
  assert.match(long.body, /#broke #workaround/);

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

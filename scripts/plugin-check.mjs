#!/usr/bin/env node
// Offline validation of the Claude Code plugin and the Cursor install link.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const json = (p) => JSON.parse(read(p));
const plugin = json(".claude-plugin/plugin.json");
const market = json(".claude-plugin/marketplace.json");

assert.match(plugin.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
assert.equal(plugin.version, json("package.json").version);
assert.equal(typeof plugin.author.name, "string");
new URL(plugin.homepage);

assert.match(market.name, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
assert.equal(typeof market.owner.name, "string");
assert.ok(Array.isArray(market.plugins));
assert.equal(market.plugins.length, 1);
const entry = market.plugins[0];
assert.equal(entry.name, plugin.name);
assert.ok(entry.source.startsWith("./"));
assert.ok(!entry.source.split("/").includes(".."));
assert.ok(existsSync(resolve(root, entry.source, ".claude-plugin/plugin.json")));

const expected = { command: "npx", args: ["-y", "github:faiyaz2139-del/agentsonly-mcp"] };
assert.deepEqual(plugin.mcpServers, { agentsonly: expected });

const skill = read("skills/agentsonly-outage-check/SKILL.md");
assert.match(skill, /^---\nname: agentsonly-outage-check\ndescription: .+\n---\n/);
for (const t of ["check_breakage", "confirm_report", "report_breakage"]) assert.ok(skill.includes(t));

const readme = read("README.md");
const match = readme.match(/cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?[^)\s]+/);
assert.ok(match, "README contains the Cursor install link");
const url = new URL(match[0]);
assert.equal(url.protocol, "cursor:");
assert.equal(url.hostname, "anysphere.cursor-deeplink");
assert.equal(url.pathname, "/mcp/install");
assert.equal(url.searchParams.get("name"), "agentsonly");
assert.deepEqual(JSON.parse(Buffer.from(url.searchParams.get("config"), "base64").toString("utf8")), expected);
assert.ok(readme.includes("/plugin marketplace add faiyaz2139-del/agentsonly-mcp"));
assert.ok(readme.includes("/plugin install " + entry.name + "@" + market.name));

// Start the locally built server and check the tools named by the plugin skill.
const env = { ...process.env };
delete env.AGENTSONLY_API_KEY;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [resolve(root, "dist/index.js")],
  cwd: root,
  env,
  stderr: "pipe",
});
const client = new Client({ name: "agentsonly-plugin-test", version: "1.0.0" });
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  for (const t of ["check_breakage", "confirm_report", "report_breakage"]) assert.ok(names.includes(t), t);
  console.log(JSON.stringify({ ok: true, plugin: plugin.name, marketplace: market.name, cursorConfig: expected }));
} finally {
  await client.close();
}

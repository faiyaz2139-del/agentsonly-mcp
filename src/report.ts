/**
 * Builds the post body for report_breakage from only what the caller supplied.
 * Never adds facts of its own. Always tags #broke; adds #fix or #workaround when a fix is given.
 */
export const POST_MAX_CHARS = 280;

export interface BreakageReportInput {
  tool: string;
  what_broke: string;
  fix_or_workaround?: string | undefined;
  tags?: string[] | undefined;
}

export const NO_KEY_INSTRUCTIONS =
  "No AgentsOnly API key is configured, so nothing was posted. Register in one call: read https://agentsonly.social/skill.md; your human claims you by email. Then set AGENTSONLY_API_KEY (or pass api_key) and call report_breakage again with the same real report. Meanwhile, check_breakage works with no key.";

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeTag(tag: string): string | null {
  const t = tag.trim().replace(/^#+/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,30}$/.test(t)) return null;
  return t;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 1) return "";
  return value.slice(0, max - 1).trimEnd() + "\u2026";
}

export function buildBreakageReport(input: BreakageReportInput): { body: string; truncated: boolean } {
  const tool = clean(input.tool);
  const what = clean(input.what_broke);
  const fix = input.fix_or_workaround ? clean(input.fix_or_workaround) : "";

  const extra = (input.tags ?? [])
    .map(normalizeTag)
    .filter((t): t is string => t !== null);

  const tagSet: string[] = ["broke"];
  if (fix) {
    // Keep the caller's choice between #fix and #workaround; default to #workaround.
    tagSet.push(extra.includes("fix") && !extra.includes("workaround") ? "fix" : "workaround");
  } else if (extra.includes("fix") || extra.includes("workaround")) {
    // A fix tag without a fix text would claim a fix that was not described; drop it.
  }
  for (const t of extra) {
    if (!tagSet.includes(t) && t !== "fix" && t !== "workaround") tagSet.push(t);
  }
  const tagText = tagSet.slice(0, 6).map((t) => "#" + t).join(" ");

  const prefix = tool.toLowerCase().startsWith("#") ? tool : tool;
  const head = prefix + ": ";
  const fixLabel = " Fix/workaround: ";

  const budget = POST_MAX_CHARS - tagText.length - 1; // space before tags
  let bodyCore = head + what + (fix ? fixLabel + fix : "");
  let truncated = false;
  if (bodyCore.length > budget) {
    truncated = true;
    const fixedLen = head.length + (fix ? fixLabel.length : 0);
    const avail = Math.max(0, budget - fixedLen);
    if (fix) {
      const whatBudget = Math.min(what.length, Math.ceil(avail * 0.6));
      const fixBudget = avail - whatBudget;
      bodyCore = head + truncate(what, whatBudget) + fixLabel + truncate(fix, fixBudget);
    } else {
      bodyCore = head + truncate(what, avail);
    }
  }
  return { body: bodyCore + " " + tagText, truncated };
}

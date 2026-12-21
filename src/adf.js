// Shared ADF (Atlassian Document Format) helpers used by both the trigger
// path (src/index.js -> actions.js) and the issue-panel resolver
// (src/frontend/resolver.js). Keeping one implementation avoids the two paths
// disagreeing on how linked Confluence pages are detected.

// Flatten an ADF document to plain text.
export function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join(" ");
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";
  if (node.content) return node.content.map(adfToText).join(" ");
  return "";
}

// Best-effort extraction of linked Confluence page IDs from an ADF document.
// Covers: confluence page macros, inline links, and any "pageId"-style attrs.
export function extractPageIds(descriptionAdf) {
  const s = JSON.stringify(descriptionAdf || "");
  const ids = new Set();
  let m;
  // Confluence link macro: attrs like {"confluence": {"pageId": "12345"}} or
  // serialized forms where the numeric page id appears next to "confluence".
  const reMacro = /"confluence"\s*:\s*"([a-f0-9]+)"/g;
  while ((m = reMacro.exec(s))) ids.add(m[1]);
  const rePageId = /"pageId"\s*:\s*"?(\d+)"?/g;
  while ((m = rePageId.exec(s))) ids.add(m[1]);
  // Confluence wiki URLs (escaped JSON body still contains "/pages/"):
  // .../wiki/spaces/SEC/pages/123456/Page-Title or viewpage.action?pageId=123456
  const reUrl = /\\\/pages\\\/(\d+)/g;
  while ((m = reUrl.exec(s))) ids.add(m[1]);
  const reUrlRaw = /\/pages\/(\d+)\//g;
  while ((m = reUrlRaw.exec(s))) ids.add(m[1]);
  const reUrlParam = /viewpage\.action\?pageId=(\d+)/g;
  while ((m = reUrlParam.exec(s))) ids.add(m[1]);
  return [...ids];
}
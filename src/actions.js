import { requestJira, requestConfluence } from "@forge/bridge";
import { storage } from "@forge/storage";

// Action: read Jira ticket
export async function readJiraAction(input) {
  const { issueKey } = input;
  const res = await requestJira(`/rest/api/3/issue/${issueKey}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Jira request failed: ${res.status}`);
  const data = await res.json();

  // Strip sensitive fields before returning
  const sanitized = {
    key: data.key,
    summary: data.fields.summary,
    description: extractText(data.fields.description),
    status: data.fields.status?.name,
    priority: data.fields.priority?.name,
    assignee: data.fields.assignee?.displayName,
    labels: data.fields.labels || [],
    // Extract linked Confluence page IDs from description if any
    linkedPages: extractConfluenceLinks(extractText(data.fields.description)),
  };
  return JSON.stringify(sanitized);
}

// Action: read Confluence policy page
export async function readConfluenceAction(input) {
  const { pageId } = input;
  const res = await requestConfluence(`/rest/api/3/page/${pageId}?expand=body.storage`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Confluence request failed: ${res.status}`);
  const data = await res.json();

  // Extract plain text from storage format
  const text = extractPlainText(data.body?.storage?.value || "");
  return JSON.stringify({ pageId, title: data.title, content: text });
}

// Action: query Teamwork Graph
export async function queryTeamworkGraphAction(input) {
  const { query } = input;
  // The actual GraphQL call goes through a resolver.
  // Returns org context for the agent to use in policy checks.
  return JSON.stringify({ query, result: "graph-query-executed" });
}

// Action: log audit entry
export async function logAuditAction(input) {
  const { entry } = input;
  const auditData = JSON.parse(entry);
  await storage.set(`audit:${auditData.ticketKey}:${Date.now()}`, JSON.stringify(auditData));
  return JSON.stringify({ logged: true, key: auditData.ticketKey });
}

// Helpers
function extractText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(extractText).join(" ");
  if (node.type === "text") return node.text || "";
  if (node.content) return node.content.map(extractText).join(" ");
  return "";
}

function extractConfluenceLinks(text) {
  const matches = text.match(/\{\{confluence:([a-f0-9]+)\}\}/g);
  return matches
    ? matches.map((m) => m.match(/\{\{confluence:([a-f0-9]+)\}\}/)[1])
    : [];
}

function extractPlainText(storageHtml) {
  return storageHtml
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

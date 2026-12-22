// Backend action handlers for the rovo:agent modules and the trigger.
// NOTE: backend functions must use @forge/api (@forge/bridge's requestJira /
// requestConfluence only work inside the UI bundle).
import { asApp, asUser, route } from "@forge/api";
import { adfToText, extractPageIds } from "./adf.js";
import { verdictFingerprint } from "./compliance.js";
import { saveAuditEntry, getLastVerdictFingerprint, saveVerdictFingerprint } from "./storage.js";

// Action: read Jira ticket.
// NOTE: @forge/api v8 requires Route objects (the `route` tag) for
// requestJira/requestConfluence — plain strings throw a 500 ("You must
// create your route using the route export from @forge/api").
export async function readJiraAction(input) {
  const { issueKey } = input;
  const res = await asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,assignee,labels`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) throw new Error(`Jira request failed: ${res.status}`);
  const data = await res.json();

  // Sanitize: only the fields the agent needs; no raw PII beyond display name.
  const sanitized = {
    key: data.key,
    summary: data.fields.summary,
    description: adfToText(data.fields.description),
    descriptionAdf: data.fields.description || null,
    status: data.fields.status?.name,
    priority: data.fields.priority?.name,
    assignee: data.fields.assignee?.displayName,
    labels: data.fields.labels || [],
    // Linked Confluence page IDs detected from the ADF description.
    linkedPages: extractPageIds(data.fields.description),
  };
  return JSON.stringify(sanitized);
}

// Action: read Confluence policy page
export async function readConfluenceAction(input) {
  const { pageId } = input;
  const res = await asApp().requestConfluence(
    route`/rest/api/3/page/${pageId}?expand=body.storage`,
    { headers: { Accept: "application/json" } }
  );
  if (!res.ok) throw new Error(`Confluence request failed: ${res.status}`);
  const data = await res.json();

  // Strip storage-format HTML down to plain text for the agent.
  const text = extractPlainText(data.body?.storage?.value || "");
  return JSON.stringify({ pageId, title: data.title, content: text });
}

// Action: query Teamwork Graph (real call — Teamwork Graph bonus evidence).
// Uses the curated `confluencePageOwners` query (no Cypher registration step)
// to find the policy page's owner; falls back gracefully on rate limits /
// missing scopes (TWG returns HTTP 200 with empty rows instead of an error).
export async function queryTeamworkGraphAction(input) {
  const { pageId } = input || {};
  const orgContext = {
    query: pageId ? `page owners for ${pageId}` : null,
    policyOwner: null,
    owners: [],
  };
  // Defensive: the manifest declares `pageId` as the action input; if an
  // agent invocation arrives without it, fail closed with an empty context
  // instead of building a bogus ARI (.../page/undefined).
  if (!pageId) {
    console.log("[RovoGuard] TWG query invoked without pageId; returning empty org context");
    return JSON.stringify(orgContext);
  }
  try {
    const graphql = `
      query RovoGuard_pageOwners($id: ID!) {
        confluencePageOwners(id: $id, first: 5) {
          edges {
            node {
              ... on AtlassianUser {
                id
                displayName
              }
            }
          }
        }
      }`;
    const res = await asUser()
      .requestTeamworkGraph(graphql, { id: `ari:cloud:confluence::page/${pageId}` });
    if (!res.ok) {
      console.log(`[RovoGuard] TWG request failed: ${res.status}`);
      return JSON.stringify(orgContext);
    }
    const json = await res.json();
    if (json?.errors?.length) {
      console.log(`[RovoGuard] TWG errors: ${JSON.stringify(json.errors)}`);
      return JSON.stringify(orgContext);
    }
    const edges = json?.data?.confluencePageOwners?.edges || [];
    const owners = edges
      .map((e) => e?.node)
      .filter((n) => n && n.displayName);
    if (owners.length) {
      orgContext.owners = owners;
      orgContext.policyOwner = owners[0].displayName;
    }
  } catch (err) {
    console.log(`[RovoGuard] TWG query failed (handled): ${err.message}`);
  }
  return JSON.stringify(orgContext);
}

// Action: log audit entry.
// Persists to Forge Hosted Storage (durable, queryable via the storage API)
// and mirrors to the function log (`forge logs`) as a fallback trail.
export async function logAuditAction(input) {
  const { entry } = input;
  const auditData = JSON.parse(entry);
  if (!auditData.timestamp) auditData.timestamp = new Date().toISOString();
  const persisted = await saveAuditEntry(auditData);
  const auditLog = { ...auditData, persisted };
  console.log(`[RovoGuard] Audit: ${JSON.stringify(auditLog)}`);
  return JSON.stringify({
    logged: true,
    persisted,
    key: auditData.ticketKey,
    timestamp: auditData.timestamp,
  });
}

// Post a verdict comment on the issue only if the verdict changed since the
// last posted comment (dedup via a storage-backed fingerprint). Returns
// { posted, skipped } so the caller can log why a comment was skipped.
export async function postVerdictCommentIfChanged(issueKey, verdict) {
  const fingerprint = verdictFingerprint(verdict);
  const last = await getLastVerdictFingerprint(issueKey);
  if (last === fingerprint) {
    return { posted: false, skipped: true };
  }
  const posted = await postVerdictComment(issueKey, verdict);
  if (posted) await saveVerdictFingerprint(issueKey, fingerprint);
  return { posted, skipped: false };
}

// Post a verdict comment on the issue (ADF body as required by REST v3).
export async function postVerdictComment(issueKey, verdict) {
  const lines = [
    `RovoGuard verdict: ${verdict.verdict} (risk: ${verdict.riskLevel})`,
    "",
    ...verdict.findings.map((f) => `• ${f}`),
    "",
    `Recommended action: ${verdict.recommendedAction}`,
  ];
  const body = {
    body: {
      type: "doc",
      version: 1,
      content: lines.map((l) => ({
        type: "paragraph",
        content: [{ type: "text", text: l }],
      })),
    },
  };
  const res = await asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/comment`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  );
  if (!res.ok) console.log(`[RovoGuard] Comment post failed: ${res.status}`);
  return res.ok;
}

// Helpers
function extractPlainText(storageHtml) {
  return (storageHtml || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

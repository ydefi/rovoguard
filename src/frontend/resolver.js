import { api } from "@forge/api";
import { runComplianceCheck } from "../compliance.js";

// Flatten Atlassian Document Format (ADF) to plain text.
function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join(" ");
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";
  return (node.content || []).map(adfToText).join(" ");
}

// Best-effort extraction of linked Confluence page IDs from an ADF description.
function extractPageIds(descriptionAdf) {
  const s = JSON.stringify(descriptionAdf || "");
  const ids = new Set();
  let m;
  const reMacro = /"confluence"\s*:\s*"([a-f0-9]+)"/g;
  while ((m = reMacro.exec(s))) ids.add(m[1]);
  const rePageId = /"pageId"\s*:\s*"(\d+)"/g;
  while ((m = rePageId.exec(s))) ids.add(m[1]);
  return [...ids];
}

// Resolver for the Jira issue panel: runs the compliance check and returns
// the verdict/render payload for the UI.
export async function resolver(req, context) {
  try {
    const issueId = context?.extension?.issue?.id;
    if (!issueId) return { error: "No issue context available." };

    const issueRes = await api.asApp().requestJira(
      `/rest/api/3/issue/${issueId}?fields=summary,description,status,priority,labels`
    );
    if (!issueRes.ok) throw new Error(`Jira request failed: ${issueRes.status}`);
    const issueData = await issueRes.json();

    const issue = {
      key: issueData.key,
      summary: issueData.fields.summary,
      description: adfToText(issueData.fields.description),
      status: issueData.fields.status?.name,
      priority: issueData.fields.priority?.name,
      labels: issueData.fields.labels || [],
    };

    const pageIds = extractPageIds(issueData.fields.description);
    if (pageIds.length === 0) {
      return {
        verdict: "NO_POLICY",
        findings: [
          "No Confluence page linked to this ticket. Link a policy page for compliance checking.",
        ],
        riskLevel: "LOW",
        recommendedAction: "none",
      };
    }

    const policies = [];
    for (const pageId of pageIds) {
      const pageRes = await api.asApp().requestConfluence(
        `/rest/api/3/page/${pageId}?expand=body.storage`
      );
      if (!pageRes.ok) continue;
      const pageData = await pageRes.json();
      const content = (pageData.body?.storage?.value || "").replace(/<[^>]+>/g, " ");
      policies.push({ pageId, title: pageData.title, content });
    }

    const verdict = runComplianceCheck(issue, policies, {});
    return verdict;
  } catch (err) {
    return { error: err.message };
  }
}

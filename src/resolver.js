import { asApp, route } from "@forge/api";
import { runComplianceCheck } from "./compliance.js";
import { adfToText, extractPageIds } from "./adf.js";

// Resolver for the Jira issue panel: runs the compliance check and returns
// the verdict/render payload for the UI.
export async function resolver(req, context) {
  try {
    const issueId = context?.extension?.issue?.id;
    if (!issueId) return { error: "No issue context available." };

    // `route` tag required by @forge/api v8 for product requests (plain
    // strings throw "You must create your route using the 'route' export").
    const issueRes = await asApp().requestJira(
      route`/rest/api/3/issue/${issueId}?fields=summary,description,status,priority,labels`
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
      const pageRes = await asApp().requestConfluence(
        route`/rest/api/3/page/${pageId}?expand=body.storage`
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

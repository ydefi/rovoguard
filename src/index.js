import {
  readJiraAction,
  readConfluenceAction,
  queryTeamworkGraphAction,
  logAuditAction,
  postVerdictCommentIfChanged,
} from "./actions.js";
import { runComplianceCheck } from "./compliance.js";

// Trigger handler — auto-checks on issue create/update.
export async function policyCheckFn(event, context) {
  // Jira trigger payloads nest the issue differently per event shape;
  // accept both { issue: { key } } and a flat { key } payload.
  const issueKey = event?.issue?.key || event?.key;
  if (!issueKey) {
    console.log("[RovoGuard] No issue key in event; skipping");
    return { ok: false, reason: "no-issue-key" };
  }

  console.log(`[RovoGuard] Policy check triggered for ${issueKey}`);

  // 1. Read the issue
  const issue = JSON.parse(await readJiraAction({ issueKey }));

  // 2. Find linked Confluence policy pages
  const pageIds = issue.linkedPages || [];
  if (pageIds.length === 0) {
    const noPolicy = {
      verdict: "NO_POLICY",
      findings: [
        "No Confluence page linked to this ticket. Link a policy page for compliance checking.",
      ],
      riskLevel: "LOW",
      recommendedAction: "none",
      timestamp: new Date().toISOString(),
    };
    await logAuditAction({
      entry: JSON.stringify({ ticketKey: issueKey, ...noPolicy }),
    });
    return { ok: true, verdict: "NO_POLICY" };
  }

  // 3. Read each policy page and collect org context (read-only).
  //    queryTeamworkGraphAction takes the first policy page's ID.
  const policies = [];
  for (const pageId of pageIds) {
    policies.push(JSON.parse(await readConfluenceAction({ pageId })));
  }
  const orgContext = JSON.parse(
    await queryTeamworkGraphAction({ pageId: pageIds[0] })
  );

  // 4. Compare ticket vs policy (deterministic baseline; swap for the
  //    rovo:agent runtime using src/agent-prompt.txt for the AI version)
  const verdict = runComplianceCheck(issue, policies, orgContext);

  // 5. Log audit entry + post verdict as a comment on the issue.
  //    Comments are deduped by verdict fingerprint (storage-backed), so
  //    repeated updates that yield the identical verdict don't spam the ticket.
  await logAuditAction({
    entry: JSON.stringify({ ticketKey: issueKey, ...verdict }),
  });
  const commentResult = await postVerdictCommentIfChanged(issueKey, verdict);
  if (commentResult.skipped) {
    console.log(`[RovoGuard] Verdict unchanged for ${issueKey}; comment skipped`);
  }

  return { ok: true, verdict: verdict.verdict, comment: commentResult };
}

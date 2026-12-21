// Core compliance logic shared by the trigger (src/index.js) and the
// issue-panel resolver (src/frontend/resolver.js).
//
// This is a deterministic baseline. In the full build, swap the comparison
// for the `rovo:agent` runtime using src/agent-prompt.txt as the prompt.
// The agent prompt defines the same output contract used here.

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "your", "are", "was",
  "were", "will", "shall", "must", "should", "require", "requires",
  "requirement", "requirements", "policy", "page", "ticket", "issue", "using",
  "into", "onto", "when", "then", "than", "they", "them", "their", "its", "be",
  "been", "being", "has", "have", "had", "do", "does", "did", "not", "no",
  "all", "any", "can", "could", "would", "about", "as", "at", "by", "in", "of",
  "on", "or", "to", "up", "via", "per", "each", "other", "such", "which",
  "who", "whom", "whose", "what", "where", "why", "how", "if", "then", "else",
]);

function tokens(text) {
  return (text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) || []).filter(
    (t) => !STOPWORDS.has(t)
  );
}

function coverage(requirement, ticketText) {
  const reqTokens = new Set(tokens(requirement));
  if (reqTokens.size === 0) return 1;
  const ticketTokens = new Set(tokens(ticketText));
  let hit = 0;
  for (const t of reqTokens) if (ticketTokens.has(t)) hit++;
  return hit / reqTokens.size;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

/**
 * Stable fingerprint of a verdict (verdict + risk + recommended action +
 * sorted findings). Used to dedup repeated comments: an issue *update* that
 * produces the identical verdict should not post a duplicate comment.
 * Pure/deterministic so it is unit-testable without the Forge runtime.
 */
export function verdictFingerprint(verdict) {
  const findings = [...(verdict?.findings || [])].sort();
  return [
    verdict?.verdict || "",
    verdict?.riskLevel || "",
    verdict?.recommendedAction || "",
    findings.join("|"),
  ].join("::");
}

// Extract enforceable requirements (lines with MUST/SHOULD/REQUIRED/SHALL).
function extractRequirements(policyContent) {
  if (!policyContent) return [];
  return policyContent
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => /must|shall|required|should|have to/i.test(l))
    .map((l) => l.replace(/^[-*\d.\s]+/, "").trim())
    .filter(Boolean);
}

/**
 * Compare ticket content against policy pages and return a structured verdict.
 * @param {object} issue - sanitized Jira issue { summary, description, labels, ... }
 * @param {Array<object>} policies - [{ pageId, title, content }]
 * @param {object} [orgContext] - optional org context { policyOwner, ... }
 */
export function runComplianceCheck(issue, policies, orgContext = {}) {
  const ticketText = [
    issue.summary || "",
    issue.description || "",
    (issue.labels || []).join(" "),
  ].join(" ");

  const findings = [];
  let unmet = 0;
  let total = 0;

  for (const policy of policies) {
    const requirements = extractRequirements(policy.content || "");
    for (const req of requirements) {
      total++;
      const cov = coverage(req, ticketText);
      if (cov < 0.34) {
        unmet++;
        findings.push(
          `Policy ${policy.pageId}: "${truncate(req, 120)}" — likely missing in ticket (${(
            cov * 100
          ).toFixed(0)}% keyword coverage)`
        );
      }
    }
  }

  let verdict;
  if (!policies || policies.length === 0) verdict = "NO_POLICY";
  else if (unmet === 0) verdict = "COMPLIANT";
  else if (unmet < total) verdict = "PARTIAL";
  else verdict = "NON_COMPLIANT";

  const riskLevel =
    verdict === "NON_COMPLIANT" ? "HIGH" : verdict === "PARTIAL" ? "MEDIUM" : "LOW";
  const recommendedAction =
    verdict === "NON_COMPLIANT"
      ? "blocks creation"
      : verdict === "PARTIAL"
      ? "review required"
      : "none";

  return {
    verdict,
    findings: findings.length ? findings : ["No violations detected"],
    riskLevel,
    recommendedAction,
    policyOwner: orgContext.policyOwner || null,
    timestamp: new Date().toISOString(),
  };
}

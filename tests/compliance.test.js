// Local unit tests for the deterministic compliance engine (no Forge runtime
// needed). Run with: npm run test:compliance
import { test } from "node:test";
import assert from "node:assert/strict";
import { runComplianceCheck } from "../src/compliance.js";
import { adfToText, extractPageIds } from "../src/adf.js";

const policy = {
  pageId: "123",
  title: "SEC-001",
  content:
    "Ticket MUST include a data classification.\nTicket SHALL define acceptance criteria.\nPolicy should be referenced by label.",
};

test("no policy -> NO_POLICY", () => {
  const r = runComplianceCheck({ summary: "x", description: "y", labels: [] }, []);
  assert.equal(r.verdict, "NO_POLICY");
});

test("partial coverage -> PARTIAL + findings", () => {
  const issue = { summary: "Implement SSO", description: "Add Okta SSO with data classification", labels: [] };
  const r = runComplianceCheck(issue, [policy], {});
  assert.equal(r.verdict, "PARTIAL");
  assert.equal(r.riskLevel, "MEDIUM");
  assert.equal(r.recommendedAction, "review required");
  assert.ok(r.findings.length >= 1);
});

test("all requirements covered -> COMPLIANT", () => {
  const issue = {
    summary: "Implement SSO",
    description:
      "Add Okta SSO with data classification. Acceptance criteria defined. Referenced policy label attached.",
    labels: ["policy-sec-001"],
  };
  const r = runComplianceCheck(issue, [policy], {});
  assert.equal(r.verdict, "COMPLIANT");
  assert.equal(r.riskLevel, "LOW");
});

test("nothing covered -> NON_COMPLIANT", () => {
  const r = runComplianceCheck({ summary: "Random unrelated chore", description: "Water the plants", labels: [] }, [policy], {});
  assert.equal(r.verdict, "NON_COMPLIANT");
  assert.equal(r.riskLevel, "HIGH");
  assert.equal(r.recommendedAction, "blocks creation");
});

test("orgContext policyOwner is surfaced", () => {
  const r = runComplianceCheck({ summary: "s", description: "", labels: [] }, [], { policyOwner: "Alice" });
  assert.equal(r.policyOwner, "Alice");
});

test("adfToText flattens ADF", () => {
  const adf = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Hello " }, { type: "text", text: "world" }] },
      { type: "paragraph", content: [{ type: "hardBreak" }, { type: "text", text: "Second line" }] },
    ],
  };
  assert.equal(adfToText(adf), "Hello  world \n Second line");
});

test("extractPageIds finds pageId in ADF", () => {
  const adf = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "See https://example.atlassian.net/wiki/spaces/SEC/pages/123456/Policy for details" },
        ],
      },
    ],
  };
  assert.deepEqual(extractPageIds(adf), ["123456"]);
});
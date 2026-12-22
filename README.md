# RovoGuard

A Forge app with a Rovo agent that checks Jira tickets against linked Confluence policy pages and returns a compliance verdict (COMPLIANT / PARTIAL / NON_COMPLIANT), with an audit trail.

Built for Atlassian Codegeist 2026.

## Concept
When a Jira issue is created/updated with a linked Confluence policy page, RovoGuard:
1. Reads the ticket (Jira REST)
2. Reads the linked Confluence policy page (Confluence REST)
3. Queries Teamwork Graph for owner/org context (read-only)
4. The Rovo agent compares ticket vs policy and returns a verdict + findings
5. Persists a structured audit entry to Forge Hosted Storage (mirrored to function logs, viewable with `forge logs`) and posts the verdict as a comment / issue panel (comments are deduped by verdict fingerprint)

## Target bonuses
- **Best Agents (Rovo/Assignable agents)** — `rovo:agent` / `rovo:skill` / `rovo:action` modules.
- **Best Teamwork Graph integration** — consumes Teamwork Graph API.
- One submission can win one Grand Prize + one Bonus Prize.

## Tech
- Forge (Atlassian serverless platform)
- `rovo:agent` module with 4 actions: read Jira ticket, read Confluence policy, query Teamwork Graph, log audit
- Native UI Kit Jira issue panel (verdict, risk, findings, policy owner, re-run)
- Durable audit trail in Forge Hosted Storage (`@forge/storage` v2 `GlobalStorage`), mirrored to function logs (`forge logs`)
- Verdict-fingerprint comment dedup (storage-backed): identical re-checks don't spam the ticket

## Prerequisites
- Node.js 20+ (Forge CLI 16 requires Node 22.23+/24.22+/26.12+)
- Atlassian Cloud Developer license (free) + a Rovo-enabled site
- For testing: `forge site provision` creates a free dev site with Rovo Enterprise (90 days)

## Setup
```bash
export PATH="$HOME/.nvm/versions/node/v26.15.1/bin:$PATH"
forge login                # opens browser OAuth, or use --read-token --non-interactive
npm install
forge deploy               # deploy functions/UI to Forge (development)
forge install --upgrade --site one-atlas-x5z8w.atlassian.net --product Jira --environment development
forge install --upgrade --site one-atlas-x5z8w.atlassian.net --product Confluence --environment development
```

Production (the version judges install from the sharing link):
```bash
forge deploy --environment production
forge install --upgrade --site <your-site>.atlassian.net --product Jira --environment production
forge install --upgrade --site <your-site>.atlassian.net --product Confluence --environment production
```
Note: outside a TTY (CI/scripts), add `--non-interactive` to `forge install`,
otherwise the confirmation prompt fails with "Prompts can not be meaningfully
rendered in non-TTY environments". If `forge deploy` packaging times out
(intermittent), use the reliable path: `forge build` → copy the build tag →
`forge deploy --tag <tag> --environment <env> --non-interactive`.

Deployed site: `one-atlas-x5z8w.atlassian.net` (active, expires 2027-03-21).
The `--site` value is your Atlassian Cloud site URL. Get it from `forge site provision`, the Atlassian Admin panel, or your browser's Jira/Confluence URL.
IPV4: the site resolves to an IP address, but Forge CLI and browsers require the `.atlassian.net` domain — use the domain, not the raw IP.

## Local tests
```bash
npm run test           # deterministic compliance engine + ADF helpers
```

## Project structure
```
manifest.yml             # manifest (single source of truth)
package.json
forge.config.yaml
src/
  index.js               # trigger handler (policyCheckFn)
  actions.js             # 4 action handlers + comment poster (dedup)
  adf.js                 # shared ADF text/pageId helpers
  compliance.js          # deterministic compliance engine + verdict fingerprint
  storage.js             # Forge Hosted Storage (audit entries, dedup fingerprints)
  resolver.js            # issue-panel resolver (runs the real check)
  agent-prompt.txt       # agent prompt (mirrored inline in manifest.yml)
  frontend/
    index.jsx            # Jira issue panel UI
tests/
  compliance.test.js     # local unit tests (node --test)
static/
  icon.svg
  logo.svg
README.md
```

## Known limitations
- `runComplianceCheck` is a deterministic baseline (keyword-coverage against
  MUST/SHOULD/REQUIRED lines); the `rovo:agent` uses the same contract via
  `src/agent-prompt.txt`. Swap the engine for the agent runtime for AI verdicts.
- Teamwork Graph uses the curated `confluencePageOwners` query. Missing or
  ungranted scopes return HTTP 200 with empty rows (API fails closed), so
  `orgContext.policyOwner` may be null — handled gracefully.
- Confluence storage-format parsing strips HTML tags; complex macros degrade to plain text.
- Audit entries are persisted to Forge Hosted Storage (keys `audit:<ticket>:<timestamp>`)
  and mirrored as structured JSON in the Forge function logs (`forge logs`).
  Storage failures fail open: the trigger still completes and the log mirror
  remains. A query UI for the audit history is a post-submission idea.
- The `updated:issue` trigger re-checks on every issue edit; comments are
  deduped by verdict fingerprint (verdict + risk + recommended action + sorted
  findings), so an unchanged verdict does not post a duplicate comment. Audit
  entries are still recorded on every check.
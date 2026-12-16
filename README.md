# LotTrace

Read-only manufacturing lot traceability and downstream recall impact analysis for Jira Cloud and Atlassian Rovo MCP, built on Atlassian Forge for Codegeist 2026 (Apps for Specialized Industries and Best app with Atlassian MCP).

LotTrace works both inside individual Jira issues (`jira:issuePanel`) and as a **full-screen Quality & Recall Board** (`jira:projectPage`) in any Jira Cloud project, plus two Atlassian Rovo MCP tools (`trace-lot` and `trace-impact`). It reports quality holds, shortest paths to held inputs, downstream recall impact across a project, cycles, concurrent edits, and missing records. When evidence is incomplete, it reports partial coverage instead of telling you a batch is clear.

## Demo video & Jira Cloud installation

- **Demo video (1080p 60 fps, English captions):** [Watch LotTrace on YouTube](https://youtu.be/lizX4eRRmpM)
- **Install in Jira Cloud:** [Install LotTrace in Jira Cloud (Forge production)](https://developer.atlassian.com/console/install/50d007ce-b3d5-4cf9-858a-cb25e3f6272b?signature=AYABeB%2BTYEn%2F9v9RgCfYrTo40XoAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBAsh6nmMK6zF4jhPtueAvOgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMTPGyhsJb18wnvFDQIBEIA7U%2Fd%2B2Oq1mW5StVkfVHXzz22grni%2B6ACa8k71HeqqHUZ9Mw8CfgePmbUHbOgnV06QqqOK06%2B5nUfvOekAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG9n7rBhRv23LTqUE5F3gmlAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh5JDVDI3N5XmIdP%2FAgEQgDuTqiOv8YudOSTmZoAGfLrP2HXC5gzMPP1wtIF6r2v77rtz1o68tDMGIlfwJEDjiFtAmtR9vgyA0bTbsgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEART3VkKtLtMiF8ipJpApvtcAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw7GtMHpHQpx%2By76z4CARCAO%2BAkKZ6hWUJ6Ojf30PXOare80l%2Bs0JPMe7aVl4psnKgiRYlGMQf9%2BnlPEmsbvk9ZfDdsA4bVP7GV4zizAgAAAAAMAAAQAAAAAAAAAAAAAAAAAPFRlkh7jG%2FCy9FS%2FRBnEuj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIlrgEVfk8xrKmEa8X0QcGKQa9V2L1XwXJFjkLQtJCHwlooNbgNFRMI5MaouFKiCBBBGbc0117tFZcZQeQDIY0w32I%3D&product=jira)

The production deployment (`v2.2.0`) is **eligible for Runs on Atlassian** (`nodejs24.x`), requests only `read:jira-work`, stores zero data, and makes zero external network requests. Verified on two independent Jira Cloud sites (`one-atlas-cdqh.atlassian.net` and `lottrace-qa-3110.atlassian.net`).

## Problem

In regulated manufacturing, finished batches combine multi-tier sub-batches and shared raw inputs. Quality teams face two urgent questions:

1. **Before shipping a batch (upstream trace):** Is any upstream supplier lot on hold, and was every declared input actually readable?
2. **When a supplier lot fails (downstream recall):** Which sub-batches and finished batches across the entire project depend on that suspect lot?

LotTrace answers both inside Jira Cloud and Rovo MCP while strictly separating the **finding** (`status`) from **coverage** (`COMPLETE` vs `PARTIAL`) so missing or restricted data never looks like a clean result.

- **Full-screen Quality & Recall Board (`jira:projectPage`).** Scans all LotTrace issues in any Jira project, displays live KPIs (lots scanned, held sources, impacted batches, incomplete/flagged lots), runs downstream recall impact analysis (`Recall & Impact`), provides a full-project `Project Batch Ledger` with inline upstream trace, and includes a read-only **Zero-Error Label Builder**.
- **Jira issue panel (`jira:issuePanel`).** Instant upstream inspection right inside any Jira issue with shortest paths to held lots and inline label fix guidance.
- **Two Rovo MCP tools (`rovo:mcp`).** Exposes `trace-lot` (upstream trace) and `trace-impact` (downstream recall scope) through `api.asUser().requestJira(...)`.
- **Two-pass verification & fail-closed revocation.** Both upstream traces and project/recall scans re-read every visited lot within budget and compare `updated` timestamps and sorted labels. Concurrent edits add `UNSTABLE` and keep findings provisional; mid-check permission revocation (`401`, `403`, `404`, moved or disappeared key) erases all accumulated evidence and returns `UNKNOWN` with zero counts.
- **Read-only by construction.** LotTrace never modifies Jira issues and never authorizes shipment or recall closure.

## Architecture

```mermaid
flowchart TD
    PANEL[Jira issue panel · UI Kit] -->|traceCurrentLot| IDX[src/index.ts]
    BOARD[Full-screen Project Board · UI Kit] -->|getProjectBoard / traceImpactByKey| IDX
    MCP[Rovo agent or MCP client] -->|trace-lot / trace-impact| IDX
    IDX -->|api.asUser read:jira-work| ENG[src/engine.ts]
    ENG -->|Pass 1: bounded BFS or JQL project scan| JIRA[Jira Cloud REST API v3]
    ENG -->|Pass 2: timestamp, label, and access re-check| JIRA
    ENG --> OUT[Status, recall impact, and coverage summary]
```

The app uses `nodejs24.x` on Atlassian Forge with `read:jira-work` as its only scope. `manifest.yml` declares three entry modules: `lottrace-panel` (`jira:issuePanel`), `lottrace-board` (`jira:projectPage`), and `lottrace-mcp` (`rovo:mcp`) exposing `trace-lot` and `trace-impact`. Agent instructions live in [`SKILL.md`](./SKILL.md).

## Label contract

LotTrace uses native Jira issue labels, so teams do not need custom fields or schema changes. Operators can also generate validated label sets without syntax mistakes using the built-in **Label Builder** tab on the full-screen project board.

| Role | Required labels | Example |
|---|---|---|
| Raw input | `lt-root` and one status (`lt-ok` or `lt-hold`) | `lt-root`, `lt-hold` |
| Derived lot | `lt-n-<1..4>`, matching `lt-from-<KEY>` labels in the same project, and one status (`lt-ok` or `lt-hold`) | `lt-n-2`, `lt-from-LOT-2`, `lt-from-LOT-3`, `lt-ok` |

If an issue omits its status, disagrees between `lt-n-<k>` and `lt-from-*`, references another project, or contains an unrecognized `lt-` label, LotTrace flags `INVALID_RECORD` and displays setup guidance.

## Production verification on Jira Cloud and Rovo MCP

Verified against deployed `production` (`v2.2.0`) on `one-atlas-cdqh.atlassian.net` (`LOT`) and independently on `lottrace-qa-3110.atlassian.net` (`LQA`).

| Surface | Scenario | Verified live result |
|---|---|---|
| Jira Issue Panel | `LOT-4` (diamond graph with held `LOT-1`) | `Quality hold found`, path `LOT-4 -> LOT-2 -> LOT-1` |
| Jira Issue Panel | `LOT-7` (held `LOT-1` + missing `LOT-999`) | `Provisional hold evidence`, `Partial coverage`, `LOT-999` omitted |
| Jira Project Page (full screen) | `Project LOT · Recall & Impact` on `LOT-1` | `4 downstream lots affected` (`LOT-2`, `LOT-3`, `LOT-4`, `LOT-7`), `Complete project scan` |
| Jira Project Page (full screen) | `Project LOT · Batch Ledger` + `Label Builder` | 10 lots scanned (`1 Hold`, `4 Impacted`, `4 Partial`) + live validated label generator |
| Independent 2nd Jira site | `lottrace-qa-3110.atlassian.net` (`LQA`) | 5 lots scanned, `4 downstream lots affected by LQA-1`, zero code changes |
| Rovo MCP (`trace-lot`) | `LOT-7` upstream check | `HOLD`, `PARTIAL`, `readCount: 3`, `reasons: ["UNAVAILABLE"]` |
| Rovo MCP (`trace-impact`) | `LOT-1` downstream recall impact | `sourceStatus: "HOLD"`, `coverage: "COMPLETE"`, `scannedCount: 10`, `affectedCount: 4` |

### Full-screen Quality & Recall Board (production)
![LotTrace full-screen Recall & Impact board](docs/images/01-project-board-recall.png)

### Project Batch Ledger (production)
![LotTrace full-screen Project Batch Ledger](docs/images/02-project-board-ledger.png)

### Zero-error Label Builder (production)
![LotTrace read-only Label Builder](docs/images/03-label-builder.png)

### Rovo MCP `trace-impact` recall analysis (production)
![Rovo MCP production recall output for LOT-1](docs/images/04-rovo-mcp-recall.png)

### Jira issue panel on `LOT-4` (production)
![LotTrace Jira panel in production on LOT-4](docs/images/05-jira-panel-LOT-4.png)

## Local development and tests

```bash
npm ci
npm run typecheck
npm test
npm audit --audit-level=moderate
forge lint
```

[`test/engine.test.cjs`](./test/engine.test.cjs) and [`test/project-impact.test.cjs`](./test/project-impact.test.cjs) run **24 automated test suites** covering both Jira UI resolvers and Rovo MCP handlers: diamond graphs, clean chains, missing inputs, cycles, malformed labels, concurrent edits, second-pass permission revocation erasure (`401`, `403`, `404`, moved or disappeared issues), cross-project input rejection, label builder validation, and a **500-DAG property test** proving mathematical duality between upstream `inspect()` and downstream `analyzeImpact()`.

## Documentation

- [Agent skill (`SKILL.md`)](./SKILL.md)
- [Engineering brief](./docs/LotTrace-technical-brief.md)
- [Production verification report](./docs/verification-report.md)
- [Privacy policy](./PRIVACY.md)
- [Terms of service](./TERMS.md)
- [MIT license](./LICENSE)

# LotTrace

Read-only manufacturing lot traceability for Jira Cloud and Atlassian Rovo MCP, built on Atlassian Forge for Codegeist 2026 (Apps for Specialized Industries and Best app with Atlassian MCP).

LotTrace reads declared upstream lot labels in Jira to report quality holds, shortest paths to held inputs, cycles, concurrent edits, and missing records. When evidence is incomplete, it reports partial coverage instead of telling you the lot is clear.

## Install in Jira Cloud

[Install LotTrace in Jira Cloud (Forge production)](https://developer.atlassian.com/console/install/50d007ce-b3d5-4cf9-858a-cb25e3f6272b?signature=AYABeB%2BTYEn%2F9v9RgCfYrTo40XoAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBAsh6nmMK6zF4jhPtueAvOgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMTPGyhsJb18wnvFDQIBEIA7U%2Fd%2B2Oq1mW5StVkfVHXzz22grni%2B6ACa8k71HeqqHUZ9Mw8CfgePmbUHbOgnV06QqqOK06%2B5nUfvOekAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG9n7rBhRv23LTqUE5F3gmlAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh5JDVDI3N5XmIdP%2FAgEQgDuTqiOv8YudOSTmZoAGfLrP2HXC5gzMPP1wtIF6r2v77rtz1o68tDMGIlfwJEDjiFtAmtR9vgyA0bTbsgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEART3VkKtLtMiF8ipJpApvtcAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw7GtMHpHQpx%2By76z4CARCAO%2BAkKZ6hWUJ6Ojf30PXOare80l%2Bs0JPMe7aVl4psnKgiRYlGMQf9%2BnlPEmsbvk9ZfDdsA4bVP7GV4zizAgAAAAAMAAAQAAAAAAAAAAAAAAAAAPFRlkh7jG%2FCy9FS%2FRBnEuj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIlrgEVfk8xrKmEa8X0QcGKQa9V2L1XwXJFjkLQtJCHwlooNbgNFRMI5MaouFKiCBBBGbc0117tFZcZQeQDIY0w32I%3D&product=jira)

The production deployment (`v2.0.0`) runs on Atlassian (`nodejs24.x`), requests only `read:jira-work`, stores no data, and makes no external network requests.

## Problem

In regulated manufacturing, finished batches combine multi-tier sub-batches and shared raw inputs. Before shipping a batch, quality reviewers need to know two things: whether any upstream input has a quality hold, and whether every declared input was actually read.

Many issue trackers check only direct links or ignore restricted records without warning. LotTrace separates the finding from coverage so missing data never looks like a clean result.

- **One shared engine.** Both the Jira issue panel (`jira:issuePanel`) and the Rovo MCP action (`trace-lot`) call `inspect()` in `src/engine.ts` through `api.asUser().requestJira(...)`.
- **Holds alongside missing records.** If one branch reaches a held input (`LOT-1`) and another branch points to a missing or restricted issue (`LOT-999`), LotTrace returns `status: "HOLD"`, `coverage: "PARTIAL"`, and `reasons: ["UNAVAILABLE"]`. It strips inaccessible keys from the returned graph.
- **Second-pass verification.** After breadth-first traversal (up to 24 lots within an 8 second budget), LotTrace re-reads every visited issue and checks its `updated` timestamp and sorted labels. If a record changed during inspection, LotTrace adds `UNSTABLE` and keeps any detected hold provisional. If access is revoked (`401`, `403`, `404`) or an issue key changes during the second pass, LotTrace clears all accumulated evidence and returns `UNKNOWN` with zero counts.
- **Cycle checks that handle shared inputs.** Depth-first search tracks active and finished nodes separately. Shared raw inputs in diamond graphs do not trigger false cycles, while real cycles (`LOT-8` referencing `LOT-9` and back) add `CYCLE`.
- **Read-only by construction.** LotTrace never modifies Jira issues and never authorizes release or shipment.

## Architecture

```mermaid
flowchart TD
    UI[Jira issue panel in Forge UI Kit] -->|traceCurrentLot| IDX[src/index.ts]
    MCP[Rovo agent or MCP client] -->|action trace-lot| IDX
    IDX -->|api.asUser read:jira-work| ENG[src/engine.ts]
    ENG -->|Pass 1: bounded BFS and label checks| JIRA[Jira Cloud REST API v3]
    ENG -->|Pass 2: timestamp, label, and access re-check| JIRA
    ENG --> OUT[Status and coverage summary]
```

The app uses `nodejs24.x` on Atlassian Forge with `read:jira-work` as its only scope. `manifest.yml` declares two entry modules: `lottrace-panel` (`jira:issuePanel`, UI Kit) and `lottrace-mcp` (`rovo:mcp`) exposing the `trace-lot` GET action. Instructions for Rovo and external MCP agents live in [`SKILL.md`](./SKILL.md).

## Label contract

LotTrace uses native Jira issue labels, so teams do not need custom fields or schema changes.

| Role | Required labels | Example |
|---|---|---|
| Raw input | `lt-root` and one status (`lt-ok` or `lt-hold`) | `lt-root`, `lt-hold` |
| Derived lot | `lt-n-<1..4>`, matching `lt-from-<KEY>` labels in the same project, and one status (`lt-ok` or `lt-hold`) | `lt-n-2`, `lt-from-LOT-2`, `lt-from-LOT-3`, `lt-ok` |

If an issue omits its status, disagrees between `lt-n-<k>` and `lt-from-*`, references another project, or contains an unrecognized `lt-` label, LotTrace flags `INVALID_RECORD` and displays label setup instructions inside the Jira panel.

## Production verification on Jira Cloud and Rovo MCP

Every case below ran against the deployed `production` build (`v2.0.0`) on `one-atlas-cdqh.atlassian.net` in project `LOT`.

| Jira issue | Scenario | Jira issue panel | Rovo MCP (`trace-lot`) |
|---|---|---|---|
| `LOT-4` | Diamond graph with held input `LOT-1` | Quality hold found, path `LOT-4 -> LOT-2 -> LOT-1` | `HOLD`, `COMPLETE`, `readCount: 4` |
| `LOT-6` | Clean chain from `LOT-6` to `LOT-5` | No hold found in declared lots | `NO_HOLD_FOUND`, `COMPLETE`, `readCount: 2` |
| `LOT-7` | Held input `LOT-1` plus missing `LOT-999` | Provisional hold evidence, partial coverage, `LOT-999` omitted | `HOLD`, `PARTIAL`, `reasons: ["UNAVAILABLE"]` |
| `LOT-8` | Cycle between `LOT-8` and `LOT-9` | Review incomplete, cycle flagged | `UNKNOWN`, `PARTIAL`, `reasons: ["CYCLE"]` |
| `LOT-10` | Missing `lt-n-1` count label | Review incomplete, inline setup guide shown | `UNKNOWN`, `PARTIAL`, `reasons: ["INVALID_RECORD"]` |

### Jira issue panel on `LOT-4` (production)
![LotTrace Jira panel in production on LOT-4](docs/images/01-production-jira-LOT-4.png)

### Jira issue panel on `LOT-10` with inline setup guide (production)
![LotTrace Jira panel in production on LOT-10](docs/images/02-production-jira-LOT-10.png)

### Rovo MCP `trace-lot` on `LOT-7` (production)
![Rovo MCP production output on LOT-7](docs/images/03-production-rovo-mcp-LOT-7.png)

### Rovo Studio debug response (production)
![Rovo Studio debug response for trace-lot](docs/images/04-production-rovo-mcp-debug.png)

## Local development and tests

```bash
npm ci
npm run typecheck
npm test
npm audit --audit-level=moderate
forge lint
```

[`test/engine.test.cjs`](./test/engine.test.cjs) runs 17 automated tests against both `panel` and `trace` handlers using a simulated Jira transport. Tests cover diamond graphs, clean chains, missing inputs, cycles, malformed labels, concurrent label edits, permission revocation during the second pass (`401`, `403`, `404`, and moved keys), invalid input rejection, and latency-independent shortest paths.

## Documentation

- [Agent skill (`SKILL.md`)](./SKILL.md)
- [Engineering brief (English)](./docs/LotTrace-technical-brief.md)
- [Arquitectura técnica (Spanish)](./docs/LotTrace-arquitectura.md)
- [Production verification report](./docs/verification-report.md)
- [Privacy policy](./PRIVACY.md)
- [Terms of service](./TERMS.md)
- [MIT license](./LICENSE)

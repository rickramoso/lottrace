# LotTrace engineering brief

Codegeist 2026 entry for Apps for Specialized Industries and Best app with Atlassian MCP. Updated December 16, 2026 for the deployed Forge `production` build (`v2.2.0`, eligible for Runs on Atlassian).

- Demo video: https://youtu.be/lizX4eRRmpM
- Production verification matrix: [`verification-report.md`](./verification-report.md)

## Why quality holds and recall scope are hard to verify

Regulated manufacturing teams face two linked questions inside Jira:

1. **Upstream trace before shipment:** Does a finished batch depend on any supplier lot on quality hold, and was every declared input actually readable?
2. **Downstream recall impact:** When a supplier lot fails, which sub-batches and finished batches across the project depend on it?

LotTrace answers both while strictly separating the **finding** (`status`) from **coverage** (`COMPLETE` vs `PARTIAL`). Counting paths overstates affected inputs in diamond graphs, while skipping an inaccessible branch can hide a hold. Reviewers open linked Jira issues to investigate. LotTrace never authorizes shipment, never modifies issue data, and never verifies physical inventory.

```mermaid
flowchart LR
    F["LOT-4 final batch"] --> M["LOT-2 mix"]
    F --> P["LOT-3 finish"]
    M --> I["LOT-1 held input"]
    P --> I
```

## Architecture and source layout

All three user-facing surfaces share the same read-only engine in `src/engine.ts` through `src/index.ts`:

- **Jira issue panel (`src/ui/IssuePanel.tsx`, `jira:issuePanel`):** calls `traceCurrentLot`, which reads the open issue key from Forge extension context and runs `inspect()`.
- **Full-screen Quality & Recall Board (`src/ui/ProjectPage.tsx`, `jira:projectPage`):** calls `getProjectBoard`, `traceImpactByKey`, and `traceLotByKey` to display live project KPIs, downstream recall impact (`Recall & Impact`), a full-project `Project Batch Ledger`, and a read-only **Label Builder** (`buildLabels`).
- **Atlassian Rovo MCP (`rovo:mcp`):** exposes two GET tools in `manifest.yml`:
  - `trace-lot` (*Trace a manufacturing lot*): upstream lineage check via `inspect()`.
  - `trace-impact` (*Find affected lots for a recall*): downstream recall scope via `analyzeImpact()`.

```mermaid
flowchart LR
    P["IssuePanel.tsx"] --> R["Resolvers in src/index.ts"]
    B["ProjectPage.tsx (full screen)"] --> R
    M["Rovo Studio or MCP client"] --> A["trace-lot / trace-impact in src/index.ts"]
    R --> E["src/engine.ts"]
    A --> E
    E --> J["api.asUser() in src/index.ts"]
    J --> API["Jira Cloud REST API v3"]
```

Every Jira call runs via `api.asUser().requestJira(...)` under the single classic scope `read:jira-work`:
- Single-issue reads: `GET /rest/api/3/issue/{key}?fields=labels,updated`
- Project-wide scans: `POST /rest/api/3/search/jql`

Each invocation runs strictly in memory on `nodejs24.x` with zero Forge Storage, zero caches, zero external egress, and zero write permissions.

`validKey` accepts only strings matching `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$` and returns `BAD_INPUT` before contacting Jira. Parent references must stay within the active project. HTTP `403` and `404` both map to `UNAVAILABLE`, and inaccessible keys are stripped from output.

## Label contract and two-pass verification

Each Jira issue represents one lot and requires exactly one status label: `lt-ok` or `lt-hold`.

- A raw input carries `lt-root` and no parent labels.
- A derived lot carries `lt-n-N` for 1 to 4 distinct parents and one matching `lt-from-KEY` label per parent in the same project.
- Unrelated labels are ignored. Any `lt-` prefix (case-insensitive) outside this contract flags `INVALID_RECORD`.
- The built-in **Label Builder** tab generates validated label sets without syntax mistakes while remaining 100% read-only.

Both upstream traces (`inspect()`, bounded to 24 keys / 48 reads / 3 concurrent / 8 s) and project recall scans (`scanProject()` / `analyzeImpact()`) run two passes:

1. **Pass 1 (traversal or project scan).** Upstream BFS visits parents in lexical order and records the lexicographically first shortest path to each held lot; DFS with separate active and finished sets catches real cycles without flagging diamond graphs. Project scans inspect all `lt-*` issues in the project and compute exact downstream recall chains.
2. **Pass 2 (re-verification).** LotTrace re-reads every visited issue as the calling user and compares `[updated, sorted labels]`. Concurrent edits add `UNSTABLE` and mark results provisional (`PARTIAL`). If access is revoked (`401`, `403`, `404`) or a key disappears/moves on pass 2, LotTrace erases all accumulated nodes, paths, and counts and returns `UNKNOWN` (`PARTIAL`).

### Example `trace-lot` response (`LOT-7`)

```json
{
  "schemaVersion": 1,
  "status": "HOLD",
  "coverage": "PARTIAL",
  "readCount": 3,
  "holdCount": 1,
  "paths": [["LOT-7", "LOT-2", "LOT-1"]],
  "pathsTruncated": false,
  "reasons": ["UNAVAILABLE"],
  "checkedAt": "2026-12-16T06:58:12.410Z",
  "notice": "Review only. Never authorize shipment. Partial results are provisional. Repeat the check when evidence changes."
}
```

### Example `trace-impact` response (`LOT-1`)

```json
{
  "schemaVersion": 1,
  "sourceKey": "LOT-1",
  "sourceStatus": "HOLD",
  "coverage": "COMPLETE",
  "scannedCount": 10,
  "affectedCount": 4,
  "affectedLots": [
    { "key": "LOT-2", "ownHold": false, "depth": 1, "path": ["LOT-1", "LOT-2"] },
    { "key": "LOT-3", "ownHold": false, "depth": 1, "path": ["LOT-1", "LOT-3"] },
    { "key": "LOT-4", "ownHold": false, "depth": 2, "path": ["LOT-1", "LOT-2", "LOT-4"] },
    { "key": "LOT-7", "ownHold": false, "depth": 2, "path": ["LOT-1", "LOT-2", "LOT-7"] }
  ],
  "reasons": [],
  "notice": "Review only. Never authorize shipment or recall closure. Partial results are provisional. Repeat the check when evidence changes."
}
```

## Judge test procedure (2 minutes)

1. Open the Forge production installation link from [`README.md`](../README.md) and install LotTrace on any Jira Cloud test site.
2. Create four issues in one Jira project (replace `LOT` with your project key in every `lt-from-` label):

| Issue | Role | Labels |
|---|---|---|
| `LOT-1` | Raw input | `lt-root`, `lt-hold` |
| `LOT-2` | Mix | `lt-n-1`, `lt-from-LOT-1`, `lt-ok` |
| `LOT-3` | Finish | `lt-n-1`, `lt-from-LOT-1`, `lt-ok` |
| `LOT-4` | Final batch | `lt-n-2`, `lt-from-LOT-2`, `lt-from-LOT-3`, `lt-ok` |

3. **Issue Panel:** Open `LOT-4`, select **Apps > LotTrace**, and approve `read:jira-work` if prompted. Confirm `Quality hold found`, `1 held`, `4 readable`, `All declared inputs checked`, and path `LOT-4 -> LOT-2 -> LOT-1`.
4. **Partial coverage:** Create `LOT-5` with `lt-ok`, `lt-n-2`, `lt-from-LOT-2`, and `lt-from-LOT-999` (missing key). Confirm `Provisional hold evidence`, `Partial coverage`, and `LOT-999` omitted from LotTrace output.
5. **Full-screen Board:** Open **LotTrace** from the project's top navigation (click **Enter full screen**). Confirm live KPIs, `Recall & Impact` listing all downstream batches affected by `LOT-1`, `Project Batch Ledger`, and `Label Builder`.
6. **Rovo MCP:** In Atlassian Studio, create a draft agent, attach **Trace a manufacturing lot** (`trace-lot`) and **Find affected lots for a recall** (`trace-impact`), copy instructions from [`SKILL.md`](../SKILL.md), and ask Rovo to trace `LOT-5` and run recall impact on `LOT-1`.

## Verification status

`manifest.yml` passes `forge lint --non-interactive` with 0 issues, `tsc --noEmit` passes with 0 errors, `npm audit --audit-level=moderate` reports 0 vulnerabilities, and **24 of 24 automated test suites** in `test/engine.test.cjs` and `test/project-impact.test.cjs` pass (including a 500-DAG property test proving upstream/downstream recall duality). Live production verification across two independent Jira Cloud sites (`one-atlas-cdqh.atlassian.net` and `lottrace-qa-3110.atlassian.net`) is recorded in [`verification-report.md`](./verification-report.md).

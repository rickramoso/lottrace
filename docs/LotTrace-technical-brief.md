# LotTrace engineering brief

Codegeist 2026 entry for Apps for Specialized Industries and Best app with Atlassian MCP. Updated December 15, 2026 for the deployed Forge `production` build (`v2.0.0`).

## Why quality holds can be missed

A quality reviewer needs to know whether a finished batch contains a component on quality hold. One shared raw material can enter a finished batch through several intermediate steps. Counting paths overstates the number of affected inputs, while skipping an inaccessible branch can hide a hold.

LotTrace reports one finding per visible held lot, links to the shortest path for each held lot, and tracks data coverage separately. Reviewers open linked Jira issues to investigate. LotTrace never authorizes shipment, never changes issue data, and never verifies physical inventory.

```mermaid
flowchart LR
    F["LOT-4 final batch"] --> M["LOT-2 mix"]
    F --> P["LOT-3 finish"]
    M --> I["LOT-1 held input"]
    P --> I
```

## Architecture and source layout

The Jira issue panel (`src/ui/IssuePanel.tsx`) calls the Forge resolver `traceCurrentLot` in `src/index.ts`, which reads the current issue key from Forge extension context. The Rovo MCP module (`rovo:mcp`) exposes the `trace-lot` GET action in `src/index.ts`, which validates one `issueKey` string. Both call `inspect()` in `src/engine.ts`. The Jira panel works even when Rovo is unavailable.

```mermaid
flowchart LR
    UI["src/ui/IssuePanel.tsx"] --> R["panel resolver in src/index.ts"]
    M["Rovo Studio or MCP client"] --> A["trace-lot action in src/index.ts"]
    R --> T["inspect() in src/engine.ts"]
    A --> T
    T --> J["api.asUser() in src/index.ts"]
    J --> API["Jira Cloud REST API v3"]
```

`readJira` requests `GET /rest/api/3/issue/{key}?fields=labels,updated` with `api.asUser().requestJira` and the Forge `route` helper under the single classic scope `read:jira-work`. Each invocation runs in memory with no cache, no Forge Storage, no external egress, and no write permissions. The app runs on `nodejs24.x` and is eligible for Runs on Atlassian.

`validKey` accepts only strings matching `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$` and returns `BAD_INPUT` before contacting Jira. Parent references must belong to the starting project. If Jira returns a different key (for example after an issue move), LotTrace discards the record and treats it as `UNAVAILABLE`. HTTP `403` and `404` both map to `UNAVAILABLE`, and inaccessible keys are stripped from the output graph. Jira labels on a readable issue can still show parent keys to users who already have read access to that issue, so teams should align issue visibility within a project.

## Label contract and traversal rules

Each Jira issue represents one lot and requires exactly one status label: `lt-ok` or `lt-hold`.

- A raw input carries `lt-root` and no parent labels.
- A derived lot carries `lt-n-N` for 1 to 4 distinct parents and one matching `lt-from-KEY` label per parent in the same project.
- Unrelated labels are ignored. Any `lt-` prefix (case-insensitive) outside this contract marks the node invalid (`INVALID_RECORD`).

`inspect()` runs two passes within a budget of 24 distinct keys, 48 requests total, 3 concurrent fetches, and 8 seconds:

1. **Pass 1 (traversal).** Breadth-first search visits parents in lexical order, fetches each key once, keeps valid edges up to 4 parents per node, and records the lexicographically first shortest path to each visited lot. Depth-first search with separate active and finished sets detects cycles without flagging shared diamond inputs.
2. **Pass 2 (re-verification).** LotTrace re-reads every visited issue as the same user and compares `[updated, sorted labels]`. If a record changed between passes, LotTrace adds `UNSTABLE`, keeps any hold observed in either pass as provisional, and returns `PARTIAL` coverage. If access is lost (`401`, `403`, `404`) or a key changes on pass 2, LotTrace erases all accumulated nodes, paths, and counts and returns `UNKNOWN` with `PARTIAL` coverage.

Result rules:

- Any visible hold returns `HOLD` (with `COMPLETE` or `PARTIAL` coverage).
- No visible hold with any problem code returns `UNKNOWN` and `PARTIAL` coverage.
- No visible hold and zero problem codes returns `NO_HOLD_FOUND` and `COMPLETE` coverage across declared inputs.

### Example `trace-lot` response

```json
{
  "schemaVersion": 1,
  "status": "HOLD",
  "coverage": "COMPLETE",
  "readCount": 4,
  "holdCount": 1,
  "paths": [["LOT-4", "LOT-2", "LOT-1"]],
  "pathsTruncated": false,
  "reasons": [],
  "checkedAt": "2026-12-15T20:54:47.892Z",
  "notice": "Review only. Never authorize shipment. Partial results are provisional. Repeat the check when evidence changes."
}
```

## Judge test procedure (2 minutes)

1. Open the Forge production installation link from [`README.md`](../README.md) and install LotTrace on a Jira Cloud test site.
2. Create four issues in one Jira project (replace `LOT` with your project key in every `lt-from-` label):

| Issue | Role | Labels |
|---|---|---|
| `LOT-1` | Raw input | `lt-root`, `lt-hold` |
| `LOT-2` | Mix | `lt-n-1`, `lt-from-LOT-1`, `lt-ok` |
| `LOT-3` | Finish | `lt-n-1`, `lt-from-LOT-1`, `lt-ok` |
| `LOT-4` | Final batch | `lt-n-2`, `lt-from-LOT-2`, `lt-from-LOT-3`, `lt-ok` |

3. Open `LOT-4`, select **Apps > LotTrace**, and grant read access if prompted. Confirm `Quality hold found`, `1 held`, `4 readable`, all declared inputs checked, and path `LOT-4 -> LOT-2 -> LOT-1`.
4. Change `LOT-1` from `lt-hold` to `lt-ok` and click **Check again**. Confirm `No hold found in declared lots`. Restore `lt-hold`.
5. Remove `lt-from-LOT-3` from `LOT-4` while keeping `lt-n-2`, then click **Check again**. Confirm `Provisional hold evidence`, `Partial coverage`, and the inline setup guide. Restore `lt-from-LOT-3`.
6. To test Rovo MCP, create an agent in Atlassian Studio, attach `Trace a manufacturing lot` (`trace-lot`), copy the instructions from [`SKILL.md`](../SKILL.md), and ask the agent to trace `LOT-4`. Compare its JSON debug response with the Jira panel.

## Verification status

`manifest.yml` includes `app.rovo` metadata and passes `forge lint` with 0 issues. All 17 automated tests in `test/engine.test.cjs` pass, `npm audit --audit-level=moderate` reports 0 vulnerabilities, and live end-to-end checks on `one-atlas-cdqh.atlassian.net` are recorded in [`verification-report.md`](./verification-report.md).

---
name: lottrace-quality-review
description: Inspect declared manufacturing lot lineage and downstream recall impact in Jira using the LotTrace Atlassian MCP tools (trace-lot and trace-impact) to report quality holds, affected batches, cycles, concurrent edits, and incomplete evidence without authorizing shipment.
---

# LotTrace quality review skill

Use this skill when a user, Rovo agent, or MCP client checks whether a Jira manufacturing lot has upstream quality holds (`lt-hold`), runs a downstream recall impact analysis from a suspect source lot, or verifies traceability coverage.

## MCP tools

- Forge module `rovo:mcp` (`lottrace-mcp`).
- Read-only user access via `api.asUser()` with scope `read:jira-work`. Zero storage, zero external egress.

### 1. `trace-lot` (Trace a manufacturing lot — upstream)
- `actionVerb: GET`
- Input JSON:

```json
{
  "issueKey": "LOT-7"
}
```

### 2. `trace-impact` (Find affected lots for a recall — downstream)
- `actionVerb: GET`
- Input JSON:

```json
{
  "issueKey": "LOT-1"
}
```

## Procedure

1. **Require one explicit Jira issue key.** Check that the key matches `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$` (for example `LOT-7` or `LOT-1`). If it is missing or ambiguous, ask for one key instead of guessing.
2. **Choose the right tool and call it on every request.** Never answer from memory, issue descriptions, comments, or prior summaries.
   - To verify whether a finished batch or sub-batch depends on any held input, call **`trace-lot`**.
   - To list every downstream sub-batch and finished batch in the project affected by a raw material or suspect lot (recall scope), call **`trace-impact`**.
3. **Report exact fields from the latest tool response.**
   - For `trace-lot`: include `status` (`HOLD`, `NO_HOLD_FOUND`, or `UNKNOWN`), `coverage` (`COMPLETE` or `PARTIAL`), `readCount`, `holdCount`, `paths`, `pathsTruncated`, `reasons`, and `checkedAt`.
   - For `trace-impact`: include `sourceKey`, `sourceStatus`, `coverage`, `scannedCount`, `affectedCount`, `affectedLots` (with shortest recall `path` and `ownHold`), `reasons`, and `checkedAt`.
4. **Apply the result rules without softening gaps.**
   - When `status` is `HOLD` and `coverage` is `COMPLETE`, report the shortest paths to each visible held upstream lot.
   - When `status` is `HOLD` and `coverage` is `PARTIAL`, label the hold as provisional and list every code in `reasons` (for example `UNAVAILABLE` or `UNSTABLE`). Do not state that all inputs were checked.
   - When `status` is `UNKNOWN` and `coverage` is `PARTIAL`, explain why inspection stopped (`CYCLE`, `INVALID_RECORD`, `UNAVAILABLE`, `UNSTABLE`, `LIMIT`, `RATE_LIMIT`, `TRANSIENT`, or `CONSENT_REQUIRED`) and tell the operator to fix the gap and run the check again.
   - When `trace-impact` returns `affectedCount > 0`, list every affected downstream lot and its shortest recall chain, noting whether `coverage` is `COMPLETE` or `PARTIAL`.
   - When `NO_HOLD_FOUND` or `affectedCount === 0` with `COMPLETE` coverage, state that the finding covers only declared, readable Jira inputs, and that human quality staff make the release or recall decision.

## Safety rules

- Never authorize shipment, lot release, or recall closure.
- Never write to or modify Jira issues.
- Never guess or mention hidden or inaccessible issue keys when `reasons` includes `UNAVAILABLE` or `CONSENT_REQUIRED`.
- Never share or combine evidence across users. Each call runs under the calling user's Jira permissions.

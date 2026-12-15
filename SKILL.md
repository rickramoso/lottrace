---
name: lottrace-quality-review
description: Inspect declared manufacturing lot lineage in Jira using the LotTrace Atlassian MCP tool (trace-lot) to report upstream quality holds, cycles, concurrent edits, and incomplete evidence without authorizing shipment.
---

# LotTrace quality review skill

Use this skill when a user, Rovo agent, or MCP client checks whether a Jira manufacturing lot has upstream quality holds (`lt-hold`) or incomplete traceability evidence.

## MCP tool details

- Forge module `rovo:mcp` (`lottrace-mcp`).
- Action `trace-lot` (Trace a manufacturing lot), `actionVerb: GET`.
- Read-only user access via `api.asUser()` with scope `read:jira-work`.
- Input JSON:

```json
{
  "issueKey": "LOT-4"
}
```

## Procedure

1. **Require one explicit Jira issue key.** Check that the key matches `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$` (for example `LOT-4`). If it is missing or ambiguous, ask for one key instead of guessing.
2. **Call `trace-lot` on every request.** Never answer from memory, issue descriptions, comments, or prior summaries.
3. **Report exact fields from the latest tool response.** Include `status` (`HOLD`, `NO_HOLD_FOUND`, or `UNKNOWN`), `coverage` (`COMPLETE` or `PARTIAL`), `readCount`, `holdCount`, `paths`, `pathsTruncated`, `reasons`, and `checkedAt`.
4. **Apply the result rules without softening gaps.**
   - When `status` is `HOLD` and `coverage` is `COMPLETE`, report the shortest paths to each visible held upstream lot.
   - When `status` is `HOLD` and `coverage` is `PARTIAL`, label the hold as provisional and list every code in `reasons` (for example `UNAVAILABLE` or `UNSTABLE`). Do not state that all inputs were checked.
   - When `status` is `UNKNOWN` and `coverage` is `PARTIAL`, explain why inspection stopped (`CYCLE`, `INVALID_RECORD`, `UNAVAILABLE`, `UNSTABLE`, `LIMIT`, `RATE_LIMIT`, `TRANSIENT`, or `CONSENT_REQUIRED`) and tell the operator to fix the gap and run the check again.
   - When `status` is `NO_HOLD_FOUND` and `coverage` is `COMPLETE`, state that no holds appeared among declared, readable Jira inputs, and that human quality staff make the release decision.

## Safety rules

- Never authorize shipment or lot release.
- Never write to or modify Jira issues.
- Never guess or mention hidden or inaccessible issue keys when `reasons` includes `UNAVAILABLE` or `CONSENT_REQUIRED`.
- Never share or combine evidence across users. Each call runs under the calling user's Jira permissions.

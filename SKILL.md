---
name: lottrace-quality-review
description: Inspect declared manufacturing lot lineage in Jira through the LotTrace Atlassian MCP tool (`trace-lot`) to detect upstream quality holds, cycles, concurrent changes, and incomplete evidence without ever authorizing shipment.
---

# LotTrace Quality Review Skill

Use this skill whenever a user, Rovo agent, or external MCP-connected agent needs to verify whether a Jira manufacturing lot has upstream quality holds (`lt-hold`) or incomplete traceability evidence.

## Available MCP Tool

- **Forge Module:** `rovo:mcp` (`lottrace-mcp`)
- **Action / Tool ID:** `trace-lot` (*Trace a manufacturing lot*)
- **Access Model:** Read-only (`actionVerb: GET`), user-scoped (`api.asUser()`, scope `read:jira-work`)
- **Input Schema:**
  ```json
  {
    "issueKey": "LOT-4"
  }
  ```

## Operating Procedure

1. **Require an explicit Jira issue key.** Validate that the key matches `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$` (for example `LOT-4`). If missing or ambiguous, ask the user for one key instead of guessing.
2. **Always call `trace-lot` fresh.** Never answer from memory, issue descriptions, comments, or cached summaries.
3. **Report exact structured evidence from the latest tool response:**
   - `status`: `HOLD` | `NO_HOLD_FOUND` | `UNKNOWN`
   - `coverage`: `COMPLETE` | `PARTIAL`
   - `readCount` and `holdCount`
   - `paths` (shortest paths to held lots, plus `pathsTruncated`)
   - `reasons` (`UNAVAILABLE`, `INVALID_RECORD`, `CYCLE`, `UNSTABLE`, `LIMIT`, `RATE_LIMIT`, `TRANSIENT`, `CONSENT_REQUIRED`)
   - `checkedAt` timestamp
4. **Enforce strict fail-closed interpretation:**
   - `HOLD` + `COMPLETE`: Report the exact shortest path(s) to every visible held upstream lot.
   - `HOLD` + `PARTIAL`: Report the detected hold as **provisional** AND explicitly highlight every reason in `reasons` (for example `UNAVAILABLE` or `UNSTABLE`). Never claim all inputs were checked.
   - `UNKNOWN` + `PARTIAL`: Explain why the check could not complete (`CYCLE`, `INVALID_RECORD`, `UNAVAILABLE`, `UNSTABLE`, `LIMIT`, etc.) and instruct the operator to resolve the gap and repeat the check.
   - `NO_HOLD_FOUND` + `COMPLETE`: State clearly that no holds were found **among declared and readable Jira inputs**, and that human quality staff make the final release decision.

## Hard Safety Guardrails

- **Never authorize shipment or lot release.**
- **Never write to or modify Jira issues.**
- **Never infer hidden or inaccessible issue keys** when `reasons` includes `UNAVAILABLE` or `CONSENT_REQUIRED`.
- **Never combine or leak evidence across users.** Every invocation runs under the calling user's Jira permissions.

# LotTrace | Engineering and evaluation brief

**Codegeist 2026 · Apps for Specialized Industries · Manufacturing**  
Design proposal 1.2, 15 December 2026. This document describes expected behavior. The Forge app, installation link and demo are pending.

## A quality hold can reach a shipment twice

A quality reviewer needs to know whether a shipment contains a component on hold. A shared input may appear in several production steps. Counting paths would overstate the number of problems. Ignoring an inaccessible branch could conceal one.

LotTrace would show one finding per held lot, link to the shortest evidence path and display data coverage separately. A reviewer could follow the links in Jira to investigate. The app cannot authorize shipment, change a quality decision or verify physical inventory.

```mermaid
flowchart LR
    F["LOT-40 · Final batch"] --> M["LOT-20 · Mix"]
    F --> P["LOT-30 · Finish"]
    M --> I["LOT-10 · Held input"]
    P --> I
```

## Architecture

The [Forge issue panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/) would pass the current issue context to a resolver. A [Rovo MCP](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) action named `trace-lot` would accept one `issueKey` string. Both would call the same TypeScript service. The panel can operate without an agent.

```mermaid
flowchart LR
    UI["Issue panel"] --> R["Forge resolver"]
    M["Rovo Studio"] --> A["MCP action · GET"]
    R --> T["traceLot"]
    A --> T
    T --> J["Jira adapter · asUser"]
    J --> API["Jira Cloud REST v3"]
    T --> E["Graph evaluation"]
```

The adapter requests `GET /rest/api/3/issue/{key}?fields=labels,updated` through `api.asUser().requestJira` and the Forge `route` template. The proposed classic scope is `read:jira-work`. Each invocation starts with an empty cache. There is no external data store, background export or write action. See [Get issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-get) and the [Forge reader example](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/).

The server accepts keys matching `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$`. Reject malformed input with `BAD_INPUT` before calling Jira. Restrict parents to the initial project. Discard responses whose returned key differs from the requested key. Treat 403 and 404 identically. Never return hidden keys. Source labels themselves may disclose identifiers to people who can read the referencing issue. Use synthetic identifiers and align visibility before any pilot.

## Data contract

One issue represents one lot. Require exactly one of `lt-ok` or `lt-hold`. An input has `lt-root` and no parent declarations. A derived lot declares `lt-n-N` for one to four distinct parents, each named by an `lt-from-KEY` label. Ignore unrelated labels. Reserve lt- case-insensitively. Duplicate references and invalid update timestamps force partial coverage. A conflicting status preserves a visible hold and invalidates coverage. Missing or mismatched counts, malformed reserved labels and contradictory ancestry also invalidate coverage.

Traverse parents breadth first in lexical order. Keep every valid edge and fetch each key at most once per pass. If there are more than four parents, process the first four and mark the graph partial. Detect back edges with a separate depth-first traversal using active and finished states. Pick the lexicographically first shortest path to each held lot. Report held lots in key order.

The design caps a request at 24 distinct keys, 48 requests across both passes, three concurrent calls and eight seconds of work. These are proposed budgets. Incomplete reads, cycles, invalid records or unfinished work imply `PARTIAL`. A visible hold always yields `HOLD`. Without one, partial coverage yields `UNKNOWN` and complete coverage yields `NO_HOLD_FOUND`. Completeness describes declared links only. Re-read visible lots under the same user. Compare the key, `updated` and sorted labels. A changed timestamp or label set yields `UNSTABLE` and partial coverage. Preserve holds from either pass as provisional and show the original traversal paths. Without a hold, return `UNKNOWN`. An unfinished check also forces partial coverage. If access is revoked or a key changes during verification, discard the result and return partial `UNKNOWN` with `UNAVAILABLE`, no paths and zero counts. Two matching reads cannot guarantee an atomic snapshot. Refresh before a decision.

Two additional synthetic cases cover a shared held input with an inaccessible sibling (T11) and a changed timestamp after an initially clear traversal (T12). Expect one hold with partial coverage in T11 and an inconclusive result in T12.

### Example tool response

```json
{
  "schemaVersion": 1,
  "status": "HOLD",
  "coverage": "COMPLETE",
  "readCount": 4,
  "holdCount": 1,
  "paths": [["LOT-40", "LOT-20", "LOT-10"]],
  "pathsTruncated": false,
  "reasons": [],
  "checkedAt": "2026-12-15T19:00:00Z"
}
```

The tool returns JSON text with up to three paths. The panel also receives the authorized graph. Both show the same counts. Do not send raw Jira content or issue descriptions to the agent. Keep external exposure disabled. Verify [app.rovo metadata](https://developer.atlassian.com/platform/forge/manifest-reference/) against the current validator before submission. The local validator rejected this field on 15 December 2026. Keep MCP optional until an authenticated installation confirms support.

## Proposed clean-site evaluation

These instructions are for a future working build. They are not proof of installation.

1. Have a site administrator open the [Forge distribution link](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) supplied with the release, choose the test site and install the app for Jira. The linked page here describes distribution. The actual installation URL is pending.
2. Choose a Jira project where you can create issues and edit labels. Create four test issues with the labels below. Substitute your assigned keys everywhere, including the parent references. Use a project with a key that fits the stated input format.
3. Open the final issue, open the LotTrace panel from the issue’s apps and grant access if prompted. Check for one held input, two branches, four visible nodes and complete coverage.
4. Change only the input status from `lt-hold` to `lt-ok`. Refresh the panel. Expect `NO_HOLD_FOUND`. Restore the hold.
5. Delete the final issue’s reference to the finishing step while keeping `lt-n-2`. Refresh. Expect a visible hold through the mix and partial coverage. Restore the reference.
6. For the MCP evaluation, use a site with Rovo Studio access. Create a test agent. Under Tools, choose Add tools, find LotTrace under Connected apps and add its trace tool. Publish the test agent in the test site, select it and ask it to trace the final key. Inspect the actual tool result. Compare the status, coverage and path with the panel under the same account. A tool listing alone does not prove invocation.

| Sample issue | Role | Labels |
| --- | --- | --- |
| LOT-10 | Input | `lt-root` `lt-hold` |
| LOT-20 | Mix | `lt-n-1` `lt-from-LOT-10` `lt-ok` |
| LOT-30 | Finish | `lt-n-1` `lt-from-LOT-10` `lt-ok` |
| LOT-40 | Final batch | `lt-n-2` `lt-from-LOT-20` `lt-from-LOT-30` `lt-ok` |

## Evaluation evidence

Record the full workflow, including an edited input and a real tool call. Compare assisted and manual time to the correct source across ten comparable synthetic lots, alternating order. Record mistakes and incomplete cases presented as complete. No performance results have been collected.

Target the [Atlassian MCP bonus](https://codegeist2026.devpost.com/rules) only after verifying the installed action. The [challenge](https://codegeist2026.devpost.com/) also requires working access, setup instructions, an explanation of the use of Forge, category selection and a public YouTube demonstration under five minutes. Review originality, ownership and third-party permissions before submission.

# LotTrace · Fail-Closed Manufacturing Lot Traceability for Jira & Rovo MCP

> **Atlassian Codegeist 2026** — *Apps for Specialized Industries* + *Best app with Atlassian MCP* (`rovo:mcp`)

**LotTrace** is a read-only Atlassian Forge app (**Runs on Atlassian** eligible, zero external egress, zero data storage) that traces upstream manufacturing lot lineage directly inside Jira issues and through **Atlassian Rovo MCP** (`trace-lot`). It surfaces upstream quality holds, shortest contamination paths, cycles, concurrent edits, and missing evidence — while refusing to give false reassurance when evidence is incomplete.

### One-Click Installation for Jira Cloud (Production)

- **[Install LotTrace in Jira Cloud](https://developer.atlassian.com/console/install/50d007ce-b3d5-4cf9-858a-cb25e3f6272b?signature=AYABeB%2BTYEn%2F9v9RgCfYrTo40XoAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBAsh6nmMK6zF4jhPtueAvOgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMTPGyhsJb18wnvFDQIBEIA7U%2Fd%2B2Oq1mW5StVkfVHXzz22grni%2B6ACa8k71HeqqHUZ9Mw8CfgePmbUHbOgnV06QqqOK06%2B5nUfvOekAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG9n7rBhRv23LTqUE5F3gmlAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh5JDVDI3N5XmIdP%2FAgEQgDuTqiOv8YudOSTmZoAGfLrP2HXC5gzMPP1wtIF6r2v77rtz1o68tDMGIlfwJEDjiFtAmtR9vgyA0bTbsgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEART3VkKtLtMiF8ipJpApvtcAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw7GtMHpHQpx%2By76z4CARCAO%2BAkKZ6hWUJ6Ojf30PXOare80l%2Bs0JPMe7aVl4psnKgiRYlGMQf9%2BnlPEmsbvk9ZfDdsA4bVP7GV4zizAgAAAAAMAAAQAAAAAAAAAAAAAAAAAPFRlkh7jG%2FCy9FS%2FRBnEuj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIlrgEVfk8xrKmEa8X0QcGKQa9V2L1XwXJFjkLQtJCHwlooNbgNFRMI5MaouFKiCBBBGbc0117tFZcZQeQDIY0w32I%3D&product=jira)** *(Forge Production · Runs on Atlassian eligible · Read-only `read:jira-work`)*

---

## Why LotTrace?

In regulated manufacturing (medical devices, pharmaceuticals, chemicals, food, aerospace), a finished batch often draws from multi-tier sub-batches and shared raw materials (diamond DAGs). Before shipping, quality engineers must answer one question with zero guesswork:

> *"Does any upstream input of this finished batch carry an active quality hold — and did we actually inspect every declared input?"*

Typical trackers either miss multi-hop holds or silently skip restricted/deleted records and report "all clear." **LotTrace is fail-closed by design:**

- **Same engine for Jira UI and Rovo MCP:** Both `jira:issuePanel` and `rovo:mcp` (`trace-lot`) call the exact same `inspect()` engine using `api.asUser().requestJira(...)` with a single read-only scope (`read:jira-work`).
- **Simultaneous Hold + Partial Coverage:** If branch A hits a held resin batch (`LOT-1`) and branch B references a missing or restricted lot (`LOT-999`), LotTrace reports `status: HOLD` **and** `coverage: PARTIAL` (`reasons: ["UNAVAILABLE"]`) without ever leaking the inaccessible key.
- **Double-Pass Consistency Verification:** Every node's `updated` timestamp and sorted labels are verified in a second pass after traversal. Concurrent edits mark the check `UNSTABLE`; mid-flight permission revocation discards all provisional evidence and returns `UNKNOWN` with zero data leakage.
- **Diamond-Safe Cycle Detection:** Shared upstream materials are not false-flagged as cycles; genuine cycles (`LOT-8 ↔ LOT-9`) are detected via active/done DFS sets and flagged `CYCLE`.
- **Human-in-the-Loop Only:** LotTrace never writes to Jira and never authorizes shipment.

---

## Architecture

```mermaid
flowchart TD
    UI[Jira Issue Panel · Forge UI Kit] -->|invoke traceCurrentLot| IDX[src/index.ts]
    MCP[Rovo Agent / External MCP Client · rovo:mcp] -->|action trace-lot| IDX
    IDX -->|api.asUser read:jira-work| ENG[src/engine.ts · Shared Trace Engine]
    ENG -->|Pass 1: Bounded BFS + Label Contract| JIRA[Jira Cloud REST API v3]
    ENG -->|Pass 2: Signature & Permission Re-check| JIRA
    ENG --> OUT[Fail-Closed Summary: HOLD / NO_HOLD_FOUND / UNKNOWN + COMPLETE / PARTIAL]
```

- **Runtime:** `nodejs24.x` on Atlassian Forge (`Runs on Atlassian` eligible)
- **Permissions:** `read:jira-work` only (strict `asUser`, zero storage, zero external egress)
- **Modules:**
  - `jira:issuePanel` (`lottrace-panel`) — native UI Kit panel inside any Jira issue
  - `rovo:mcp` (`lottrace-mcp`) + `action` (`trace-lot`) — exposes structured lot traceability to Rovo Studio agents and external MCP clients
- **Agent Skill:** Open-source [`SKILL.md`](./SKILL.md) with strict fail-closed prompt guardrails for Rovo and MCP agents.

---

## Label Contract

LotTrace requires **no custom fields or Jira admin schema migrations** — any team can start immediately with native Jira labels:

| Role | Required Labels | Example |
|---|---|---|
| **Raw input (origin)** | `lt-root` + one status (`lt-ok` or `lt-hold`) | `lt-root`, `lt-hold` |
| **Derived / assembled lot** | `lt-n-<1..4>` + exact matching `lt-from-<KEY>` labels (same project) + one status (`lt-ok` or `lt-hold`) | `lt-n-2`, `lt-from-LOT-2`, `lt-from-LOT-3`, `lt-ok` |

If any lot omits its status, mismatches `lt-n-<k>` vs. `lt-from-*`, references another project, or has malformed labels, LotTrace flags `INVALID_RECORD` and displays inline setup instructions in the Jira panel.

---

## Live Verification Evidence (Jira Cloud + Rovo MCP)

| Jira Issue | Scenario | Live Jira Panel | Live Rovo MCP (`trace-lot`) |
|---|---|---|---|
| `LOT-4` | Diamond graph with upstream hold (`LOT-1`) | `Quality hold found` · `LOT-4 → LOT-2 → LOT-1` | `HOLD` · `COMPLETE` · `readCount: 4` |
| `LOT-6` | Clean batch (`LOT-6 → LOT-5`) | `No hold found in declared lots` | `NO_HOLD_FOUND` · `COMPLETE` · `readCount: 2` |
| `LOT-7` | Hold + missing input (`LOT-999`) | `Provisional hold evidence` (`Partial coverage`, `LOT-999` hidden) | `HOLD` · `PARTIAL` · `reasons: ["UNAVAILABLE"]` |
| `LOT-8` | Cycle (`LOT-8 ↔ LOT-9`) | Engine + MCP verified | `UNKNOWN` · `PARTIAL` · `reasons: ["CYCLE"]` |
| `LOT-10` | Missing `lt-n-1` count label | Engine + MCP verified | `UNKNOWN` · `PARTIAL` · `reasons: ["INVALID_RECORD"]` |

### Jira Issue Panel (`LOT-4` Diamond Hold)
![LotTrace Jira Panel on LOT-4](docs/images/01-jira-panel-LOT-4-hold.png)

### Rovo Studio MCP Debug Trace (`trace-lot` on `LOT-4`)
![Rovo MCP Debug Response on LOT-4](docs/images/02-rovo-mcp-debug-LOT-4.png)

### Rovo MCP Combined Hold + Missing Input (`LOT-7`)
![Rovo MCP Partial Hold on LOT-7](docs/images/03-rovo-mcp-partial-hold-LOT-7.png)

---

## Local Development & Verification

```bash
npm ci
npm run typecheck
npm test
forge lint
```

All 17 automated tests in [`test/engine.test.cjs`](./test/engine.test.cjs) exercise both handlers (`panel` and `trace`) over simulated Jira transport, including concurrent label mutations, mid-flight permission revocation (`403`/`404`/`401`), latency-independent deterministic shortest paths, cycles, and malformed inputs.

---

## Documentation

- [Open-source Agent Skill (`SKILL.md`)](./SKILL.md)
- [Technical Brief (English)](./docs/LotTrace-technical-brief.md)
- [Arquitectura Técnica (Español)](./docs/LotTrace-arquitectura.md)
- [Live Verification Report](./docs/verification-report.md)
- [Privacy Policy](./PRIVACY.md) · [Terms of Service](./TERMS.md) · [MIT License](./LICENSE)

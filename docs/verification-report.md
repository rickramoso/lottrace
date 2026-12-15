# LotTrace · Live Forge & Rovo MCP Verification Report

- **Date (UTC):** 2026-12-15
- **Forge Environment:** `development` (`v2.2.0`, eligible for **Runs on Atlassian**)
- **Installed Site:** `one-atlas-cdqh.atlassian.net` (Jira project `LOT` — *LotTrace Demo*)
- **App Modules Verified Live:**
  - `jira:issuePanel` (`lottrace-panel`, UI Kit native, `asUser` read-only scope `read:jira-work`)
  - `rovo:mcp` (`lottrace-mcp` exposing `action: trace-lot` with `app.rovo` metadata)

## Local Quality Gates

- `npm run typecheck` (`tsc --noEmit`): **PASS (0 errors)**
- `npm test`: **PASS (17/17 tests)**
- `forge lint --non-interactive`: **PASS (0 issues)**
- Live UI console: removed deprecated `@forge/react` `Strong` component and fixed path-arrow alignment in `src/ui/IssuePanel.tsx`.

## Live End-to-End Verification Matrix (`one-atlas-cdqh.atlassian.net`)

| Jira Issue | Scenario | Jira Panel (`lottrace-panel`) | Rovo MCP (`trace-lot`) |
|---|---|---|---|
| `LOT-4` | Diamond graph (`LOT-4 -> LOT-2, LOT-3 -> LOT-1 [lt-hold]`) | `Quality hold found` · `1 held · 4 readable · All declared inputs checked` · `LOT-4 → LOT-2 → LOT-1` | `status: HOLD`, `coverage: COMPLETE`, `readCount: 4`, `holdCount: 1`, `paths: [["LOT-4","LOT-2","LOT-1"]]`, `reasons: []` |
| `LOT-6` | Clean lot (`LOT-6 -> LOT-5 [lt-ok, lt-root]`) | `No hold found in declared lots` · `0 held · 2 readable · All declared inputs checked` | `status: NO_HOLD_FOUND`, `coverage: COMPLETE`, `readCount: 2`, `holdCount: 0`, `reasons: []` |
| `LOT-7` | Combined Hold + Missing input (`LOT-2` + missing `LOT-999`) | `Provisional hold evidence` · `1 held · 3 readable · Partial coverage` · `A record is unavailable` (never leaks `LOT-999`) | `status: HOLD`, `coverage: PARTIAL`, `readCount: 3`, `holdCount: 1`, `paths: [["LOT-7","LOT-2","LOT-1"]]`, `reasons: ["UNAVAILABLE"]` |
| `LOT-8` | Cycle (`LOT-8 <-> LOT-9`) | Verified via engine & Rovo MCP | `status: UNKNOWN`, `coverage: PARTIAL`, `readCount: 2`, `holdCount: 0`, `reasons: ["CYCLE"]` |
| `LOT-10` | Missing input count label (`lt-from-LOT-5` without `lt-n-1`) | Verified via engine & Rovo MCP | `status: UNKNOWN`, `coverage: PARTIAL`, `readCount: 2`, `holdCount: 0`, `reasons: ["INVALID_RECORD"]` |

## Pending Before Final Codegeist 2026 Submission

1. Deploy to `production` and enable **Sharing / External installation link** in Forge Developer Console so Codegeist judges can install LotTrace in their test Jira site.
2. Publish the Rovo Agent or include a clean setup guide + open-source `SKILL.md` / repo for judges.
3. Record the <5 min demo video and prepare the Devpost submission entry.

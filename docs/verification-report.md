# LotTrace production verification report

- Date (UTC): 2026-12-15
- Forge environment: `production` (`v2.0.0`, eligible for Runs on Atlassian, external sharing enabled)
- Installed site: `one-atlas-cdqh.atlassian.net` (Jira project `LOT`, only `production` installed)
- Verified modules: `jira:issuePanel` (`lottrace-panel`, UI Kit) and `rovo:mcp` (`lottrace-mcp` exposing `trace-lot` with `app.rovo` metadata)

## Local quality checks

- `npm run typecheck` (`tsc --noEmit`): 0 errors.
- `npm test`: 17 of 17 tests pass across both `panel` and `trace` handlers.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `forge lint --non-interactive`: 0 issues.
- Browser console in Jira production: 0 deprecated UI Kit warnings after replacing `Strong` with bold `Text` in `src/ui/IssuePanel.tsx`.

## Live production matrix (`one-atlas-cdqh.atlassian.net`)

| Jira issue | Scenario | Jira panel (`lottrace-panel`) | Rovo MCP (`trace-lot`) |
|---|---|---|---|
| `LOT-4` | Diamond graph where `LOT-4` uses `LOT-2` and `LOT-3`, both using held `LOT-1` | Quality hold found; 1 held, 4 readable, all declared inputs checked; path `LOT-4 -> LOT-2 -> LOT-1` | `status: HOLD`, `coverage: COMPLETE`, `readCount: 4`, `holdCount: 1`, `paths: [["LOT-4","LOT-2","LOT-1"]]`, `reasons: []` |
| `LOT-6` | Clean chain from `LOT-6` to `LOT-5` (`lt-ok`, `lt-root`) | No hold found in declared lots; 0 held, 2 readable, all declared inputs checked | `status: NO_HOLD_FOUND`, `coverage: COMPLETE`, `readCount: 2`, `holdCount: 0`, `reasons: []` |
| `LOT-7` | Held branch via `LOT-2` combined with missing `LOT-999` | Provisional hold evidence; 1 held, 3 readable, partial coverage; `LOT-999` omitted from graph | `status: HOLD`, `coverage: PARTIAL`, `readCount: 3`, `holdCount: 1`, `paths: [["LOT-7","LOT-2","LOT-1"]]`, `reasons: ["UNAVAILABLE"]` |
| `LOT-8` | Cycle between `LOT-8` and `LOT-9` | Review incomplete; cycle warning shown | `status: UNKNOWN`, `coverage: PARTIAL`, `readCount: 2`, `holdCount: 0`, `reasons: ["CYCLE"]` |
| `LOT-10` | Missing `lt-n-1` count label on `LOT-10` | Review incomplete; check labels badge and inline setup guide shown | `status: UNKNOWN`, `coverage: PARTIAL`, `readCount: 2`, `holdCount: 0`, `reasons: ["INVALID_RECORD"]` |

## Scope of live vs. simulated checks

Live production tests verified diamond holds, clean chains, missing inputs with simultaneous holds, cycles, malformed labels, and Rovo Studio MCP invocation (`trace-lot` debug trace). Mid-flight permission revocation with a second Jira account (`401`, `403`, `404`, and moved issue keys) is verified by automated contract tests in `test/engine.test.cjs` and has not been exercised with a second live Jira account.

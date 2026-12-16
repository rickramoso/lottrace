# LotTrace production verification report

- Date (UTC): 2026-12-16
- Forge environment: `production` (`v2.2.0`, eligible for Runs on Atlassian, external sharing enabled)
- Installed sites: `one-atlas-cdqh.atlassian.net` (`LOT`) and `lottrace-qa-3110.atlassian.net` (`LQA`)
- Verified modules: `jira:issuePanel` (`lottrace-panel`, UI Kit), `jira:projectPage` (`lottrace-board`, full-screen UI Kit), and `rovo:mcp` (`lottrace-mcp` exposing `trace-lot` and `trace-impact`)

## Local quality checks

- `npm run typecheck` (`tsc --noEmit`): 0 errors.
- `npm test`: 24 of 24 test suites pass across `jira:issuePanel`, `jira:projectPage`, `trace-lot`, and `trace-impact`, including a 500-DAG property test verifying upstream/downstream recall duality.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `forge lint --non-interactive`: 0 issues.
- Browser console in Jira production: 0 Forge XCSS or deprecated UI Kit warnings.

## Live production matrix (`one-atlas-cdqh.atlassian.net` & `lottrace-qa-3110.atlassian.net`)

| Surface | Scenario | Verified live production result |
|---|---|---|
| `jira:issuePanel` (`LOT-4`) | Diamond graph with held `LOT-1` | Quality hold found; 1 held, 4 readable, complete coverage; path `LOT-4 -> LOT-2 -> LOT-1` |
| `jira:issuePanel` (`LOT-6`) | Clean chain from `LOT-6` to `LOT-5` | No hold found in declared lots; 0 held, 2 readable, complete coverage |
| `jira:issuePanel` (`LOT-7`) | Held `LOT-1` + missing `LOT-999` | Provisional hold evidence; 1 held, 3 readable, partial coverage; `LOT-999` omitted |
| `jira:issuePanel` (`LOT-8`, `LOT-10`) | Cycle (`LOT-8 <-> LOT-9`) and malformed labels (`LOT-10`) | Review incomplete; cycle warning / inline setup guide shown |
| `jira:projectPage` (`LOT`) | Full-screen Quality & Recall Board (`Recall & Impact`, `Batch Ledger`, `Label Builder`) | 10 lots scanned (`1 Hold`, `4 Impacted`, `4 Partial`); `LOT-1` recall lists 4 affected downstream lots (`LOT-2`, `LOT-3`, `LOT-4`, `LOT-7`) with `Complete project scan`; Label Builder outputs validated canonical labels |
| `jira:projectPage` (`LQA`, 2nd independent site) | Installed from public Forge link on `lottrace-qa-3110.atlassian.net` | 5 lots scanned (`1 Hold`, `4 Impacted`, `1 Partial`); `LQA-1` recall lists `LQA-2`, `LQA-3`, `LQA-4`, `LQA-5` with zero code changes |
| `rovo:mcp` (`trace-lot`) | Live Rovo Studio check on `LOT-7` | `status: "HOLD"`, `coverage: "PARTIAL"`, `readCount: 3`, `holdCount: 1`, `paths: [["LOT-7","LOT-2","LOT-1"]]`, `reasons: ["UNAVAILABLE"]` |
| `rovo:mcp` (`trace-impact`) | Live Rovo Studio recall check on `LOT-1` | `sourceKey: "LOT-1"`, `sourceStatus: "HOLD"`, `coverage: "COMPLETE"`, `scannedCount: 10`, `affectedCount: 4` (`LOT-2`, `LOT-3`, `LOT-4`, `LOT-7`) |

## Scope of live vs. simulated checks

Live production checks verified the issue panel, full-screen project board, downstream recall analysis, label builder, independent second-site installation, and both Rovo MCP tools (`trace-lot` and `trace-impact`). Mid-flight permission revocation with a second Jira account (`401`, `403`, `404`, moved or disappeared issue keys) and 500-DAG recall duality are verified by automated contract and property tests in `test/engine.test.cjs` and `test/project-impact.test.cjs`.

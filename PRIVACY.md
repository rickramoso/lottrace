# LotTrace privacy policy

Effective date: December 15, 2026

LotTrace is an Atlassian Forge app for manufacturing lot traceability in Jira Cloud.

## 1. Runs on Atlassian with no external egress

LotTrace executes inside Atlassian's Forge runtime and is eligible for Runs on Atlassian. The app makes no external network calls, uses no third-party servers, and sends no analytics or telemetry.

## 2. No data storage

LotTrace does not store, cache, or persist Jira issues, labels, user profiles, or personal data in Forge Storage, external databases, or log files. Each check reads only the `labels` and `updated` fields of Jira issues in memory and discards them when the response returns.

## 3. User-scoped read-only access

Every Jira REST API call runs with `api.asUser().requestJira(...)` under the single scope `read:jira-work`. LotTrace never writes to Jira and strips inaccessible or unauthorized issue keys from its output.

## 4. Contact

For questions or privacy requests, open an issue at [github.com/rickramoso/lottrace/issues](https://github.com/rickramoso/lottrace/issues).

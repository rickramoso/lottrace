# Privacy Policy — LotTrace

**Effective date:** December 15, 2026

LotTrace is an Atlassian Forge application designed for manufacturing quality traceability inside Jira Cloud.

## 1. Runs on Atlassian (Zero External Egress)
- LotTrace runs exclusively inside Atlassian's Forge runtime (`Runs on Atlassian` eligible).
- LotTrace defines **no external network egress**, **no third-party servers**, and **no analytics or telemetry beacons**.

## 2. Zero Data Storage
- LotTrace does **not** store, cache, or persist Jira issues, labels, user profiles, or personal data in Forge Storage, external databases, or logs.
- Every inspection reads only the `labels` and `updated` timestamp fields of Jira issues on demand in memory and discards them when the response returns.

## 3. Strict User-Scoped Access (`asUser`)
- All Jira REST API calls execute with `api.asUser().requestJira(...)` under the single read-only scope `read:jira-work`.
- LotTrace never writes to Jira and never exposes keys of inaccessible or unauthorized issues.

## 4. Contact
Questions or privacy requests: open an issue at [github.com/rickramoso/lottrace/issues](https://github.com/rickramoso/lottrace/issues).

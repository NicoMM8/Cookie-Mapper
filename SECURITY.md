# Security Policy

## Supported Versions

Only the current major version is supported for security updates.

| Version | Supported          |
| ------- | ------------------ |
| v2.0.x  | :white_check_mark: |

## Reporting a Vulnerability

As this is a forensic investigative tool dealing with privacy telemetry (HAR captures, Neo4j graph data, TCString payloads, and generated HTML reports), any vulnerability that could allow Remote Code Execution (RCE), Cross-Site Scripting (XSS), path traversal, or sensitive data exposure is treated as high priority.

Please do **NOT** open a public issue for security vulnerabilities.
Report it privately to the maintainer: nicomumi@gmail.com

We aim to acknowledge receipt within 48 hours and prioritize a fix and advisory.

### Scope & Mitigations Implemented in v2.0
- **Credentials & Network Exposure:** `docker-compose.yml` requires `NEO4J_PASSWORD` from `.env` and binds ports exclusively to `127.0.0.1`.
- **Path Traversal:** Evidence (`.har`, `.json`) and RGPD letters pass through `sanitizeFilename()` and `safePathJoin()`.
- **Stored XSS in Dashboard:** All external values interpolated into HTML or `<script>` blocks pass through `escapeHtml()` and `safeJsonForScript()`.
- **Forged TCStrings:** Malformed payloads fail decoding inside `graph-builder.js` and are propagated (never counted as successful captures).
- **Sensitive Data Hygiene:** `.env`, `evidence/`, `output/`, `neo4j_data/`, and `cache/` are excluded via `.gitignore`.

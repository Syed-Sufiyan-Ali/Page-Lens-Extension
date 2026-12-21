# PageLens Operations & Security Runbook

This runbook covers deployment, key rotation, tenant isolation, privacy retention, Chrome extension allow-listing, and incident response for organizations running PageLens.

## 1. Required & Optional Environment Variables

Set these in your hosting platform's secret manager (Vercel Environment Variables or AI Studio Settings → Secrets). Never commit `.env` files and never prefix private secrets with `VITE_`.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Required for qualitative commentary and sentence rewrites. All numeric scores are computed deterministically in `server/scoring.ts`. |
| `PAGELENS_SESSION_SECRET` | Recommended (32+ random characters) for persistent HMAC-SHA256 bearer session verification across serverless instances. |
| `PAGELENS_ORG_ID` | Organization ID used for env-configured admin sign-in (default: `default`). |
| `PAGELENS_ADMIN_EMAIL` / `PAGELENS_ADMIN_PASSWORD` | Optional env-managed admin account (minimum 12 chars recommended). When unset, the first user can claim the admin account once via the UI. |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Optional PostgreSQL persistence (origin URL only, server-side only). Run `sql/schema.sql` before enabling. |
| `AUDIT_RETENTION_DAYS` | Automatic retention cutoff in days (clamped `1..3650`, defaults to `90`). |
| `TRUSTED_PROXY` | Set to `true` only behind a trusted edge proxy that overwrites client IP headers. Vercel automatically enables this when `VERCEL=1`. |
| `EXTENSION_ALLOWED_ORIGINS` | Comma-separated extra origins allowed for CORS and permitted as destinations inside the generated Chrome extension ZIP. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional distributed sliding-window rate limiter across serverless instances. |
| `PAGESPEED_API_KEY` | Optional Google PageSpeed Insights / Core Web Vitals key. |
| `SEARCH_API_KEY` / `SEARCH_PROVIDER` / `SEARCH_ENGINE_ID` | Optional web passage overlap check (Tavily, Serper, Brave, or Google CSE). |

## 2. Database Migration & Tenant Isolation (Supabase)

1. Open Supabase Dashboard → **SQL Editor**.
2. Paste and run the full contents of `sql/schema.sql`.
   - Adds `org_id` columns and indexes to `audits`, `pillar_scores`, `checks`, and `metrics_raw`.
   - Creates `org_accounts` (backend-only) and `audit_logs`.
   - Enables Row-Level Security (RLS) on every table with `auth.jwt() -> 'app_metadata' ->> 'org_id'` isolation policies.
   - Grants table and sequence privileges explicitly to `service_role`.
3. Never place `SUPABASE_SERVICE_ROLE_KEY` in client code, `VITE_*` variables, or the Chrome extension.

## 3. First-Run Admin Setup & Member Access

- If `PAGELENS_ADMIN_EMAIL` / `PAGELENS_ADMIN_PASSWORD` are set, first-run setup is locked automatically and admins sign in via **Sign In**.
- Otherwise, click **Setup Admin** in the header (or on the History tab) to claim the single initial admin account for your organization. Once claimed, `/api/auth/setup` returns HTTP `409` permanently.
- Session tokens are held strictly in JavaScript memory (`src/lib/auth.ts`) and in `chrome.storage.session` inside the Chrome extension—never `localStorage`.
- Admins can add additional org members via `POST /api/auth/register` with a valid admin Bearer token.

## 4. Privacy, Redaction & Retention Policy

- **Pre-storage & pre-provider redaction**: `server/redact.ts` scrubs API keys, bearer tokens, JWTs, password/hidden input values, email addresses, SSN-like strings, and Luhn-valid payment card numbers before HTML/text is sent to Gemini, web search APIs, or stored in Supabase/memory.
- **Anonymous isolation**: Unauthenticated demo scans on `/api/grade` and `/api/plagiarism` return results directly and are never written into any organization's database history.
- **Automatic deletion**: `purgeExpiredAudits()` runs automatically against records older than `AUDIT_RETENTION_DAYS`. Admins can trigger an immediate sweep via **Run Retention Cleanup** in the History tab (or `POST /api/retention`).
- **Audit trail**: Logins, logouts, member creation, audit creation, originality checks, and retention cleanups are logged to `audit_logs` per organization.

## 5. Chrome Extension Allow-List Deployment

- Manifest V3 uses `activeTab` and `optional_host_permissions` instead of broad `<all_urls>`.
- Every generated ZIP embeds an explicit `ALLOWED_API_ORIGINS` set built from the host origin and `EXTENSION_ALLOWED_ORIGINS`.
- The consent dialog displays the exact destination server origin before any redacted snapshot leaves the browser.

## 6. Key Rotation & Incident Response

1. **Suspected key exposure** (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SEARCH_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`):
   - Revoke the exposed key immediately in the provider console.
   - Generate a new key and update the hosting secret manager.
   - Redeploy / restart the server so running instances pick up the new secret.
2. **Compromised session secret or account**:
   - Rotate `PAGELENS_SESSION_SECRET` (invalidates all active local bearer tokens immediately).
   - Rotate `PAGELENS_ADMIN_PASSWORD` if env-managed.
   - Review `GET /api/audit-log` (or the **Audit Log** tab inside History) for unexpected actions.
3. **Database permission errors (`42501`)**:
   - Re-run the `GRANT` block at the bottom of `sql/schema.sql` in the Supabase SQL Editor.
4. **Rate-limit abuse**:
   - Confirm `TRUSTED_PROXY` is only `true` behind a proxy that overwrites forwarded IP headers.
   - Connect Upstash Redis so rate limits are enforced globally across serverless replicas.

## 7. Pre-Release Verification Checklist

- [ ] `npm run lint` exits `0`.
- [ ] `npm run build` exits `0`.
- [ ] `npm test` exits `0` (includes `tests/securityHardening.test.ts` and `tests/referenceUrls.test.ts`).
- [ ] `bun audit` reviewed with no unresolved critical advisories.
- [ ] `GET /api/history` and `GET /api/trends?url=https://example.com` return HTTP `401` without an `Authorization: Bearer` token.
- [ ] API responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and strict API `Content-Security-Policy`.

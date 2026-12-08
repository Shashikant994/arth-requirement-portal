# Arth Info Solutions — Project discovery portal

A responsive five-step brief with optional Gemini-assisted follow-up questions and **one Submit action** on the final screen. All submitted fields, every question round, suggested choices and answers are emailed only to **support.arthinfo@gmail.com**. No client confirmation email, CC, BCC, WhatsApp sharing, print, copy or reset actions.

## Selected free deployment

**GitHub Pages + Google Apps Script**, with optional Gemini free-tier questions. Follow **[LAUNCH.md](LAUNCH.md)** for the one-time Google-account setup. No paid hosting, persistent disk, SMTP credential or Gmail App Password is required for this route. It uses MailApp under the support account and Script Properties/LockService for durable duplicate protection. The owner has authorized and deployed the `/exec` endpoint configured in `public/config.js`. A new deployment/account would still require its owner’s Google authorization; GitHub access alone is not sufficient.

The free backend applies global caps of 20 email attempts and 40 AI attempts per rolling 24 hours. Only predefined category/feature/integration selections reach unpaid Gemini—not client-written notes or answers. Google service quotas, free-model availability and data-use terms still apply. Hosting charges are not required, but no unlimited/free API guarantee is made. Keep Gemini billing disabled for the free-only plan.

## Current status

- The owner has supplied a deployed public Apps Script `/exec` URL, now connected in `public/config.js`. An anonymous health request returned `ok: true`, `submissions: true`, `ai: true`, and `privacyMode: "choices-only"`. Health flags alone do not prove delivery. Separately, the owner ran the diagnostic successfully with `GEMINI_MODEL=gemini-3.1-flash-lite` (HTTP 200, valid question output), generated questions in the connected preview, submitted a fictional brief, and confirmed receipt of the full details, Q&A and JSON attachment in the support inbox.
- Routine browser tests override production configuration and block outgoing Apps Script requests, including in new tabs. CI cannot send real emails or consume the owner’s Gemini quota.

- The redesigned frontend, free Apps Script backend and optional Node backend are implemented.
- The app is deliberately usable without credentials for drafting, but **does not claim to send emails or generate AI questions when services are unconfigured**.
- The owner-confirmed end-to-end acceptance test passed. Automated tests remain isolated and use stubbed providers, not real client data. Keep `GEMINI_MODEL=gemini-3.1-flash-lite` in Script Properties; changing this property does not require redeployment. Repository defaults now match this tested selection.
- Release acceptance is complete. Merging the release PR to `main` publishes through the existing GitHub Pages setup. The static frontend is rooted at `index.html` with `.nojekyll`; backend keys stay in Script Properties, never in the published files. See [LAUNCH.md](LAUNCH.md) for setup and maintenance instructions.
- The supplied conversation report has been reconciled with the newer instructions: retain all five discovery steps and export fields; use the circular अर्थ emblem, royal indigo/violet and peach/gold branding, full firm name and phone; keep **Submit only** instead of the report’s older WhatsApp/email/copy/print/reset action list.
- A single-file browser page cannot safely hold SMTP/Gemini credentials. The frontend stays rooted at `index.html`, with maintainable local assets and a separate secure backend (Apps Script for the selected free plan). Print-friendly browser styling remains, without a Print button.
- GitHub API check during this update: Pages is configured from `main` at `/`, status `built`, and the latest Pages deployment succeeded. The old duplicate-subfolder issue is already resolved. This confirms deployment status, not a live end-to-end email/Gemini test.

## Run locally

Requires **Node 22.13+** (tested on 22.22.3; its built-in SQLite API emits an experimental warning).

```sh
npm ci
cp .env.example .env
npm start
```

Open the forwarded port 3000 / local server. It binds to `0.0.0.0`. Same-origin API requests work in a hosted preview; browser code never points to localhost.

The checked-in frontend config points to the real Apps Script service, so manual local-preview interactions can generate real questions or send email. Routine tests override it and block external requests. To use only the optional local Node backend, clear `appsScriptUrl` and leave `apiBase` blank; without Node credentials that service reports unavailable. Health endpoints report configuration availability, **not** inbox delivery.

## Optional Node/SMTP configuration (not needed for the free plan)

Configure these in your hosting provider’s **secret/environment settings**, never in HTML, JavaScript, Git, screenshots or chat:

| Variable           | Purpose                                                        |
| ------------------ | -------------------------------------------------------------- |
| `GEMINI_API_KEY`   | Key for your Google Gemini project                             |
| `GEMINI_MODEL`     | Available model, defaults to `gemini-3.1-flash-lite`           |
| `SMTP_HOST`        | Mail server, e.g. `smtp.gmail.com`                             |
| `SMTP_PORT`        | `465` for implicit TLS or `587` for mandatory STARTTLS         |
| `SMTP_USER`        | Authenticated sender, preferably `support.arthinfo@gmail.com`  |
| `SMTP_PASS`        | Mail-provider SMTP credential / Gmail App Password             |
| `SMTP_FROM`        | Sender address authorized by the provider                      |
| `ALLOWED_ORIGINS`  | Comma-separated frontend origins; no paths or trailing slashes |
| `TRUST_PROXY_HOPS` | Exact number of trusted reverse proxies; default `0`           |
| `DATA_PATH`        | Private, persistent SQLite file for duplicate-send metadata    |
| `NODE_ENV`         | Set to `production` for HTTPS production hosting               |

For Gmail, enable two-step verification and create an **App Password** if available for the account. Do not use the normal account password. Keep the sender authorized for that account. Check current provider limits and the host’s outbound SMTP support. Rotate exposed credentials promptly.

The recipient is fixed in `public/model.js` and enforced by the server. Requests cannot supply a recipient, CC, BCC, envelope or custom headers. A JSON attachment accompanies the readable text email so no accepted field or earlier question round is omitted. The client gets an on-screen reference, not an email copy.

## Hosting choices

### Optional alternative: one Node host for frontend + backend

Deploy this repository to a Node host with HTTPS, outbound Gemini access, outbound SMTP and a **private persistent disk**. Use `npm ci --omit=dev` to build and `npm start` to run. Set the variables above. In `public/config.js`, clear `appsScriptUrl` and leave `apiBase: ""`.

`render.yaml` is an optional Render blueprint for a **paid starter service and persistent disk**; it is not a free hosting promise. Review cost, region, current SMTP restrictions and secrets before using it. It serves both frontend and API on the same domain. `TRUST_PROXY_HOPS=1` in that blueprint assumes one trusted proxy; adjust to your actual hosting topology.

### Keep the existing GitHub Pages link with the selected free backend

Follow [LAUNCH.md](LAUNCH.md), then set `public/config.js` → `appsScriptUrl` to the actual public `/exec` endpoint. Keep `apiBase` blank. The frontend sends a readable simple POST and checks the JSON response envelope; failed requests never produce a false success. The endpoint and ContentService redirect must be tested in a real browser before merging.

### Optional: GitHub Pages with the Node backend

GitHub Pages can host only the frontend, not SMTP or Gemini secrets. Deploy the Node backend separately, then:

1. Clear `window.ARTH_CONFIG.appsScriptUrl`, then set `window.ARTH_CONFIG.apiBase` in `public/config.js` to the backend’s actual HTTPS origin (no trailing slash).
2. On the backend, set `ALLOWED_ORIGINS=https://shashikant994.github.io`. The project path is **not** part of an origin.
3. Publish `index.html` and the entire `public/` directory to Pages, preserving their relative layout. Do not publish `.env`, database files, test artifacts or private files.
4. The frontend stays at `/arth-requirement-portal/`; API calls go to the configured backend. Until that configuration exists, submission remains unavailable with an honest message.

For the optional Node route, same-origin deployment is simpler. The selected Apps Script endpoint is a public URL in configuration, not a secret. Neither route puts an API key in the browser.

## Privacy and reliability

- No analytics, third-party fonts, client-data logging, public submission listing, public database API or admin dashboard. Devanagari font is self-hosted under its included SIL OFL license.
- Drafts auto-save to **sessionStorage for this tab** by default. Clients can explicitly check “Remember my draft on this device” to also use localStorage and resume within 7 days of their last edit. This is browser-local storage, not encrypted private storage; avoid shared devices. Expired device drafts are rejected and removed on the next page visit (not by a background deletion timer). Unchecking removes the matching persistent draft. Only one remembered device draft is kept per browser/origin. Other tabs’ distinct drafts are not deleted on uncheck or success. The old version’s unconditional persistent draft key is removed on load. Submission consent is never prechecked or restored.
- Closing the tab normally clears sessionStorage, although browser session restoration may restore it. Shared-device users should close the session after use. A successfully submitted brief is removed from both storage locations and the inactive UI; if browser settings block cleanup, the success screen asks the client to clear site data.
- Gemini is **opt-in**. In the selected free Apps Script route, only predefined choices are sent to Gemini, and the UI discloses unpaid-tier product improvement/human review. In the optional Node route, a server-side allowlist excludes contact identifiers and Q&A answers, but includes project notes that may contain personal data typed by the client. Review the applicable Google data-use/retention terms before use. Neither route can promise “no third party ever sees anything.”
- The email provider necessarily processes the email. The sole destination is the support inbox; access, forwarding rules, sent-mail retention, provider access and mailbox security remain the owner’s responsibility. Enable MFA and review mailbox forwarding.
- AI errors fall back to standard, domain-aware questions. New rounds preserve earlier questions and answers. Clients can edit earlier answers. A maximum of ten rounds limits payload size and abuse.
- Input is validated both in browser and server. The free route shares the same schemas; see LAUNCH.md for its global budgets, public-access limitations and lack of trusted Origin/IP metadata. The following Node-specific controls are not a claim about Apps Script: AI output is schema-validated and displayed with `textContent`, never interpreted as HTML. CSP, origin checks, a honeypot, payload limits and per-IP rate limits provide baseline safeguards. Public endpoints are not authentication-protected; origin checks are not a bot defense. For a high-traffic public deployment add an edge WAF/CAPTCHA and Google billing/quota alerts.
- Google keys stay server-side (Script Properties for Apps Script). In the optional Node backend, SMTP credentials also stay server-side. TLS certificate validation is not disabled. Static serving is restricted to `index.html` and `public/`.
- In the optional Node backend, SQLite stores only UUID, payload hash, reference, status and timestamp, not the brief. Records older than 30 days are purged when a new submission is reserved. Keep the disk private and persistent. Run **one Node instance** with this database; multi-instance hosting needs shared durable idempotency and rate-limit stores.
- Duplicate clicks, concurrent requests, reloads and retries reuse one ID. A confirmed accepted message is not resent. Unknown delivery outcomes (SMTP connection loss or a crash mid-send) are held for manual reconciliation rather than risking duplicates. An explicit provider rejection can be retried. Changed content under an existing reference is rejected, not silently discarded.
- SMTP acceptance is **not a guarantee of arrival in the inbox**. Success wording reflects provider acceptance. Check spam, quotas, bounces and logs on the provider side. Server logs deliberately do not include briefs or credentials.

### Reconcile an uncertain reference (optional Node backend)

Use the reference to check the support mailbox/provider first. The full UUID is the row ID after removing `ARTH-` and lowercasing. On the private database, an operator can mark a confirmed received row `sent`; only delete a row if the provider confirms it was not accepted. Do not expose this operation through a public route. Never delete metadata just to “fix” a timeout without checking delivery. A pending row after restart requires this same check.

## Tests

```sh
npm test
npx playwright install --with-deps chromium
npm run test:ui
npm audit --omit=dev
```

`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` can select a preinstalled browser. Test screenshots live in ignored `test-results/`.

Coverage includes recipient enforcement, complete transcripts, input and origin validation, consent, honeypot, PII minimization, malformed AI output, rate/payload limits, SMTP failures, concurrency and restart-safe duplicate protection; browser tests cover the full form, responsive layouts, draft restoration, safe rendering, AI history, final Submit-only actions and successful/failed submissions.

### Before sharing with real clients

- [x] Apply the supplied shared-chat report, with newer Submit-only/private-recipient instructions taking precedence.
- [ ] Approve final wording and branding.
- [x] Authorize and deploy the Apps Script Web App as the support account; set Script Properties, then connect its public `/exec` URL. No paid host is required.
- [ ] Confirm free-tier model eligibility, keep paid billing disabled, review quotas and Gemini data processing/region/age terms.
- [x] Send a fictional test brief: owner confirmed full details, Q&A and JSON attachment in **support.arthinfo@gmail.com**; automated recipient tests enforce no CC/BCC/client copy.
- [x] Test real Gemini generation in the diagnostic and browser; automated tests cover provider failure, mobile layout and submission retries.
- [ ] Confirm mailbox access, forwarding, retention and spam settings.
- [ ] Publish the frontend to the intended URL after the live acceptance test passes.

## Browser tab icon

`index.html` links the circular अर्थ favicon using project-relative paths, so it works both at the GitHub Pages project URL and in preview. SVG uses shaped glyph outlines (no external font dependency), with multi-size ICO/PNG fallbacks and a 180px Apple touch icon. Assets live in `public/icons/`. To regenerate them, use `scripts/generate-favicons.py`; its optional Python tooling is documented in the script and is not needed to run or deploy the portal. The glyphs derive from the already included Noto Sans Devanagari font under `public/fonts/OFL.txt`. Bump the icon query version if replacing these assets later, because browsers cache favicons aggressively.

# Free launch — Arth Info Solutions

**Selected setup: GitHub Pages + Google Apps Script + optional Gemini free tier.**

No separate Node server, paid disk, Render subscription, SMTP password or Gmail App Password is needed for this route. Google service quotas apply; this is a small-volume setup, not unlimited hosting. Do not enable Gemini billing for a free-only project. A free model/quota must actually be available in your Google project; otherwise the form continues with standard questions.

**Current deployment:** the owner completed Google authorization, deployed the Web App, and confirmed a real Gemini question round plus a successful test email containing the full brief, Q&A and JSON attachment. The working Script Property is `GEMINI_MODEL=gemini-3.1-flash-lite`. The existing deployment already reads that setting; no code recopy or redeployment is needed for this release. The instructions below remain the setup guide for future deployments. GitHub access alone cannot authorize Gmail/Google Cloud.

## 1. Open Apps Script in the correct account

1. Sign in to **support.arthinfo@gmail.com**.
2. Open [Google Apps Script](https://script.google.com/) and create a **New project**.
3. Name it **Arth Requirement Portal**.
4. Open this repository’s [`apps-script/Code.gs`](apps-script/Code.gs), choose **Raw**, then copy the **entire** file. It is a generated single-file bundle; do not paste `backend.js` instead.
5. Replace the default editor `Code.gs` content with that code and save.
6. In **Project Settings**, enable **Show appsscript.json manifest file in editor**. Replace its content with [`apps-script/appsscript.json`](apps-script/appsscript.json), then save.

The manifest requests permission to send mail, call an external service, and identify the deploying owner. It does **not** request permission to read the inbox or read/write Drive/Sheets. Review the code/permissions before authorizing; do not approve unrelated scopes. The backend checks that the effective owner is the support Gmail address.

## 2. Add private settings

In **Project Settings → Script Properties**, add:

| Property         | Value                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `PORTAL_ENABLED` | `true`                                                                                                                      |
| `GEMINI_API_KEY` | Your key from a Gemini project with an available free tier; paste it **here only**                                          |
| `GEMINI_MODEL`   | `gemini-3.1-flash-lite` is the code default; choose a currently available free-tier text model in your project if necessary |

No Gemini key yet? Leave `GEMINI_API_KEY` absent: email submission still works and standard follow-up questions remain available. To create a key, use [Google AI Studio](https://aistudio.google.com/). Review current availability and terms; do not attach/enable paid billing to satisfy a free-only requirement. The app cannot detect your billing-plan status from the key.

**Never put a key in this chat, Git, Code.gs, frontend config, or a public screenshot.** Only Script Properties should contain the Gemini key. Do not share the Apps Script project/editor with clients. Only the Web App endpoint needs anonymous access.

Select **authorizePortal** from the editor function menu and click **Run**. Review and authorize the requested permissions under the support account. This function checks owner access and email allowance; it does not send a test email or call Gemini.

## 3. Deploy the Web App

1. Click **Deploy → New deployment**.
2. Select type **Web app**.
3. Set **Execute as: Me** (support.arthinfo@gmail.com).
4. Set **Who has access: Anyone** (anonymous access). If account/organization policy prevents this, stop and tell the agent; do not publish a login-only endpoint as a working public service.
5. Deploy and copy the **Web app URL ending in `/exec`**, not the editor URL, a `/dev` test URL, or the one-time `script.googleusercontent.com` redirect URL.
6. Open that URL with `?action=health` appended. It should return JSON containing `"ok":true,"submissions":true`. `"ai":true` additionally means the key is configured—not that a real AI request has been tested.

**Send the agent only the public `/exec` URL. Do not send credentials.** The agent can then put it in `public/config.js` as `appsScriptUrl`, run checks and prepare publication. The URL is a public endpoint, not an API secret.

## 4. Test before the release PR is merged

With the endpoint connected in the preview:

- Fill a fictional client brief. Generate optional questions and answer them.
- Review and click Submit once. Check **support.arthinfo@gmail.com**, including spam.
- Confirm that the readable email and JSON attachment contain all fields and all question rounds/answers. No client copy, CC or BCC should be present.
- Confirm receipt to the agent—no real client records or private mailbox screenshots needed.
- Test the GitHub Pages origin and browser redirect/CORS flow. Apps Script transport uses a simple `text/plain` POST and follows the ContentService redirect; **never change it to `no-cors`**, which cannot confirm success.

The endpoint and owner-confirmed acceptance test are ready. After the release PR is merged, the existing Pages setup publishes `main` at `/`; the original URL is unchanged.

When updating Apps Script code later: replace `Code.gs`, save, then **Deploy → Manage deployments → Edit → New version → Deploy**. Keep the same deployment URL when possible. Merely saving editor code does not update the published version.

## Limits and privacy

- **Application caps:** 20 email attempts and 40 Gemini attempts per rolling 24-hour window across all visitors, plus 8 new operations per minute. Google’s own quotas can be lower or shared with other scripts. Failed attempts may consume allowance; do not clear counters to bypass it.
- The entire brief is processed transiently by Google Apps Script/MailApp for email delivery. The **sole email recipient** is the support inbox. No Sheet, Drive document, public submission list or raw-data database is created.
- **Gemini free mode sends only predefined selections:** business category, selected feature chips, integration chips and export yes/no. Free-text notes, business/contact names, phone, email and follow-up answers are excluded before the browser request and again by server validation/allowlisting.
- Google’s unpaid Gemini services may use prompts/responses for product improvement and human review. This is explained before AI consent. AI is optional; use standard questions for confidential projects. Review age, regional eligibility and API-client distribution restrictions in Google’s terms before offering AI to clients outside the intended adult business audience. For example, the fetched terms require paid services for API clients made available to users in the EEA, Switzerland or UK; do not enable free AI for those audiences.
- Script Properties retain only delivery UUID, hash, reference, status and time for up to 30 days (cleaned on subsequent submission, at most daily), plus private configuration and aggregate usage counters. They do not contain the brief. LockService makes reservation atomic; duplicate clicks and retry requests cannot automatically send twice.
- Delivery timeout/ambiguous MailApp failure leaves the reference reserved. Check the support mailbox/provider before changing an `ARTH_SUB_…` status to `sent` or deleting a confirmed unsent reservation. Do not start a fresh submission to work around an uncertain result.
- A public Apps Script endpoint does **not** expose trusted client IP/Origin headers to this handler. Global limits and honeypot checks are baseline protection, **not** authentication or robust bot defense. Abuse can exhaust the free allowance. Set `PORTAL_ENABLED=false` to pause; use a stronger edge/CAPTCHA-backed architecture for high-volume or targeted-abuse deployments.
- Requests are limited to 120 KiB (UTF-8) to leave headroom under email limits. A too-large brief is rejected without clearing the draft.
- A successful MailApp call means the mail service accepted the request, not guaranteed inbox arrival. Google authorization, public access, CORS, quotas and real delivery are still deployment acceptance checks.

## Official references

- [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas): consumer accounts currently list 100 email recipients/day, 500 KB total Script Properties and 6 minutes per execution; Google can change these limits. The application intentionally uses lower limits.
- [Web App deployment and permissions](https://developers.google.com/apps-script/guides/web).
- [ContentService redirects](https://developers.google.com/apps-script/guides/content).
- [Gemini pricing/free-tier eligibility](https://ai.google.dev/gemini-api/docs/pricing).
- [Gemini API data-use, age and regional terms](https://ai.google.dev/gemini-api/terms).

## Developer maintenance

```sh
npm ci
npm run build:apps-script
npm test
npm run test:ui
```

`Code.gs` is a checked-in deployable artifact built from `apps-script/backend.js`, the shared validation schemas, shared Gemini request builder and model helpers. Do not hand-edit it. CI rebuilds it and rejects drift. Zod’s MIT license is included alongside the generated file. The original Node/SMTP implementation remains available for local preview or an optional future host, but is **not required** for this free deployment.

## If the connected portal says “Gemini is unavailable”

Do not assume that the key is invalid, enable billing, or keep retrying. The production endpoint intentionally hides raw Google errors because they can include sensitive details.

An optional **owner-only** diagnostic is provided in [`apps-script/Diagnostics.gs`](apps-script/Diagnostics.gs). In the Apps Script editor, add a separate **Script** file named `Diagnostics`, paste that whole file, save, select **diagnoseGemini**, and run it **once**. The existing `Code.gs` and deployed Web App stay unchanged; no redeployment is needed for this editor-only check.

It exercises the deployed source’s question-generation logic with fixed predefined test choices and the normal application rate limit. It does not send email. It logs only a safe summary: HTTP code, allowlisted status/category, zero-quota indication, completion status and output-truncation indication. Only on a missing-model (404) response does it make one additional model-list lookup, returning standard Flash text-model names; model visibility is **not** a free-tier eligibility guarantee. It does not test alternative models automatically.

Share only the `ARTH_GEMINI_DIAGNOSTIC` summary, never Script Properties or the API key. Example categories distinguish `GOOGLE_QUOTA_OR_RATE_LIMIT`, `MODEL_NOT_AVAILABLE`, `KEY_OR_PROJECT_ACCESS_DENIED`, `KEY_INVALID_OR_EXPIRED` and `RESPONSE_INCOMPLETE_OR_INVALID`. Any fix should follow the observed result, not speculation. For this deployment, the owner’s first diagnostic reported HTTP 404; setting `GEMINI_MODEL=gemini-3.1-flash-lite` produced HTTP 200, valid questions and a successful browser test. Future failures still need their own diagnosis rather than assuming the same cause.

import {
  submissionSchema,
  freeQuestionsRequestSchema,
} from "../server/schema.js";
import { geminiRequest, parseGeminiResponse } from "../server/gemini-common.js";
import { briefText, recipient, freeAiContext } from "../public/model.js";

const DAY = 86400000;
const RETENTION = 30 * DAY;
const PREFIX = "ARTH_SUB_";
const LIMITS = { email: 20, ai: 40, burst: 8 };
const failure = (status, error) => ({ ok: false, status, error });

// All dependencies are injected for tests. No client brief is persisted or logged.
export function createBackend(s) {
  const locked = (fn) => {
    if (!s.lock.tryLock(5000))
      return failure(
        429,
        "The service is busy. Please wait a moment and try again.",
      );
    try {
      return fn();
    } finally {
      s.lock.releaseLock();
    }
  };
  const configured = () =>
    s.props.getProperty("PORTAL_ENABLED") === "true" &&
    s.ownerEmail().toLowerCase() === recipient;
  const decode = (value) => {
    try {
      return JSON.parse(value || "null");
    } catch {
      return null;
    }
  };
  function budget(kind) {
    const key = "ARTH_BUDGET_" + kind;
    const now = s.now();
    let entry = decode(s.props.getProperty(key));
    const period = kind === "burst" ? 60000 : DAY;
    if (!entry || now - entry.start >= period) entry = { start: now, count: 0 };
    if (entry.count >= LIMITS[kind]) return false;
    s.props.setProperty(
      key,
      JSON.stringify({ start: entry.start, count: entry.count + 1 }),
    );
    return true;
  }
  function prune() {
    const now = s.now();
    const last = Number(s.props.getProperty("ARTH_CLEANED") || 0);
    if (now - last < DAY) return;
    for (const [key, raw] of Object.entries(s.props.getProperties())) {
      if (!key.startsWith(PREFIX)) continue;
      const record = decode(raw);
      if (!record || record.created < now - RETENTION)
        s.props.deleteProperty(key);
    }
    s.props.setProperty("ARTH_CLEANED", String(now));
  }
  function submit(input) {
    const parsed = submissionSchema.safeParse(input);
    if (!parsed.success)
      return failure(
        400,
        "Please check your contact details, answers and submission consent. Nothing has been sent.",
      );
    const payload = parsed.data;
    const key = PREFIX + payload.submissionId;
    const reference = "ARTH-" + payload.submissionId.toUpperCase();
    const hash = s.digest(JSON.stringify(payload));
    const reservation = locked(() => {
      prune();
      const existing = decode(s.props.getProperty(key));
      if (existing) {
        if (existing.hash !== hash)
          return failure(
            409,
            `This reference belongs to an earlier version. Please contact ${recipient} with ${reference} before resubmitting changed details.`,
          );
        if (existing.status === "sent") return { ok: true, reference };
        return failure(
          409,
          `Delivery is still being confirmed. Please contact ${recipient} with ${reference}. Your draft has not been cleared.`,
        );
      }
      if (s.mailQuota() < 1)
        return failure(
          429,
          "Today’s email allowance is used up. Please keep your draft and try again tomorrow.",
        );
      if (!budget("burst") || !budget("email"))
        return failure(
          429,
          "The portal has reached its sending limit. Please keep your draft and try again later.",
        );
      s.props.setProperty(
        key,
        JSON.stringify({
          hash,
          reference,
          status: "sending",
          created: s.now(),
        }),
      );
      return null;
    });
    if (reservation) return reservation;
    const receivedAt = new Date(s.now()).toISOString();
    const body = `ARTH INFO SOLUTIONS — NEW PROJECT BRIEF\nReference: ${reference}\nReceived: ${receivedAt}\nSubmission consent: Yes\nAI consent at submission: ${payload.aiConsent ? "Yes" : "No"}\n\n${briefText(payload.data, payload.batches)}`;
    try {
      s.sendMail({
        to: recipient,
        subject: `New project brief · ${reference}`,
        body,
        name: "Arth Info Solutions",
        attachments: [
          s.blob(
            JSON.stringify({ reference, receivedAt, ...payload }, null, 2),
            "application/json",
            reference + ".json",
          ),
        ],
      });
      const marked = locked(() => {
        const entry = decode(s.props.getProperty(key));
        s.props.setProperty(key, JSON.stringify({ ...entry, status: "sent" }));
        return { ok: true, reference };
      });
      if (!marked.ok)
        return failure(
          409,
          `The email service accepted the brief, but its receipt is still being recorded. Contact ${recipient} with ${reference}; do not start a new submission.`,
        );
      return marked;
    } catch {
      // MailApp exceptions may be ambiguous. Keep the reservation; never resend automatically.
      locked(() => {
        const entry = decode(s.props.getProperty(key));
        s.props.setProperty(
          key,
          JSON.stringify({ ...entry, status: "uncertain" }),
        );
      });
      return failure(
        502,
        `We couldn’t confirm email delivery. Contact ${recipient} with ${reference} before trying again. Your draft is still here.`,
      );
    }
  }
  function questions(input) {
    const parsed = freeQuestionsRequestSchema.safeParse(input);
    if (!parsed.success)
      return failure(
        400,
        "Please check your project details and agree to AI processing.",
      );
    const apiKey = s.props.getProperty("GEMINI_API_KEY");
    if (!apiKey)
      return failure(
        503,
        "Personalized questions are not connected. Please use the standard questions.",
      );
    const limit = locked(() =>
      budget("burst") && budget("ai")
        ? null
        : failure(
            429,
            "The AI allowance is used up for now. Please continue with the standard questions.",
          ),
    );
    if (limit) return limit;
    const model =
      s.props.getProperty("GEMINI_MODEL") || "gemini-3.1-flash-lite";
    if (!/^[a-zA-Z0-9.-]+$/.test(model))
      return failure(
        503,
        "Personalized questions are unavailable. Please use the standard questions.",
      );
    try {
      const response = s.fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "post",
          contentType: "application/json",
          headers: { "x-goog-api-key": apiKey },
          payload: JSON.stringify(
            geminiRequest(freeAiContext(parsed.data.context)),
          ),
          muteHttpExceptions: true,
          followRedirects: false,
          validateHttpsCertificates: true,
        },
      );
      if (response.getResponseCode() !== 200)
        throw new Error("Provider unavailable");
      return {
        ok: true,
        ...parseGeminiResponse(JSON.parse(response.getContentText())),
      };
    } catch {
      return failure(
        502,
        "Gemini is unavailable right now. Your answers are safe; use the standard questions or try again later.",
      );
    }
  }
  return {
    handle(action, payload) {
      try {
        if (action === "health")
          return {
            ok: true,
            privacyMode: "choices-only",
            submissions: configured(),
            ai: configured() && !!s.props.getProperty("GEMINI_API_KEY"),
          };
        if (!configured())
          return failure(
            503,
            "The secure service is awaiting setup. Nothing has been sent.",
          );
        if (action === "submissions") return submit(payload);
        if (action === "questions") return questions(payload);
        return failure(404, "Unknown request.");
      } catch {
        return failure(
          503,
          "The secure service could not complete this request. Keep your draft and try again later.",
        );
      }
    },
  };
}

function services() {
  return {
    props: PropertiesService.getScriptProperties(),
    lock: LockService.getScriptLock(),
    now: () => Date.now(),
    ownerEmail: () => Session.getEffectiveUser().getEmail(),
    mailQuota: () => MailApp.getRemainingDailyQuota(),
    sendMail: (message) => MailApp.sendEmail(message),
    blob: (...args) => Utilities.newBlob(...args),
    fetch: (...args) => UrlFetchApp.fetch(...args),
    digest: (text) =>
      Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        text,
        Utilities.Charset.UTF_8,
      )
        .map((b) => (b & 255).toString(16).padStart(2, "0"))
        .join(""),
  };
}
function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
export function doGet(event) {
  if (event?.parameter?.action !== "health")
    return json(failure(404, "Use the project brief form to submit."));
  return json(createBackend(services()).handle("health"));
}
export function doPost(event) {
  try {
    const raw = event?.postData?.contents || "";
    // Limit by UTF-8 bytes, leaving headroom below consumer MailApp's body limit.
    if (
      !raw ||
      raw.length > 120 * 1024 ||
      Utilities.newBlob(raw).getBytes().length > 120 * 1024
    )
      return json(
        failure(
          413,
          "This brief is too large. Please shorten long notes and try again.",
        ),
      );
    const input = JSON.parse(raw);
    if (
      !input ||
      typeof input !== "object" ||
      Object.keys(input).some((k) => !["action", "payload"].includes(k)) ||
      !["submissions", "questions"].includes(input.action)
    )
      return json(
        failure(400, "Invalid request. Please use the project brief form."),
      );
    return json(createBackend(services()).handle(input.action, input.payload));
  } catch {
    return json(
      failure(
        400,
        "The request could not be processed. Keep your draft and try again.",
      ),
    );
  }
}
// Run once from the editor to authorize the owner. No email or external API call is made.
export function authorizePortal() {
  const s = services();
  if (s.ownerEmail().toLowerCase() !== recipient)
    throw new Error("Sign in and deploy as support.arthinfo@gmail.com.");
  s.mailQuota();
  return "Owner access checked. Enable PORTAL_ENABLED only after reviewing the deployment guide.";
}

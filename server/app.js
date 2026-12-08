import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { submissionSchema, questionsRequestSchema } from "./schema.js";
import { briefText, recipient } from "../public/model.js";
const root = fileURLToPath(new URL("../", import.meta.url));
export function createApp({
  store,
  sendMail,
  generateQuestions,
  env = process.env,
}) {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY_HOPS)
    app.set("trust proxy", Number(env.TRUST_PROXY_HOPS));
  const origins = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'", ...origins],
          frameAncestors: env.NODE_ENV === "production" ? ["'self'"] : null,
          upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null,
        },
      },
      frameguard:
        env.NODE_ENV === "production" ? { action: "sameorigin" } : false,
    }),
  );
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    let sameOrigin = false;
    try {
      const url = new URL(origin);
      sameOrigin =
        url.host === req.get("host") &&
        ["http:", "https:"].includes(url.protocol);
    } catch {
      /* absent or malformed */
    }
    if (origin && !sameOrigin && !origins.includes(origin))
      return res
        .status(403)
        .json({ error: "This site is not allowed to use the secure service." });
    if (origin) {
      res.set("Access-Control-Allow-Origin", origin);
      res.vary("Origin");
    }
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type");
      return res.sendStatus(204);
    }
    if (req.method === "POST" && (!origin || !req.is("application/json")))
      return res
        .status(403)
        .json({ error: "Please submit using the project form." });
    next();
  });
  const limit = (max) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: max,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: "Too many requests. Please wait 15 minutes before trying again.",
      },
    });
  app.use("/api", limit(100));
  app.use("/api", express.json({ limit: "256kb" }));
  const emailReady = () => !!sendMail;
  app.get("/api/health", (req, res) =>
    res.json({ submissions: emailReady(), ai: !!generateQuestions }),
  );
  app.post("/api/questions", limit(10), async (req, res) => {
    const parsed = questionsRequestSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          error: "Please check the project details and agree to AI processing.",
        });
    if (!generateQuestions)
      return res
        .status(503)
        .json({
          error:
            "Personalized questions are not connected yet. Please continue with the standard questions.",
        });
    try {
      res.json(await generateQuestions(parsed.data.context));
    } catch {
      res
        .status(502)
        .json({
          error:
            "Gemini is unavailable right now. Your answers are safe; use the standard questions or try again later.",
        });
    }
  });
  app.post("/api/submissions", limit(5), async (req, res) => {
    const parsed = submissionSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          error:
            "Please check your contact details, follow-up questions and submission consent. Nothing has been sent.",
        });
    if (!emailReady())
      return res
        .status(503)
        .json({
          error:
            "The secure email service is not connected yet. Nothing has been sent. Please keep your draft and try again later.",
        });
    const payload = parsed.data;
    const hash = createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
    const existing = store.get(payload.submissionId);
    if (existing) {
      if (existing.hash !== hash)
        return res
          .status(409)
          .json({
            error: `This reference belongs to an earlier submission. Contact support.arthinfo@gmail.com with ${existing.reference} before changing and resubmitting it.`,
          });
      if (existing.status === "sent")
        return res.json({ reference: existing.reference });
      return res
        .status(409)
        .json({
          error: `Delivery is still being confirmed. To avoid a duplicate, please wait or contact support.arthinfo@gmail.com with reference ${existing.reference}. Your draft has not been cleared.`,
        });
    }
    const reference = "ARTH-" + payload.submissionId.toUpperCase();
    store.reserve(payload.submissionId, hash, reference);
    const receivedAt = new Date().toISOString();
    const text = `ARTH INFO SOLUTIONS — NEW PROJECT BRIEF\nReference: ${reference}\nReceived: ${receivedAt}\nSubmission consent: Yes\nAI consent at submission: ${payload.aiConsent ? "Yes" : "No"}\n\n${briefText(payload.data, payload.batches)}`;
    try {
      // Recipient is server-owned. Client input never sets to, cc, bcc, envelope or headers.
      const info = await sendMail({
        from: {
          name: "Arth Project Brief",
          address: env.SMTP_FROM || env.SMTP_USER,
        },
        to: recipient,
        envelope: { from: env.SMTP_FROM || env.SMTP_USER, to: [recipient] },
        subject: `New project brief · ${reference}`,
        messageId: `<${payload.submissionId}@arth-brief.local>`,
        text,
        attachments: [
          {
            filename: `${reference}.json`,
            content: JSON.stringify(
              { reference, receivedAt, ...payload },
              null,
              2,
            ),
            contentType: "application/json",
          },
        ],
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      if (
        !info.accepted?.some(
          (address) => String(address).toLowerCase() === recipient,
        )
      ) {
        store.release(payload.submissionId);
        return res
          .status(502)
          .json({
            error:
              "The email provider did not accept your brief. Nothing is confirmed; please try again later.",
          });
      }
      store.sent(payload.submissionId);
      res.json({ reference });
    } catch (error) {
      // Explicit rejection before DATA is safe to retry. A connection drop during/after DATA is ambiguous.
      if (
        ["EAUTH", "ECONNECTION", "EDNS"].includes(error.code) ||
        (Number(error.responseCode) >= 400 && Number(error.responseCode) <= 599)
      ) {
        store.release(payload.submissionId);
        return res
          .status(502)
          .json({
            error:
              "We couldn’t send your brief. Please try again later; your draft has not been cleared.",
          });
      }
      store.uncertain(payload.submissionId);
      return res
        .status(502)
        .json({
          error: `We couldn’t confirm email delivery. Please contact support.arthinfo@gmail.com with reference ${reference} before submitting again. Your draft is still here.`,
        });
    }
  });
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
  app.use(
    "/public",
    express.static(resolve(root, "public"), { dotfiles: "deny", index: false }),
  );
  app.get(["/", "/index.html"], (req, res) =>
    res.sendFile(resolve(root, "index.html")),
  );
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res
      .status(
        error.type === "entity.too.large"
          ? 413
          : error.type === "entity.parse.failed"
            ? 400
            : 500,
      )
      .json({
        error:
          error.type === "entity.too.large"
            ? "This brief is too large. Please shorten long notes and try again."
            : "The request could not be processed. Please try again later.",
      });
  });
  return app;
}

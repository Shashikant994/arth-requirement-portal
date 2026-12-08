import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { createStore } from "../server/store.js";
import { generateQuestions } from "../server/gemini.js";
import {
  defaults,
  aiContext,
  fallbackQuestions,
  recipient,
} from "../public/model.js";
function payload() {
  return {
    submissionId: randomUUID(),
    data: {
      ...structuredClone(defaults),
      orgName: "Test School",
      contactPerson: "Priya",
      phone: "+91 9876543210",
      email: "priya@example.com",
      domain: "School & Institute Management",
      businessSummary: "Fees in spreadsheets",
    },
    batches: [
      {
        id: randomUUID(),
        source: "gemini",
        createdAt: new Date().toISOString(),
        questions: [
          {
            id: randomUUID(),
            question: "How do fee approvals work?",
            options: ["Principal", "Finance team"],
            answer: "Finance team approves refunds.",
          },
        ],
      },
    ],
    consent: true,
    aiConsent: true,
    website: "",
  };
}
function setup(t, opts = {}) {
  const store = createStore(":memory:");
  t.after(() => store.close());
  const messages = [];
  const app = createApp({
    store,
    env: {
      SMTP_USER: recipient,
      ALLOWED_ORIGINS: "https://shashikant994.github.io",
    },
    sendMail: async (mail) => {
      messages.push(mail);
      return { accepted: [recipient] };
    },
    generateQuestions: async () => ({
      questions: fallbackQuestions(payload().data),
    }),
    ...opts,
  });
  const post = (path, data) =>
    request(app)
      .post("/api/" + path)
      .set("Origin", "https://shashikant994.github.io")
      .send(data);
  return { app, post, messages, store };
}
test("accepts a complete brief; fixed envelope, no cc/bcc, full questions and answers", async (t) => {
  const { post, messages } = setup(t);
  const p = payload();
  const res = await post("submissions", p);
  assert.equal(res.status, 200);
  assert.match(res.body.reference, /^ARTH-/);
  assert.equal(messages.length, 1);
  const mail = messages[0];
  assert.equal(mail.to, recipient);
  assert.deepEqual(mail.envelope.to, [recipient]);
  assert.equal(mail.cc, undefined);
  assert.equal(mail.bcc, undefined);
  assert.match(mail.text, /How do fee approvals work\?/);
  assert.match(mail.text, /Finance team approves refunds/);
  assert.deepEqual(JSON.parse(mail.attachments[0].content).data, p.data);
});
test("recipient/header injection and extra fields are rejected", async (t) => {
  const { post, messages } = setup(t);
  assert.equal(
    (await post("submissions", { ...payload(), to: "other@example.com" }))
      .status,
    400,
  );
  const p = payload();
  p.data.email = "a@example.com\r\nBcc: other@example.com";
  assert.equal((await post("submissions", p)).status, 400);
  assert.equal(messages.length, 0);
});
test("requires valid contact data, consent and an empty honeypot", async (t) => {
  const { post } = setup(t);
  for (const patch of [
    { consent: false },
    { website: "spam" },
    { batches: [] },
  ])
    assert.equal(
      (await post("submissions", { ...payload(), ...patch })).status,
      400,
    );
  const p = payload();
  p.data.phone = "12";
  assert.equal((await post("submissions", p)).status, 400);
});
test("idempotent duplicate submissions send only once", async (t) => {
  const { post, messages } = setup(t);
  const p = payload();
  const first = await post("submissions", p),
    second = await post("submissions", p);
  assert.equal(first.status, 200);
  assert.deepEqual(second.body, first.body);
  assert.equal(messages.length, 1);
});
test("concurrent requests cannot send twice", async (t) => {
  let count = 0,
    finish;
  const { post } = setup(t, {
    sendMail: async () => {
      count++;
      await new Promise((resolve) => (finish = resolve));
      return { accepted: [recipient] };
    },
  });
  const p = payload();
  const first = post("submissions", p).then((r) => r);
  await new Promise((resolve) => {
    const tick = () => (finish ? resolve() : setImmediate(tick));
    tick();
  });
  const second = await post("submissions", p);
  assert.equal(second.status, 409);
  finish();
  assert.equal((await first).status, 200);
  assert.equal(count, 1);
});
test("known SMTP rejection leaves draft retryable", async (t) => {
  let count = 0;
  const { post } = setup(t, {
    sendMail: async () => {
      if (++count === 1)
        throw Object.assign(new Error("private provider error"), {
          code: "EAUTH",
        });
      return { accepted: [recipient] };
    },
  });
  const p = payload();
  const fail = await post("submissions", p);
  assert.equal(fail.status, 502);
  assert.doesNotMatch(fail.text, /private provider/);
  assert.equal((await post("submissions", p)).status, 200);
});
test("ambiguous SMTP timeouts do not risk duplicate email", async (t) => {
  let count = 0;
  const { post } = setup(t, {
    sendMail: async () => {
      count++;
      throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
    },
  });
  const p = payload();
  assert.equal((await post("submissions", p)).status, 502);
  assert.equal((await post("submissions", p)).status, 409);
  assert.equal(count, 1);
});
test("provider rejection cannot appear as success", async (t) => {
  const { post } = setup(t, { sendMail: async () => ({ accepted: [] }) });
  assert.equal((await post("submissions", payload())).status, 502);
});
test("unconfigured services clearly report unavailable", async (t) => {
  const { app, post } = setup(t, { sendMail: null, generateQuestions: null });
  assert.deepEqual((await request(app).get("/api/health")).body, {
    submissions: false,
    ai: false,
  });
  assert.equal((await post("submissions", payload())).status, 503);
  assert.equal(
    (
      await post("questions", {
        context: aiContext(payload().data),
        consent: true,
      })
    ).status,
    503,
  );
});
test("AI receives project context only; unknown PII is rejected", async (t) => {
  let received;
  const { post } = setup(t, {
    generateQuestions: async (context) => {
      received = context;
      return { questions: [] };
    },
  });
  const context = aiContext(payload().data);
  assert.equal(
    (await post("questions", { context, consent: true })).status,
    200,
  );
  for (const key of ["orgName", "contactPerson", "phone", "email"])
    assert.equal(key in received, false);
  assert.equal(
    (
      await post("questions", {
        context: { ...context, email: "private@example.com" },
        consent: true,
      })
    ).status,
    400,
  );
  assert.equal(
    (await post("questions", { context, consent: false })).status,
    400,
  );
});
test("AI provider failure is safely reported without leaking credentials", async (t) => {
  const { post } = setup(t, {
    generateQuestions: async () => {
      throw new Error("SECRET_KEY");
    },
  });
  const res = await post("questions", {
    context: aiContext(payload().data),
    consent: true,
  });
  assert.equal(res.status, 502);
  assert.doesNotMatch(res.text, /SECRET_KEY/);
});
test("Gemini uses a server header, structured response and no personal contact fields", async () => {
  let sent;
  const result = await generateQuestions(
    aiContext(payload().data),
    { GEMINI_API_KEY: "test-secret" },
    async (url, options) => {
      sent = { url, ...options };
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      questions: fallbackQuestions(payload().data),
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    },
  );
  assert.equal(result.questions.length, 3);
  assert.doesNotMatch(sent.url, /test-secret/);
  assert.equal(sent.headers["x-goog-api-key"], "test-secret");
  assert.doesNotMatch(sent.body, /priya@example.com/);
  assert.equal(
    JSON.parse(sent.body).generationConfig.responseMimeType,
    "application/json",
  );
});
test("malformed Gemini output is rejected", async () => {
  await assert.rejects(
    generateQuestions({}, { GEMINI_API_KEY: "test" }, async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: '{"questions": [{"question": "bad"}]}' }],
            },
          },
        ],
      }),
    })),
  );
});
test("cross-origin protection, preflight and malformed JSON", async (t) => {
  const { app } = setup(t);
  assert.equal(
    (
      await request(app)
        .post("/api/submissions")
        .set("Origin", "https://evil.example")
        .send(payload())
    ).status,
    403,
  );
  assert.equal(
    (await request(app).post("/api/submissions").send(payload())).status,
    403,
  );
  const pre = await request(app)
    .options("/api/submissions")
    .set("Origin", "https://shashikant994.github.io");
  assert.equal(pre.status, 204);
  assert.equal(
    pre.headers["access-control-allow-origin"],
    "https://shashikant994.github.io",
  );
  assert.equal(
    (
      await request(app)
        .post("/api/submissions")
        .set("Origin", "https://shashikant994.github.io")
        .set("Content-Type", "application/json")
        .send("{bad")
    ).status,
    400,
  );
});
test("oversized requests and request floods are limited", async (t) => {
  const { app, post } = setup(t);
  const res = await request(app)
    .post("/api/submissions")
    .set("Origin", "https://shashikant994.github.io")
    .send({ large: "a".repeat(270000) });
  assert.equal(res.status, 413);
  for (let i = 0; i < 5; i++) await post("submissions", {});
  assert.equal((await post("submissions", payload())).status, 429);
});
test("source, secret files and database are not public", async (t) => {
  const { app } = setup(t);
  for (const path of [
    "/.env",
    "/server/index.js",
    "/.data/submissions.sqlite",
    "/.git/config",
    "/package.json",
  ])
    assert.equal((await request(app).get(path)).status, 404);
  const page = await request(app).get("/");
  assert.equal(page.status, 200);
  assert.match(page.headers["content-security-policy"], /script-src 'self'/);
});
test("idempotency metadata survives a restart and contains no client data", () => {
  const dir = mkdtempSync(join(tmpdir(), "arth-test-")),
    path = join(dir, "metadata.sqlite");
  const id = randomUUID();
  let store = createStore(path);
  store.reserve(id, "hash", "ARTH-TEST");
  store.sent(id);
  store.close();
  store = createStore(path);
  assert.equal(store.get(id).status, "sent");
  assert.deepEqual(Object.keys(store.get(id)), [
    "id",
    "hash",
    "reference",
    "status",
    "created",
  ]);
  store.close();
  rmSync(dir, { recursive: true });
});
test("standard questions are relevant to school and web/app clients", () => {
  assert.match(
    fallbackQuestions({
      ...defaults,
      domain: "School & Institute Management",
    })[1].question,
    /school/,
  );
  assert.match(
    fallbackQuestions({ ...defaults, domain: "Web / Mobile App" })[1].question,
    /app/,
  );
  assert.doesNotMatch(
    JSON.stringify(
      fallbackQuestions({
        ...defaults,
        domain: "School & Institute Management",
      }),
    ),
    /customs|export invoices/i,
  );
});
test("changed content with a sent reference is not silently discarded", async (t) => {
  const { post, messages } = setup(t);
  const p = payload();
  assert.equal((await post("submissions", p)).status, 200);
  p.data.businessSummary = "This is a different project scope.";
  assert.equal((await post("submissions", p)).status, 409);
  assert.equal(messages.length, 1);
});

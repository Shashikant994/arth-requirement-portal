import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createBackend } from "../apps-script/backend.js";
import {
  defaults,
  recipient,
  freeAiContext,
  fallbackQuestions,
} from "../public/model.js";
import { createApi } from "../public/api.js";
function payload() {
  return {
    submissionId: randomUUID(),
    data: {
      ...structuredClone(defaults),
      orgName: "Test exports",
      contactPerson: "Test person",
      phone: "9876543210",
      email: "test@example.com",
      domain: "Manufacturing & Export",
    },
    batches: [
      {
        id: randomUUID(),
        source: "standard",
        createdAt: new Date().toISOString(),
        questions: [
          {
            id: randomUUID(),
            question: "Who approves the shipment?",
            options: ["Manager"],
            answer: "A manager approves every shipment.",
          },
        ],
      },
    ],
    consent: true,
    aiConsent: false,
    website: "",
  };
}
function setup(overrides = {}) {
  const map = new Map([
    ["PORTAL_ENABLED", "true"],
    ["GEMINI_API_KEY", "fake-key"],
  ]);
  let clock = Date.now();
  const messages = [];
  const services = {
    props: {
      getProperty: (k) => map.get(k) || null,
      setProperty: (k, v) => map.set(k, v),
      deleteProperty: (k) => map.delete(k),
      getProperties: () => Object.fromEntries(map),
    },
    lock: { tryLock: () => true, releaseLock: () => {} },
    now: () => clock,
    ownerEmail: () => recipient,
    mailQuota: () => 100,
    sendMail: (m) => messages.push(m),
    blob: (content, type, name) => ({ content, type, name }),
    digest: (s) => createHash("sha256").update(s).digest("hex"),
    fetch: () => ({
      getResponseCode: () => 200,
      getContentText: () =>
        JSON.stringify({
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
    }),
    ...overrides,
  };
  return {
    backend: createBackend(services),
    services,
    map,
    messages,
    advance: (ms) => (clock += ms),
  };
}
test("Apps Script sends the entire brief only to the owner inbox and retains no raw client records", () => {
  const { backend, messages, map } = setup();
  const p = payload();
  const result = backend.handle("submissions", p);
  assert.equal(result.ok, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, recipient);
  assert.equal(messages[0].cc, undefined);
  assert.equal(messages[0].bcc, undefined);
  assert.match(messages[0].body, /Who approves the shipment/);
  assert.deepEqual(JSON.parse(messages[0].attachments[0].content).data, p.data);
  assert.doesNotMatch(
    JSON.stringify([...map]),
    /test@example.com|Test exports|manager approves/,
  );
});
test("Apps Script is disabled until the correct owner explicitly enables it", () => {
  const a = setup();
  a.map.delete("PORTAL_ENABLED");
  assert.equal(a.backend.handle("health").submissions, false);
  assert.equal(a.backend.handle("submissions", payload()).status, 503);
  const b = setup({ ownerEmail: () => "another@example.com" });
  assert.equal(b.backend.handle("health").submissions, false);
  assert.equal(b.backend.handle("submissions", payload()).status, 503);
});
test("Apps Script rejects recipient overrides, missing consent, bad contacts and honeypots", () => {
  const { backend, messages } = setup();
  for (const patch of [
    { to: "other@example.com" },
    { consent: false },
    { website: "bot" },
  ])
    assert.equal(
      backend.handle("submissions", { ...payload(), ...patch }).status,
      400,
    );
  const p = payload();
  p.data.phone = "bad";
  assert.equal(backend.handle("submissions", p).status, 400);
  assert.equal(messages.length, 0);
});
test("Apps Script retry survives a new handler instance without a duplicate", () => {
  const { backend, services, messages } = setup();
  const p = payload();
  const result = backend.handle("submissions", p);
  assert.deepEqual(createBackend(services).handle("submissions", p), result);
  assert.equal(messages.length, 1);
  p.data.businessSummary = "Changed scope";
  assert.equal(backend.handle("submissions", p).status, 409);
});
test("Apps Script concurrent and ambiguous sends stay reserved", () => {
  const s = setup();
  const p = payload();
  let second;
  s.services.sendMail = (m) => {
    s.messages.push(m);
    second = createBackend(s.services).handle("submissions", p);
  };
  assert.equal(s.backend.handle("submissions", p).ok, true);
  assert.equal(second.status, 409);
  assert.equal(s.messages.length, 1);
  const f = setup({
    sendMail: () => {
      throw new Error("secret provider detail");
    },
  });
  const q = payload();
  assert.equal(f.backend.handle("submissions", q).status, 502);
  assert.equal(f.backend.handle("submissions", q).status, 409);
});
test("Apps Script quota and durable daily budget prevent uncontrolled sending", () => {
  assert.equal(
    setup({ mailQuota: () => 0 }).backend.handle("submissions", payload())
      .status,
    429,
  );
  const s = setup();
  for (let i = 0; i < 20; i++) {
    s.advance(61000);
    assert.equal(s.backend.handle("submissions", payload()).ok, true);
  }
  s.advance(61000);
  assert.equal(s.backend.handle("submissions", payload()).status, 429);
  assert.equal(s.messages.length, 20);
  s.advance(86400001);
  assert.equal(s.backend.handle("submissions", payload()).ok, true);
});
test("Apps Script burst and lock protection fail safely", () => {
  const s = setup();
  for (let i = 0; i < 8; i++)
    assert.equal(s.backend.handle("submissions", payload()).ok, true);
  assert.equal(s.backend.handle("submissions", payload()).status, 429);
  assert.equal(
    setup({ lock: { tryLock: () => false } }).backend.handle(
      "submissions",
      payload(),
    ).status,
    429,
  );
});
test("Apps Script never sends free text or forged module text to unpaid Gemini", () => {
  let call;
  const s = setup();
  const original = s.services.fetch;
  s.services.fetch = (url, options) => {
    call = { url, ...options };
    return original();
  };
  const context = freeAiContext(payload().data);
  context.modules = ["GST Billing & POS", "CONFIDENTIAL client details"];
  assert.equal(
    s.backend.handle("questions", { context, consent: true }).ok,
    true,
  );
  assert.doesNotMatch(
    call.payload,
    /CONFIDENTIAL|test@example.com|Test exports/,
  );
  assert.match(call.payload, /GST Billing/);
  assert.equal(call.headers["x-goog-api-key"], "fake-key");
  assert.doesNotMatch(call.url, /fake-key/);
  assert.equal(
    s.backend.handle("questions", {
      context: { ...context, businessSummary: "Private" },
      consent: true,
    }).status,
    400,
  );
  assert.equal(
    s.backend.handle("questions", { context, consent: false }).status,
    400,
  );
});
test("Apps Script AI failures are safe, bounded and do not reveal provider output", () => {
  const s = setup({
    fetch: () => ({
      getResponseCode: () => 429,
      getContentText: () => "secret-key",
    }),
  });
  const input = { context: freeAiContext(payload().data), consent: true };
  assert.equal(s.backend.handle("questions", input).status, 502);
  assert.doesNotMatch(
    JSON.stringify(s.backend.handle("questions", input)),
    /secret-key/,
  );
  const a = setup();
  for (let i = 0; i < 40; i++) {
    a.advance(61000);
    assert.equal(a.backend.handle("questions", input).ok, true);
  }
  a.advance(61000);
  assert.equal(a.backend.handle("questions", input).status, 429);
});
test("Apps Script old metadata cleanup never deletes keys or recent records", () => {
  const s = setup();
  s.map.set(
    "ARTH_SUB_old",
    JSON.stringify({ created: s.services.now() - 31 * 86400000 }),
  );
  s.backend.handle("submissions", payload());
  assert.equal(s.map.has("ARTH_SUB_old"), false);
  assert.equal(s.map.get("GEMINI_API_KEY"), "fake-key");
});
test("Apps Script browser transport uses simple readable CORS, correct URL and minimized context", async () => {
  let sent;
  const api = createApi(
    {
      appsScriptUrl: "https://script.google.com/macros/s/test-deployment/exec",
    },
    async (url, options) => {
      sent = { url, ...options };
      return { ok: true, json: async () => ({ ok: true, questions: [] }) };
    },
  );
  await api("questions", { context: payload().data, consent: true });
  assert.equal(sent.headers["Content-Type"], "text/plain;charset=utf-8");
  assert.equal(sent.mode, "cors");
  assert.equal(sent.redirect, "follow");
  assert.equal(sent.credentials, "omit");
  assert.deepEqual(Object.keys(JSON.parse(sent.body).payload.context), [
    "domain",
    "modules",
    "exportEnabled",
    "integrations",
  ]);
  await api("health");
  assert.equal(
    sent.url,
    "https://script.google.com/macros/s/test-deployment/exec?action=health",
  );
});
test("Apps Script HTTP 200 error envelopes and invalid deployment URLs cannot appear successful", async () => {
  const api = createApi(
    { appsScriptUrl: "https://script.google.com/macros/s/test/exec" },
    async () => ({
      ok: true,
      json: async () => ({ ok: false, status: 503, error: "Not connected" }),
    }),
  );
  await assert.rejects(api("submissions", payload()), /Not connected/);
  for (const url of [
    "https://other.example/exec",
    "https://script.google.com/macros/s/test/dev",
  ])
    await assert.rejects(
      createApi({ appsScriptUrl: url })("health"),
      /public \/exec/,
    );
});
test("generated Apps Script bundle exposes deployable globals and handles malformed/oversized requests", () => {
  const sandbox = {
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (text) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
    Utilities: { newBlob: (text) => ({ getBytes: () => Buffer.from(text) }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync("apps-script/Code.gs", "utf8"), sandbox);
  assert.equal(typeof sandbox.doGet, "function");
  assert.equal(typeof sandbox.doPost, "function");
  assert.equal(typeof sandbox.authorizePortal, "function");
  assert.equal(
    JSON.parse(sandbox.doGet({ parameter: { action: "submissions" } }).text)
      .status,
    404,
  );
  assert.equal(
    JSON.parse(sandbox.doPost({ postData: { contents: "{bad" } }).text).status,
    400,
  );
  assert.equal(
    JSON.parse(
      sandbox.doPost({ postData: { contents: "a".repeat(125000) } }).text,
    ).status,
    413,
  );
  const s = setup();
  assert.equal(
    sandbox.ArthBackend.createBackend(s.services).handle(
      "submissions",
      payload(),
    ).ok,
    true,
  );
});

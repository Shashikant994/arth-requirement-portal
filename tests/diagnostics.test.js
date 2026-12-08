import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

function diagnostic(response, options = {}) {
  const logs = [],
    requests = [];
  const props = new Map([
    ["PORTAL_ENABLED", "true"],
    ["GEMINI_API_KEY", options.key ?? "FAKE-PRIVATE-KEY-DO-NOT-LOG"],
  ]);
  const sandbox = {
    console: { log: (value) => logs.push(value) },
    Session: {
      getEffectiveUser: () => ({
        getEmail: () => options.owner || "support.arthinfo@gmail.com",
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => props.get(key) || null,
        setProperty: (key, value) => props.set(key, value),
      }),
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }),
    },
    UrlFetchApp: {
      fetch: (url, request) => {
        requests.push({ url, request });
        if (options.throwNetwork)
          throw new Error("Private API key and project diagnostic error");
        const [status, body] = url.includes("pageSize=")
          ? options.models || [403, {}]
          : response;
        return {
          getResponseCode: () => status,
          getContentText: () => JSON.stringify(body),
        };
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync("apps-script/Code.gs", "utf8"), sandbox);
  vm.runInContext(readFileSync("apps-script/Diagnostics.gs", "utf8"), sandbox);
  const result = sandbox.diagnoseGemini();
  return {
    result: JSON.parse(JSON.stringify(result)),
    logs: logs.join("\n"),
    requests,
  };
}
test("owner diagnostic detects key rejection without leaking provider errors or key", () => {
  const d = diagnostic([
    400,
    {
      error: {
        status: "INVALID_ARGUMENT",
        message:
          "API key not valid: FAKE-PRIVATE-KEY-DO-NOT-LOG for project secret-project",
      },
    },
  ]);
  assert.equal(d.result.category, "KEY_INVALID_OR_EXPIRED");
  assert.equal(d.result.googleHttpStatus, 400);
  assert.doesNotMatch(d.logs, /FAKE-PRIVATE|secret-project|API key not valid/);
  assert.equal(d.requests.length, 1);
  assert.equal(
    d.requests[0].request.headers["x-goog-api-key"],
    "FAKE-PRIVATE-KEY-DO-NOT-LOG",
  );
});
test("owner diagnostic distinguishes quota denial including zero limit", () => {
  const d = diagnostic([
    429,
    {
      error: {
        status: "RESOURCE_EXHAUSTED",
        message: "Quota exceeded, limit: 0 for private-project",
      },
    },
  ]);
  assert.equal(d.result.category, "GOOGLE_QUOTA_OR_RATE_LIMIT");
  assert.equal(d.result.quotaLimitZero, true);
  assert.doesNotMatch(d.logs, /private-project/);
});
test("owner diagnostic lists standard text models only after a 404, never tries another model", () => {
  const d = diagnostic([404, { error: { status: "NOT_FOUND" } }], {
    models: [
      200,
      {
        models: [
          {
            name: "models/gemini-2.5-flash-lite",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "tunedModels/private-customer-name",
            supportedGenerationMethods: ["generateContent"],
          },
          {
            name: "models/gemini-flash-image",
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      },
    ],
  });
  assert.equal(d.result.category, "MODEL_NOT_AVAILABLE");
  assert.deepEqual(d.result.visibleFlashTextModels, ["gemini-2.5-flash-lite"]);
  assert.equal(d.requests.length, 2);
  assert.equal(d.requests[1].request.method, "get");
  assert.doesNotMatch(d.logs, /private-customer/);
});
test("owner diagnostic exercises portal structured response validation and flags truncation", () => {
  const truncated = diagnostic([
    200,
    {
      candidates: [
        {
          finishReason: "MAX_TOKENS",
          content: { parts: [{ text: '{"questions":[' }] },
        },
      ],
    },
  ]);
  assert.equal(truncated.result.category, "RESPONSE_INCOMPLETE_OR_INVALID");
  assert.equal(truncated.result.finishReason, "MAX_TOKENS");
  const success = diagnostic([
    200,
    {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify({
                  questions: [
                    {
                      question: "Which reports are most important?",
                      options: ["Stock reports"],
                    },
                  ],
                }),
              },
            ],
          },
        },
      ],
    },
  ]);
  assert.equal(success.result.category, "OK");
  assert.equal(success.result.portalQuestionGenerationSucceeded, true);
  assert.doesNotMatch(success.logs, /Which reports|Stock reports/);
  const context = JSON.parse(
    JSON.parse(success.requests[0].request.payload).contents[0].parts[0].text,
  );
  assert.deepEqual(Object.keys(context), [
    "domain",
    "modules",
    "exportEnabled",
    "integrations",
  ]);
});
test("owner diagnostic stops on wrong account or missing key and handles private exceptions safely", () => {
  const wrong = diagnostic([200, {}], { owner: "wrong@example.com" });
  assert.equal(wrong.result.category, "OWNER_ACCOUNT_MISMATCH");
  assert.equal(wrong.requests.length, 0);
  const missing = diagnostic([200, {}], { key: "" });
  assert.equal(missing.result.category, "KEY_NOT_CONFIGURED");
  assert.equal(missing.requests.length, 0);
  const network = diagnostic(null, { throwNetwork: true });
  assert.equal(network.result.category, "NETWORK_OR_REQUEST_ERROR");
  assert.doesNotMatch(network.logs, /Private API key/);
  const spaces = diagnostic([403, {}], {
    key: " FAKE-PRIVATE-KEY-DO-NOT-LOG ",
  });
  assert.equal(spaces.result.keyHasOuterWhitespace, true);
  assert.doesNotMatch(spaces.logs, /FAKE-PRIVATE/);
});

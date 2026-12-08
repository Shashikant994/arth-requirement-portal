// Optional OWNER-ONLY check. Add as a separate Diagnostics.gs file in the editor.
// Run diagnoseGemini manually; no deployment update is needed for this check.
// Uses the existing portal code, one fixed sample request and the normal AI cap.
// It never sends email and never logs the API key, raw provider error or client data.
function diagnoseGemini() {
  var report = { check: "ARTH_GEMINI_DIAGNOSTIC", providerContacted: false };
  function finish() {
    console.log(JSON.stringify(report, null, 2));
    return report;
  }
  function responseData(response) {
    try {
      return JSON.parse(response.getContentText());
    } catch (_) {
      return {};
    }
  }
  try {
    var owner = Session.getEffectiveUser().getEmail().toLowerCase();
    if (owner !== "support.arthinfo@gmail.com") {
      report.category = "OWNER_ACCOUNT_MISMATCH";
      return finish();
    }
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty("GEMINI_API_KEY") || "";
    report.keyConfigured = Boolean(key);
    report.keyHasOuterWhitespace = key !== key.trim();
    report.portalEnabled = props.getProperty("PORTAL_ENABLED") === "true";
    if (!key) {
      report.category = "KEY_NOT_CONFIGURED";
      return finish();
    }
    if (
      typeof ArthBackend === "undefined" ||
      typeof ArthBackend.createBackend !== "function"
    ) {
      report.category = "PORTAL_CODE_NOT_FOUND";
      return finish();
    }
    var backend = ArthBackend.createBackend({
      props: props,
      lock: LockService.getScriptLock(),
      now: function () {
        return Date.now();
      },
      ownerEmail: function () {
        return owner;
      },
      fetch: function (url, options) {
        var response;
        try {
          response = UrlFetchApp.fetch(url, options);
        } catch (_) {
          report.category = "NETWORK_OR_REQUEST_ERROR";
          throw new Error("Request failed");
        }
        report.providerContacted = true;
        var code = response.getResponseCode();
        report.googleHttpStatus = code;
        var data = responseData(response);
        var error = data.error || {};
        var knownStatuses = [
          "INVALID_ARGUMENT",
          "UNAUTHENTICATED",
          "PERMISSION_DENIED",
          "NOT_FOUND",
          "RESOURCE_EXHAUSTED",
          "FAILED_PRECONDITION",
          "INTERNAL",
          "UNAVAILABLE",
          "DEADLINE_EXCEEDED",
        ];
        if (knownStatuses.indexOf(error.status) !== -1)
          report.googleStatus = error.status;
        // Inspect provider text ONLY for classification. Never print the raw text:
        // it may contain an API key, project identifiers or other private details.
        var message = typeof error.message === "string" ? error.message : "";
        var details = Array.isArray(error.details) ? error.details : [];
        var invalidKey =
          /api.key.*(not valid|invalid|expired)|invalid.api.key/i.test(
            message,
          ) ||
          details.some(function (d) {
            return (
              d.reason === "API_KEY_INVALID" || d.reason === "API_KEY_EXPIRED"
            );
          });
        if (invalidKey) report.category = "KEY_INVALID_OR_EXPIRED";
        else if (code === 429) {
          report.category = "GOOGLE_QUOTA_OR_RATE_LIMIT";
          report.quotaLimitZero =
            /limit\s*[:=]\s*0(?:\D|$)/i.test(message) ||
            details.some(function (d) {
              return (
                Array.isArray(d.violations) &&
                d.violations.some(function (v) {
                  return v.quotaValue === "0" || v.quotaValue === 0;
                })
              );
            });
        } else if (code === 404) report.category = "MODEL_NOT_AVAILABLE";
        else if (code === 401 || code === 403)
          report.category = "KEY_OR_PROJECT_ACCESS_DENIED";
        else if (code === 400)
          report.category = "MODEL_REQUEST_OR_PROJECT_CONFIGURATION";
        else if (code >= 500)
          report.category = "GOOGLE_TEMPORARILY_UNAVAILABLE";
        else if (code !== 200) report.category = "UNEXPECTED_GOOGLE_RESPONSE";
        else {
          report.category = "GOOGLE_RESPONDED";
          var candidates = Array.isArray(data.candidates)
            ? data.candidates
            : [];
          report.hasCandidate = candidates.length > 0;
          var reason = candidates.length ? candidates[0].finishReason : "";
          if (
            [
              "STOP",
              "MAX_TOKENS",
              "SAFETY",
              "RECITATION",
              "OTHER",
              "BLOCKLIST",
              "PROHIBITED_CONTENT",
              "SPII",
              "MALFORMED_FUNCTION_CALL",
            ].indexOf(reason) !== -1
          )
            report.finishReason = reason;
          report.promptBlocked = Boolean(
            data.promptFeedback && data.promptFeedback.blockReason,
          );
        }
        return response;
      },
    });
    var result = backend.handle("questions", {
      consent: true,
      context: {
        domain: "Manufacturing & Export",
        modules: [
          "Inventory, Batch & Warehouse",
          "Export & Carton Packing Suite",
        ],
        integrations: [],
        exportEnabled: false,
      },
    });
    report.portalQuestionGenerationSucceeded = result.ok === true;
    if (typeof result.status === "number") report.portalStatus = result.status;
    if (result.ok) report.category = "OK";
    else if (report.category === "GOOGLE_RESPONDED")
      report.category = "RESPONSE_INCOMPLETE_OR_INVALID";
    else if (!report.category)
      report.category =
        result.status === 429
          ? "PORTAL_LIMIT_OR_BUSY"
          : "PORTAL_CONFIGURATION_OR_INTERNAL_ERROR";
    // A model-list lookup is useful only for a missing model. It does not generate
    // content or test other models. Visibility is NOT proof of free-tier eligibility.
    if (report.googleHttpStatus === 404) {
      try {
        var list = UrlFetchApp.fetch(
          "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
          {
            method: "get",
            headers: { "x-goog-api-key": key },
            muteHttpExceptions: true,
            followRedirects: false,
            validateHttpsCertificates: true,
          },
        );
        if (list.getResponseCode() === 200) {
          var models = responseData(list).models;
          report.visibleFlashTextModels = (Array.isArray(models) ? models : [])
            .filter(function (m) {
              return (
                typeof m.name === "string" &&
                /^models\/gemini-[a-z0-9.-]{1,65}$/.test(m.name) &&
                /flash/.test(m.name) &&
                !/image|audio|tts|live/.test(m.name) &&
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.indexOf("generateContent") !== -1
              );
            })
            .slice(0, 8)
            .map(function (m) {
              return m.name.replace("models/", "");
            });
        }
      } catch (_) {
        report.modelListUnavailable = true;
      }
    }
  } catch (_) {
    report.category = report.category || "DIAGNOSTIC_PERMISSION_OR_SETUP_ERROR";
  }
  return finish();
}

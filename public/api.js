import { freeAiContext } from "./model.js";
// Apps Script ContentService redirects responses. Use a readable CORS request,
// never no-cors (an opaque response cannot confirm a successful submission).
export function createApi(config, fetchImpl = fetch) {
  return async function api(action, payload) {
    const scriptUrl = (config.appsScriptUrl || "").trim();
    let url, options;
    if (scriptUrl) {
      if (
        !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(
          scriptUrl,
        )
      ) {
        throw new Error(
          "The Google backend URL must be its public /exec deployment URL. Please contact Arth Info Solutions.",
        );
      }
      url = payload
        ? scriptUrl
        : scriptUrl + "?action=" + encodeURIComponent(action);
      options = {
        method: payload ? "POST" : "GET",
        // A simple text/plain POST avoids unsupported OPTIONS preflights.
        headers: payload ? { "Content-Type": "text/plain;charset=utf-8" } : {},
        body: payload
          ? JSON.stringify({
              action,
              payload:
                action === "questions"
                  ? { ...payload, context: freeAiContext(payload.context) }
                  : payload,
            })
          : undefined,
        credentials: "omit",
        redirect: "follow",
        mode: "cors",
        signal: AbortSignal.timeout(payload ? 60000 : 15000),
      };
    } else {
      url = (config.apiBase || "").replace(/\/$/, "") + "/api/" + action;
      options = {
        method: payload ? "POST" : "GET",
        headers: payload ? { "Content-Type": "application/json" } : {},
        body: payload ? JSON.stringify(payload) : undefined,
        credentials: "omit",
        signal: AbortSignal.timeout(payload ? 45000 : 8000),
      };
    }
    const response = await fetchImpl(url, options);
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(
        "The secure service is not connected yet. Your draft is still here; please try again later.",
      );
    }
    // Apps Script ContentService cannot set HTTP status codes: inspect the JSON envelope too.
    if (!response.ok || !result || result.ok === false) {
      throw new Error(
        result?.error || "We couldn’t complete that request. Please try again.",
      );
    }
    return result;
  };
}

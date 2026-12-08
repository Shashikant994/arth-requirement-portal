import { geminiRequest, parseGeminiResponse } from "./gemini-common.js";
export async function generateQuestions(
  context,
  env = process.env,
  fetchImpl = fetch,
) {
  const model = env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  if (!/^[a-zA-Z0-9.-]+$/.test(model))
    throw new Error("Invalid model configuration");
  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      signal: AbortSignal.timeout(22000),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      body: JSON.stringify(geminiRequest(context)),
    },
  );
  if (!response.ok) throw new Error("AI provider unavailable");
  return parseGeminiResponse(await response.json());
}

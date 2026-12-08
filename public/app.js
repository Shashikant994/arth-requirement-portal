import {
  fields,
  defaults,
  groups,
  displayValue,
  fallbackQuestions,
  aiContext,
} from "./model.js";
const $ = (id) => document.getElementById(id);
import { loadDraft, saveDraft, clearDraft } from "./draft.js";
const session = () => window.sessionStorage;
const device = () => window.localStorage;
const apiBase = (window.ARTH_CONFIG?.apiBase || "").replace(/\/$/, "");
let state = {
  data: structuredClone(defaults),
  step: 1,
  batches: [],
  context: "",
  aiConsent: false,
  rememberDevice: false,
  submissionId: crypto.randomUUID(),
};
let busy = false,
  submitted = false;
let services = { submissions: false, ai: false };
const saved = loadDraft(session, device);
if (saved) {
  state = {
    ...state,
    ...saved,
    data: { ...structuredClone(defaults), ...saved.data },
    step: Math.max(1, Math.min(5, Number(saved.step) || 1)),
  };
}
function save() {
  if (submitted) return;
  $("saveStatus").textContent = saveDraft(state, session, device);
}
function sync() {
  for (const key of Object.keys(fields)) {
    if (key === "modules" || key === "integrations") {
      state.data[key] = [
        ...document.querySelectorAll(
          `#${key === "modules" ? "moduleChips" : "integrationChips"} input:checked`,
        ),
      ].map((el) => el.value);
    } else if (key === "exportEnabled") state.data[key] = $(key).checked;
    else state.data[key] = $(key).value.trim();
  }
  state.aiConsent = $("aiConsent").checked;
  state.rememberDevice = $("rememberDraft").checked;
}
function hydrate() {
  for (const key of Object.keys(fields)) {
    if (["modules", "integrations"].includes(key)) {
      document
        .querySelectorAll(
          `#${key === "modules" ? "moduleChips" : "integrationChips"} input`,
        )
        .forEach((el) => (el.checked = state.data[key].includes(el.value)));
    } else if (key === "exportEnabled") $(key).checked = state.data[key];
    else $(key).value = state.data[key];
  }
  $("aiConsent").checked = state.aiConsent;
  $("rememberDraft").checked = !!state.rememberDevice;
  updateExport();
}
function updateExport() {
  $("exportDetails").hidden = !$("exportEnabled").checked;
  $("exportEnabled").setAttribute(
    "aria-expanded",
    String($("exportEnabled").checked),
  );
  $("exportEnabled").setAttribute("aria-controls", "exportDetails");
}
function validate() {
  const errors = {
    orgName: state.data.orgName ? "" : "Please tell us your business name.",
    contactPerson: state.data.contactPerson ? "" : "What should we call you?",
    phone:
      /^[+\d\s().-]+$/.test(state.data.phone) &&
      state.data.phone.replace(/\D/g, "").length >= 8 &&
      state.data.phone.replace(/\D/g, "").length <= 15
        ? ""
        : "Please enter a valid phone number (8–15 digits).",
    domain: state.data.domain ? "" : "Please choose the closest match.",
    email:
      !state.data.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.data.email)
        ? ""
        : "Please check your email address.",
  };
  for (const [key, message] of Object.entries(errors)) {
    const errorId = "err" + key[0].toUpperCase() + key.slice(1);
    $(errorId).textContent = message;
    $(key).setAttribute("aria-invalid", String(!!message));
    $(key).setAttribute("aria-describedby", errorId);
  }
  return Object.keys(errors).find((key) => errors[key]);
}
// Only early discovery changes require a new round; changing budget/timeline should not send clients backwards.
const contextKey = () =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(aiContext(state.data)).filter(
        ([key]) =>
          ![
            "deploymentMode",
            "timeline",
            "budgetRange",
            "dataMigration",
            "integrations",
            "integrationNotes",
          ].includes(key),
      ),
    ),
  );
function ensureQuestions() {
  if (state.context === contextKey() && state.batches.length) return;
  if (state.batches.length >= 10) {
    $("aiStatus").textContent =
      "Your earlier questions are kept below. Add any further changes in the clarification box.";
    return;
  }
  state.batches.push({
    id: crypto.randomUUID(),
    source: "standard",
    createdAt: new Date().toISOString(),
    questions: fallbackQuestions(state.data).map((q) => ({
      ...q,
      id: crypto.randomUUID(),
      answer: "",
    })),
  });
  state.context = contextKey();
  save();
}
function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
function renderBatch(batch, container) {
  for (const q of batch.questions) {
    const card = element("div", "qa-card");
    const label = element("label", "qa-question", q.question);
    label.htmlFor = "q-" + q.id;
    const options = element("div", "quick-opts");
    const input = element("textarea");
    input.id = label.htmlFor;
    input.maxLength = 4000;
    input.rows = 2;
    input.placeholder = "In your own words… or choose a starting point above.";
    input.value = q.answer;
    const updatePills = () =>
      options.querySelectorAll("button").forEach((btn) => {
        btn.classList.toggle("selected", btn.textContent === q.answer);
        btn.setAttribute("aria-pressed", String(btn.textContent === q.answer));
      });
    for (const option of q.options) {
      const btn = element("button", "opt-pill", option);
      btn.type = "button";
      btn.addEventListener("click", () => {
        input.value = option;
        q.answer = option;
        updatePills();
        save();
      });
      options.append(btn);
    }
    input.addEventListener("input", () => {
      q.answer = input.value;
      updatePills();
      save();
    });
    updatePills();
    card.append(label, options, input);
    container.append(card);
  }
}
function renderQuestions() {
  $("crossQuestionsList").replaceChildren();
  $("earlierQuestionsList").replaceChildren();
  if (state.batches.length)
    renderBatch(state.batches.at(-1), $("crossQuestionsList"));
  state.batches
    .slice(0, -1)
    .forEach((batch) => renderBatch(batch, $("earlierQuestionsList")));
  $("earlierQuestions").hidden = state.batches.length < 2;
  $("generateQuestionsBtn").disabled =
    busy || !state.aiConsent || !services.ai || state.batches.length >= 10;
}
function renderReview() {
  const container = $("reviewSummary");
  container.replaceChildren();
  for (const [title, keys] of groups) {
    // Keep previously filled export data visible, even if export is subsequently disabled.
    if (
      title === "International export" &&
      !state.data.exportEnabled &&
      !keys.slice(1).some((k) => state.data[k])
    )
      continue;
    const section = element("section", "review-section");
    section.append(element("h3", "", title));
    const dl = element("dl");
    for (const key of keys) {
      const row = element("div", "review-row");
      row.append(
        element("dt", "", fields[key]),
        element("dd", "", displayValue(state.data[key])),
      );
      dl.append(row);
    }
    section.append(dl);
    container.append(section);
  }
  const section = element("section", "review-section");
  section.append(element("h3", "", "All follow-up questions & answers"));
  state.batches.forEach((batch, i) => {
    section.append(
      element(
        "p",
        "privacy-note",
        `Round ${i + 1} · ${batch.source === "gemini" ? "Gemini-assisted" : "Standard questions"}`,
      ),
    );
    for (const q of batch.questions) {
      const dl = element("dl", "review-qa");
      dl.append(
        element("dt", "", q.question),
        element(
          "dd",
          "",
          q.answer || "Not answered — we can discuss this together.",
        ),
      );
      section.append(dl);
    }
  });
  container.append(section);
}
const stepLabels = [
  "LET’S START WITH YOU",
  "THE TOOLS FOR YOUR EVERYDAY",
  "A LITTLE MORE UNDERSTANDING",
  "ROOM FOR THE PRACTICAL BITS",
  "ONE LAST LOOK, THEN WE’RE READY",
];
function goToStep(step, focus = true) {
  if (busy || submitted) return;
  sync();
  let invalid;
  if (step > 1) invalid = validate();
  if (invalid) step = 1;
  // Everyone sees the follow-ups before submitting, even when using step navigation.
  if (
    step === 5 &&
    (!state.batches.length || state.context !== contextKey()) &&
    state.batches.length < 10
  )
    step = 3;
  state.step = Math.max(1, Math.min(5, step));
  document
    .querySelectorAll(".panel")
    .forEach((panel) =>
      panel.classList.toggle(
        "active",
        Number(panel.dataset.panel) === state.step,
      ),
    );
  document.querySelectorAll(".step-btn").forEach((btn) => {
    const n = Number(btn.dataset.step);
    btn.classList.toggle("active", n === state.step);
    btn.classList.toggle("complete", n < state.step);
    if (n === state.step) btn.setAttribute("aria-current", "step");
    else btn.removeAttribute("aria-current");
  });
  $("stepMeta").textContent = stepLabels[state.step - 1];
  $("progressFill").style.width = `${state.step * 20}%`;
  document
    .querySelector(".progress-track")
    .setAttribute("aria-valuenow", state.step);
  $("stepIndicator").textContent = `Step ${state.step} of 5`;
  $("prevBtn").hidden = state.step === 5;
  $("prevBtn").disabled = state.step === 1;
  $("stepIndicator").hidden = state.step === 5;
  document
    .querySelector(".nav-bar")
    .classList.toggle("final", state.step === 5);
  $("nextBtn").textContent = state.step === 5 ? "Submit" : "Continue →";
  $("nextBtn").disabled = false;
  if (state.step === 3) {
    ensureQuestions();
    renderQuestions();
  }
  if (state.step === 5) renderReview();
  save();
  if (focus) {
    const target = invalid
      ? $(invalid)
      : document.querySelector(".panel.active h2");
    if (!invalid) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    document
      .querySelector(".form-column")
      .scrollIntoView({ behavior: "instant", block: "start" });
  }
}
async function api(path, body) {
  const res = await fetch(apiBase + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(body ? 45000 : 8000),
    credentials: "omit",
  });
  let result;
  try {
    result = await res.json();
  } catch {
    throw new Error(
      "The secure service is not connected yet. Your draft is still here; please try again later.",
    );
  }
  if (!res.ok)
    throw new Error(
      result.error || "We couldn’t complete that request. Please try again.",
    );
  return result;
}
function setBusy(value) {
  busy = value;
  document
    .querySelectorAll(
      "#briefForm input, #briefForm select, #briefForm textarea, #briefForm button, .step-btn",
    )
    .forEach((el) => (el.disabled = value));
  if (!value) {
    $("prevBtn").disabled = state.step === 1;
    renderQuestions();
  }
}
$("generateQuestionsBtn").addEventListener("click", async () => {
  if (busy || !state.aiConsent || !services.ai || state.batches.length >= 10)
    return;
  sync();
  setBusy(true);
  $("aiStatus").textContent =
    "Thinking about your project… this may take a few seconds.";
  try {
    const result = await api("questions", {
      context: aiContext(state.data),
      consent: true,
    });
    const valid =
      Array.isArray(result.questions) &&
      result.questions.length >= 1 &&
      result.questions.length <= 5 &&
      result.questions.every(
        (q) =>
          typeof q.question === "string" &&
          Array.isArray(q.options) &&
          q.options.every((o) => typeof o === "string"),
      );
    if (!valid)
      throw new Error(
        "We couldn’t read the personalized questions. Your standard questions are still available.",
      );
    state.batches.push({
      id: crypto.randomUUID(),
      source: "gemini",
      createdAt: new Date().toISOString(),
      questions: result.questions.map((q) => ({
        id: crypto.randomUUID(),
        question: q.question,
        options: q.options,
        answer: "",
      })),
    });
    state.context = contextKey();
    save();
    $("aiStatus").textContent =
      "A few questions, shaped around your project. Earlier questions and answers are saved below.";
  } catch (error) {
    $("aiStatus").textContent =
      error.name === "TimeoutError"
        ? "That took longer than expected. Please use the standard questions or try again."
        : error.message;
  } finally {
    setBusy(false);
  }
});
async function submit() {
  if (busy || submitted) return;
  sync();
  if (validate()) {
    goToStep(1);
    return;
  }
  if (!$("submitConsent").checked) {
    $("actionToast").textContent =
      "Please agree to send your brief before submitting.";
    $("submitConsent").focus();
    return;
  }
  if (!services.submissions) {
    $("actionToast").textContent =
      "The secure email service is not connected yet. Nothing has been sent. Your draft is still in this tab; please try again later.";
    return;
  }
  setBusy(true);
  $("nextBtn").textContent = "Submitting…";
  $("actionToast").textContent = "";
  try {
    const result = await api("submissions", {
      submissionId: state.submissionId,
      data: state.data,
      batches: state.batches,
      consent: true,
      aiConsent: state.aiConsent,
      website: $("website").value,
    });
    submitted = true;
    const draftCleared = clearDraft(state.submissionId, session, device);
    if (!draftCleared)
      $("draftClearNote").textContent =
        "Your brief was submitted, but browser storage could not be cleared. Please clear this site’s stored data in browser settings on a shared device.";
    $("briefForm").hidden = true;
    $("successPanel").hidden = false;
    $("submissionReference").textContent = "REFERENCE · " + result.reference;
    $("saveStatus").textContent = draftCleared
      ? "Brief submitted · draft cleared"
      : "Brief submitted · please clear site data";
    $("stepMeta").textContent = "THANK YOU FOR TRUSTING US";
    $("serviceNotice").hidden = true;
    $("successPanel").focus();
    $("successPanel").scrollIntoView({ behavior: "instant", block: "center" });
    // Remove sensitive details from the inactive form and in-memory state after success.
    $("briefForm").reset();
    $("reviewSummary").replaceChildren();
    $("crossQuestionsList").replaceChildren();
    $("earlierQuestionsList").replaceChildren();
    state = { data: structuredClone(defaults), batches: [] };
  } catch (error) {
    $("actionToast").textContent =
      error.name === "TimeoutError"
        ? "We couldn’t confirm the result yet. Your draft is safe in this tab. Try Submit again; the same reference prevents duplicate sending."
        : error.message;
    setBusy(false);
    $("nextBtn").textContent = "Submit";
  }
}
$("briefForm").addEventListener("submit", (event) => {
  event.preventDefault();
  state.step === 5 ? submit() : goToStep(state.step + 1);
});
$("nextBtn").addEventListener("click", () =>
  state.step === 5 ? submit() : goToStep(state.step + 1),
);
$("prevBtn").addEventListener("click", () => goToStep(state.step - 1));
document
  .querySelectorAll(".step-btn")
  .forEach((btn) =>
    btn.addEventListener("click", () => goToStep(Number(btn.dataset.step))),
  );
$("briefForm").addEventListener("input", () => {
  if (!busy && !submitted) {
    sync();
    updateExport();
    save();
  }
});
$("briefForm").addEventListener("change", () => {
  if (!busy && !submitted) {
    sync();
    updateExport();
    save();
    $("generateQuestionsBtn").disabled =
      !state.aiConsent || !services.ai || state.batches.length >= 10;
  }
});
document
  .querySelectorAll("input[type=text],input[type=tel],input[type=email]")
  .forEach(
    (el) =>
      (el.maxLength = el.id === "phone" ? 40 : el.id === "email" ? 254 : 500),
  );
document.querySelectorAll("textarea").forEach((el) => (el.maxLength = 4000));
// Additional non-ERP choices so schools and app clients aren't forced into irrelevant features.
for (const name of [
  "Student, Fees & Parent Portal",
  "Website / Customer Portal",
  "Bookings & Service Management",
  "Mobile App & Customer Accounts",
]) {
  const label = element("label", "chip-card");
  const input = element("input");
  input.type = "checkbox";
  input.value = name;
  label.append(input, document.createTextNode(name));
  $("moduleChips").append(label);
}
for (const key of ["orgName", "contactPerson", "phone", "domain"])
  $(key).setAttribute("aria-required", "true");
$("year").textContent = new Date().getFullYear();
hydrate();
goToStep(state.step, false);
(async () => {
  try {
    services = await api("health");
  } catch {
    services = { submissions: false, ai: false };
  }
  if (!services.submissions) {
    $("serviceNotice").hidden = false;
    $("serviceNotice").textContent =
      "You can prepare your brief here. Secure submission is awaiting setup — nothing will be sent until the email service is connected.";
  }
  if (!services.ai)
    $("aiStatus").textContent =
      "Personalized AI questions are currently unavailable. The standard questions below will still help us understand your project.";
  renderQuestions();
})();

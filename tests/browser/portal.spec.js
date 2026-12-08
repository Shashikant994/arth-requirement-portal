import { test, expect } from "@playwright/test";

// The production endpoint is configured now. Routine CI must NEVER call it or
// consume the owner's Gemini/email quota. Context routes cover newly opened tabs;
// tests for Apps Script install their own explicit, mocked page routes below.
test.beforeEach(async ({ context }) => {
  await context.route("**/public/config.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'window.ARTH_CONFIG = { appsScriptUrl: "", apiBase: "" };',
    }),
  );
  await context.route(
    /^https:\/\/(script\.google\.com|script\.googleusercontent\.com)\//,
    (route) => route.abort("blockedbyclient"),
  );
});
async function profile(page) {
  await page.locator("#orgName").fill("Sunrise Enterprises");
  await page.locator("#contactPerson").fill("Priya Sharma");
  await page.locator("#phone").fill("+91 98765 43210");
  await page.locator("#email").fill("priya@example.com");
  await page.locator("#domain").selectOption("School & Institute Management");
}
async function ready(page, ai = true) {
  await page.route("**/api/health", (route) =>
    route.fulfill({ json: { submissions: true, ai } }),
  );
  await page.goto("/");
  await profile(page);
}
async function review(page) {
  await page.locator("#nextBtn").click();
  await page.locator("#nextBtn").click();
  await expect(page.locator('[data-panel="3"]')).toBeVisible();
  await page
    .locator("#crossQuestionsList textarea")
    .first()
    .fill("Three teams; the principal approves refunds.");
  await page.locator("#nextBtn").click();
  await page.locator("#nextBtn").click();
  await expect(page.locator('[data-panel="5"]')).toBeVisible();
}
test("profile validation and keyboard-accessible error focus", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#nextBtn").click();
  await expect(page.locator("#orgName")).toBeFocused();
  await expect(page.locator("#errOrgName")).not.toBeEmpty();
  await profile(page);
  await page.locator("#email").fill("invalid");
  await page.locator("#nextBtn").click();
  await expect(page.locator("#email")).toBeFocused();
});
test("only Submit in final actions; consent, full payload and clear-on-success", async ({
  page,
}) => {
  let payload;
  await ready(page);
  await page.route("**/api/submissions", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: { reference: "ARTH-TEST-REFERENCE" } });
  });
  await review(page);
  await expect(page.locator(".nav-bar button:visible")).toHaveCount(1);
  await expect(page.locator("#nextBtn")).toHaveText("Submit");
  await expect(page.getByText("Send via WhatsApp")).toHaveCount(0);
  await page.locator("#nextBtn").click();
  await expect(page.locator("#actionToast")).toContainText("Please agree");
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(payload.data.email).toBe("priya@example.com");
  expect(payload.batches[0].questions[0].answer).toContain("principal");
  expect(
    await page.evaluate(() => sessionStorage.getItem("arth_brief_v2")),
  ).toBeNull();
});
test("Gemini generation retains previous answers and excludes contact data", async ({
  page,
}) => {
  let context;
  await ready(page);
  await page.route("**/api/questions", async (route) => {
    context = route.request().postDataJSON().context;
    await route.fulfill({
      json: {
        questions: [
          {
            question: "How should partial fee refunds be approved?",
            options: ["Principal", "Accounts team"],
          },
        ],
      },
    });
  });
  await page.locator('[data-step="3"]').click();
  await page
    .locator("#crossQuestionsList textarea")
    .first()
    .fill("Earlier answer remains");
  await expect(page.locator("#generateQuestionsBtn")).toBeDisabled();
  await page.locator("#aiConsent").check();
  await page.locator("#generateQuestionsBtn").click();
  await expect(page.locator("#crossQuestionsList")).toContainText(
    "partial fee refunds",
  );
  for (const field of ["orgName", "email", "phone", "contactPerson"])
    expect(context[field]).toBeUndefined();
  await page.locator("#earlierQuestions summary").click();
  await expect(
    page.locator("#earlierQuestionsList textarea").first(),
  ).toHaveValue("Earlier answer remains");
  await page.locator("#crossQuestionsList .opt-pill").first().click();
  await page.locator('[data-step="5"]').click();
  await expect(page.locator("#reviewSummary")).toContainText(
    "Earlier answer remains",
  );
  await expect(page.locator("#reviewSummary")).toContainText(
    "partial fee refunds",
  );
});
test("AI failure retains normal questions and draft", async ({ page }) => {
  await ready(page);
  await page.route("**/api/questions", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "Gemini is unavailable. Please use standard questions." },
    }),
  );
  await page.locator('[data-step="3"]').click();
  await page
    .locator("#crossQuestionsList textarea")
    .first()
    .fill("Keep this answer");
  await page.locator("#aiConsent").check();
  await page.locator("#generateQuestionsBtn").click();
  await expect(page.locator("#aiStatus")).toContainText("unavailable");
  await expect(
    page.locator("#crossQuestionsList textarea").first(),
  ).toHaveValue("Keep this answer");
});
test("failed submission preserves draft and retry uses same ID", async ({
  page,
}) => {
  const ids = [];
  await ready(page);
  await page.route("**/api/submissions", async (route) => {
    ids.push(route.request().postDataJSON().submissionId);
    await route.fulfill(
      ids.length === 1
        ? { status: 502, json: { error: "Please try again later." } }
        : { json: { reference: "ARTH-RETRY" } },
    );
  });
  await review(page);
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#actionToast")).toContainText("try again");
  expect(
    await page.evaluate(() => !!sessionStorage.getItem("arth_brief_v2")),
  ).toBe(true);
  await page.locator("#nextBtn").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(ids[0]).toBe(ids[1]);
});
test("unconfigured backend never claims successful delivery", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#serviceNotice")).toContainText("awaiting setup");
  await profile(page);
  await review(page);
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#actionToast")).toContainText(
    "Nothing has been sent",
  );
  await expect(page.locator("#successPanel")).toBeHidden();
});
test("draft reload, conditional export details, and safe rendering", async ({
  page,
}) => {
  await ready(page);
  await page.locator("#orgName").fill("<img src=x onerror=alert(1)>");
  await page.locator("#nextBtn").click();
  await expect(page.locator("#exportDetails")).toBeHidden();
  await page.locator("#exportEnabled").check();
  await page.locator("#incoterms").fill("FOB / USD");
  await page.reload();
  await expect(page.locator("#exportDetails")).toBeVisible();
  await expect(page.locator("#incoterms")).toHaveValue("FOB / USD");
  await page.locator('[data-step="3"]').click();
  await page.locator('[data-step="5"]').click();
  await expect(page.locator("#reviewSummary")).toContainText(
    "<img src=x onerror=alert(1)>",
  );
  await expect(page.locator("#reviewSummary img")).toHaveCount(0);
});
for (const width of [390, 768, 1440])
  test(`responsive layout ${width}px has no overflow or runtime errors`, async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/portal-${width}.png`,
      fullPage: true,
    });
    await profile(page);
    await review(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
test("accessible landmarks, labels and contrast on every step", async ({
  page,
}) => {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  await ready(page);
  for (const step of [1, 2, 3, 4, 5]) {
    if (step > 1) await page.locator(`[data-step="${step}"]`).click();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
  }
});
test("practical preferences do not force a repeated follow-up round", async ({
  page,
}) => {
  await ready(page);
  await page.locator('[data-step="3"]').click();
  await page.locator('[data-step="4"]').click();
  await page.locator("#timeline").selectOption("Standard (1-2 months)");
  await page.locator("#nextBtn").click();
  await expect(page.locator('[data-panel="5"]')).toBeVisible();
  await expect(page.locator("#reviewSummary")).toContainText(
    "Standard (1-2 months)",
  );
});
test("report branding and contact details stay visible on narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/");
  await expect(page.locator(".brand-title")).toHaveText("Arth Info Solutions");
  await expect(page.locator(".arth-badge")).toHaveCSS("border-radius", "50%");
  await expect(page.locator('footer a[href="tel:+919839700750"]')).toHaveText(
    "+91 98397 00750",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("device draft is opt-in, resumes in a fresh tab, and clears on submit", async ({
  page,
  context,
}) => {
  await ready(page);
  expect(
    await page.evaluate(() => localStorage.getItem("arth_brief_device_v2")),
  ).toBeNull();
  await page.locator("#rememberDraft").check();
  await expect(page.locator("#saveStatus")).toContainText("7 days");
  const next = await context.newPage();
  await next.route("**/api/health", (r) =>
    r.fulfill({ json: { submissions: true, ai: false } }),
  );
  await next.route("**/api/submissions", (r) =>
    r.fulfill({ json: { reference: "ARTH-REMEMBERED" } }),
  );
  await next.goto("/");
  await expect(next.locator("#orgName")).toHaveValue("Sunrise Enterprises");
  await expect(next.locator("#rememberDraft")).toBeChecked();
  await expect(next.locator("#submitConsent")).not.toBeChecked();
  await review(next);
  await next.locator("#submitConsent").check();
  await next.locator("#nextBtn").click();
  await expect(next.locator("#successPanel")).toBeVisible();
  expect(
    await next.evaluate(() => localStorage.getItem("arth_brief_device_v2")),
  ).toBeNull();
  expect(
    await next.evaluate(() => sessionStorage.getItem("arth_brief_v2")),
  ).toBeNull();
});
test("unchecking remember removes the device copy but retains the tab draft", async ({
  page,
}) => {
  await ready(page);
  await page.locator("#rememberDraft").check();
  await page.locator("#rememberDraft").uncheck();
  expect(
    await page.evaluate(() => localStorage.getItem("arth_brief_device_v2")),
  ).toBeNull();
  expect(
    await page.evaluate(() => sessionStorage.getItem("arth_brief_v2")),
  ).not.toBeNull();
  await expect(page.locator("#saveStatus")).toHaveText(
    "Draft saved in this tab",
  );
});
test("all report export fields and selections reach the submission payload", async ({
  page,
}) => {
  let payload;
  await ready(page);
  await page.locator("#domain").selectOption("Manufacturing & Export");
  await page.locator("#scale").fill("25 staff, 2 plants, 300 invoices/day");
  await page.route("**/api/submissions", async (r) => {
    payload = r.request().postDataJSON();
    await r.fulfill({ json: { reference: "ARTH-EXPORT" } });
  });
  await page.locator("#nextBtn").click();
  await page.locator("#exportEnabled").check();
  const exports = {
    incoterms: "FOB CIF EXW DDP | USD EUR GBP AED",
    exportCompliance:
      "IEC GST LUT AD Code Commercial Invoice Packing List COO BL/AWB",
    exportLogistics: "Mundra HS 9403 CHA partner",
    packingSpecs: "12 cartons, 2 pallets, 4 CBM, net 300 kg / gross 320 kg",
    exportNotes: "Buyer-specific labels and customs handoff",
    customWorkflowNotes: "Two-step dispatch approval",
  };
  for (const [id, value] of Object.entries(exports))
    await page.locator("#" + id).fill(value);
  await page
    .locator('#moduleChips input[value="Export & Carton Packing Suite"]')
    .check();
  await page.locator("#nextBtn").click();
  await page
    .locator("#crossQuestionsList textarea")
    .first()
    .fill("Export manager approves dispatch.");
  await page.locator("#nextBtn").click();
  await page
    .locator('#integrationChips input[value="Tally / Accounting Export"]')
    .check();
  await page.locator("#nextBtn").click();
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  for (const [id, value] of Object.entries(exports))
    expect(payload.data[id]).toBe(value);
  expect(payload.data.exportEnabled).toBe(true);
  expect(payload.data.integrations).toContain("Tally / Accounting Export");
  expect(payload.data.modules).toContain("Export & Carton Packing Suite");
});
test("free Apps Script transport shows the privacy notice, sends choices only and submits all answers", async ({
  page,
}) => {
  const script = "https://script.google.com/macros/s/test-deployment/exec";
  let questionsPayload, submission;
  await page.route("**/public/config.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `window.ARTH_CONFIG={appsScriptUrl:'${script}'};`,
    }),
  );
  await page.route(script + "*", async (r) => {
    const req = r.request();
    let data;
    if (req.method() === "GET")
      data = {
        ok: true,
        submissions: true,
        ai: true,
        privacyMode: "choices-only",
      };
    else {
      expect(req.headers()["content-type"]).toContain("text/plain");
      const body = req.postDataJSON();
      if (body.action === "questions") {
        questionsPayload = body.payload;
        data = {
          ok: true,
          questions: [
            {
              question: "Which export documents should be prepared together?",
              options: ["Invoice and packing list"],
            },
          ],
        };
      } else {
        submission = body.payload;
        data = { ok: true, reference: "ARTH-FREE-TEST" };
      }
    }
    await r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: data,
    });
  });
  await page.goto("/");
  await profile(page);
  await page
    .locator("#businessSummary")
    .fill("Confidential custom workflow notes");
  await page.locator('[data-step="3"]').click();
  await expect(page.locator("#freeAiPrivacy")).toBeVisible();
  await expect(page.locator("#freeAiPrivacy")).toContainText("human review");
  await page.locator("#aiConsent").check();
  await page.locator("#generateQuestionsBtn").click();
  await expect(page.locator("#crossQuestionsList")).toContainText(
    "export documents",
  );
  expect(Object.keys(questionsPayload.context)).toEqual([
    "domain",
    "modules",
    "exportEnabled",
    "integrations",
  ]);
  await page
    .locator("#crossQuestionsList textarea")
    .fill("Invoice and buyer-specific packing list.");
  await page.locator('[data-step="5"]').click();
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#successPanel")).toBeVisible();
  expect(submission.data.businessSummary).toBe(
    "Confidential custom workflow notes",
  );
  expect(submission.batches.at(-1).questions[0].answer).toContain(
    "buyer-specific",
  );
});
test("free backend error envelope preserves draft even when HTTP response is 200", async ({
  page,
}) => {
  const script = "https://script.google.com/macros/s/test-error/exec";
  await page.route("**/public/config.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `window.ARTH_CONFIG={appsScriptUrl:'${script}'};`,
    }),
  );
  await page.route(script + "*", (r) =>
    r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json:
        r.request().method() === "GET"
          ? {
              ok: true,
              submissions: true,
              ai: false,
              privacyMode: "choices-only",
            }
          : {
              ok: false,
              status: 429,
              error: "Today’s sending limit has been reached.",
            },
    }),
  );
  await page.goto("/");
  await profile(page);
  await review(page);
  await page.locator("#submitConsent").check();
  await page.locator("#nextBtn").click();
  await expect(page.locator("#actionToast")).toContainText("sending limit");
  await expect(page.locator("#successPanel")).toBeHidden();
  expect(
    await page.evaluate(() => !!sessionStorage.getItem("arth_brief_v2")),
  ).toBe(true);
});
test("browser icon declarations load local SVG, ICO, PNG and Apple assets", async ({
  page,
}) => {
  await page.goto("/");
  const icons = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((elements) =>
      elements.map((el) => ({ href: el.href, type: el.type })),
    );
  expect(icons).toHaveLength(4);
  for (const icon of icons) {
    const response = await page.request.get(icon.href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/");
  }
  const svg = icons.find((icon) => icon.type === "image/svg+xml");
  const dimensions = await page.evaluate(
    (src) =>
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve([image.naturalWidth, image.naturalHeight]);
        image.onerror = () => reject(new Error("Favicon cannot render"));
        image.src = src;
      }),
    svg.href,
  );
  expect(dimensions).toEqual([64, 64]);
});

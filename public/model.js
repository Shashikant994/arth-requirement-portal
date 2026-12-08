export const recipient = "support.arthinfo@gmail.com";
export const fields = {
  orgName: "Business / organization",
  contactPerson: "Name & role",
  phone: "Phone / WhatsApp",
  email: "Email",
  domain: "Business type",
  scale: "Team & scale",
  businessSummary: "Current process & challenges",
  modules: "Selected features",
  exportEnabled: "International export",
  incoterms: "Incoterms & currencies",
  exportCompliance: "Compliance & documents",
  exportLogistics: "Ports & logistics",
  packingSpecs: "Packing specifications",
  exportNotes: "Export workflow",
  customWorkflowNotes: "Additional features & workflow",
  extraClarifications: "Other clarifications",
  deploymentMode: "Preferred setup",
  timeline: "Timeline",
  budgetRange: "Budget",
  dataMigration: "Existing data",
  integrations: "Integrations & hardware",
  integrationNotes: "Integration & commercial notes",
};
export const groups = [
  [
    "Your business",
    [
      "orgName",
      "contactPerson",
      "phone",
      "email",
      "domain",
      "scale",
      "businessSummary",
    ],
  ],
  ["What you need", ["modules", "customWorkflowNotes"]],
  [
    "International export",
    [
      "exportEnabled",
      "incoterms",
      "exportCompliance",
      "exportLogistics",
      "packingSpecs",
      "exportNotes",
    ],
  ],
  [
    "The practical bits",
    [
      "deploymentMode",
      "timeline",
      "budgetRange",
      "dataMigration",
      "integrations",
      "integrationNotes",
      "extraClarifications",
    ],
  ],
];
export const defaults = Object.fromEntries(
  Object.keys(fields).map((key) => [
    key,
    key === "exportEnabled"
      ? false
      : ["modules", "integrations"].includes(key)
        ? []
        : "",
  ]),
);
Object.assign(defaults, {
  deploymentMode: "Not sure — please recommend",
  timeline: "Flexible — let’s discuss",
  budgetRange: "To be discussed after scope",
  dataMigration: "Fresh start (New data)",
});
export function displayValue(value) {
  return Array.isArray(value)
    ? value.join(", ") || "Not selected"
    : typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : value || "Not specified";
}
export function aiContext(data) {
  // Deliberate allowlist: names, email, phone, organization and answers never go to Gemini.
  return Object.fromEntries(
    [
      "domain",
      "scale",
      "businessSummary",
      "modules",
      "exportEnabled",
      "incoterms",
      "exportCompliance",
      "exportLogistics",
      "packingSpecs",
      "exportNotes",
      "customWorkflowNotes",
      "deploymentMode",
      "timeline",
      "budgetRange",
      "dataMigration",
      "integrations",
      "integrationNotes",
    ].map((k) => [k, data[k]]),
  );
}
export function fallbackQuestions(data) {
  const list = [
    {
      question:
        "Who will use the software, and who should be able to approve changes?",
      options: [
        "Just me for now",
        "A small team with different roles",
        "Multiple teams or locations",
      ],
    },
  ];
  if (data.domain === "School & Institute Management") {
    list.push({
      question:
        "Which part of the school day needs the most help, and how do you manage it today?",
      options: [
        "Admissions & student records",
        "Fees & outstanding payments",
        "Attendance & parent updates",
      ],
    });
  } else if (data.domain === "Web / Mobile App") {
    list.push({
      question:
        "What is the most important thing a customer should be able to do in your app?",
      options: [
        "Book a service",
        "Browse & buy products",
        "Manage an account or request",
      ],
    });
  } else {
    list.push({
      question:
        "What would a successful first version make easier for your team?",
      options: [
        "Less manual data entry",
        "Better stock & order visibility",
        "Faster reports & decisions",
      ],
    });
  }
  list.push(
    data.exportEnabled
      ? {
          question:
            "Which buyer, currency or shipping-document requirements must we support first?",
          options: [
            "Multi-currency invoices",
            "Buyer-specific packing lists",
            "Customs & shipment tracking",
          ],
        }
      : {
          question: "What happens when your internet is slow or unavailable?",
          options: [
            "Work must continue offline",
            "We can wait until we reconnect",
            "Let’s discuss the best approach",
          ],
        },
  );
  return list;
}
export function briefText(data, batches) {
  return groups
    .flatMap(([title, keys]) => [
      title.toUpperCase(),
      ...keys.map((key) => `${fields[key]}: ${displayValue(data[key])}`),
      "",
    ])
    .concat(
      "ALL FOLLOW-UP QUESTIONS & ANSWERS",
      ...batches.flatMap((batch, index) => [
        `\nRound ${index + 1} — ${batch.source === "gemini" ? "Gemini-assisted" : "Standard"} — ${batch.createdAt}`,
        ...batch.questions.flatMap((q) => [
          `Q: ${q.question}`,
          `Suggested options: ${q.options.join(" | ") || "None"}`,
          `A: ${q.answer || "Not answered"}`,
        ]),
      ]),
    )
    .join("\n");
}

// Unpaid Gemini receives predefined choices only, never client-written project text.
export function freeAiContext(data) {
  const allowedModules = new Set([
    "GST Billing & POS",
    "Double-Entry Accounting & Ledger",
    "Inventory, Batch & Warehouse",
    "Production / BOM / Job Work",
    "Purchase, Vendor & Order CRM",
    "Export & Carton Packing Suite",
    "HR, Attendance & Payroll",
    "Role-Based Approvals & Reports",
    "Student, Fees & Parent Portal",
    "Website / Customer Portal",
    "Bookings & Service Management",
    "Mobile App & Customer Accounts",
  ]);
  const allowedIntegrations = new Set([
    "WhatsApp Alerts / PDF Sharing",
    "Payment Gateway / UPI QR",
    "Thermal / Laser / Barcode Printers",
    "Email / SMS / PDF Reports",
    "Tally / Accounting Export",
    "Biometric / Scanner / Scale",
  ]);
  return {
    domain: data.domain,
    modules: (data.modules || []).filter((value) => allowedModules.has(value)),
    exportEnabled: !!data.exportEnabled,
    integrations: (data.integrations || []).filter((value) =>
      allowedIntegrations.has(value),
    ),
  };
}

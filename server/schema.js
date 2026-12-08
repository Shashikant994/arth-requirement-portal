import { z } from "zod";
import { aiContext } from "../public/model.js";
const short = z.string().trim().max(500);
const notes = z.string().trim().max(4000);
const list = z.array(z.string().max(150)).max(24);
const domain = z.enum([
  "Manufacturing & Export",
  "Wholesale & Retail ERP",
  "School & Institute Management",
  "Custom ERP / Workflow",
  "Web / Mobile App",
  "Other",
]);
export const dataSchema = z
  .object({
    orgName: short.min(1),
    contactPerson: short.min(1),
    phone: z
      .string()
      .max(40)
      .regex(/^[+\d\s().-]+$/)
      .refine((s) => {
        const n = s.replace(/\D/g, "").length;
        return n >= 8 && n <= 15;
      }),
    email: z.union([z.literal(""), z.email().max(254)]),
    domain,
    scale: short,
    businessSummary: notes,
    modules: list,
    exportEnabled: z.boolean(),
    incoterms: short,
    exportCompliance: short,
    exportLogistics: short,
    packingSpecs: short,
    exportNotes: notes,
    customWorkflowNotes: notes,
    extraClarifications: notes,
    deploymentMode: short,
    timeline: short,
    budgetRange: short,
    dataMigration: short,
    integrations: list,
    integrationNotes: notes,
  })
  .strict();
const contextKeys = Object.keys(aiContext({}));
export const contextSchema = dataSchema
  .pick(Object.fromEntries(contextKeys.map((key) => [key, true])))
  .strict();
export const questionSchema = z
  .object({
    question: z.string().trim().min(10).max(500),
    options: z.array(z.string().trim().min(1).max(150)).max(4),
  })
  .strict();
const batchSchema = z
  .object({
    id: z.uuid(),
    source: z.enum(["standard", "gemini"]),
    createdAt: z.iso.datetime(),
    questions: z
      .array(questionSchema.extend({ id: z.uuid(), answer: notes }))
      .min(1)
      .max(5),
  })
  .strict();
export const submissionSchema = z
  .object({
    submissionId: z.uuid(),
    data: dataSchema,
    batches: z.array(batchSchema).min(1).max(10),
    consent: z.literal(true),
    aiConsent: z.boolean(),
    website: z.literal(""),
  })
  .strict();
export const questionsRequestSchema = z
  .object({ context: contextSchema, consent: z.literal(true) })
  .strict();
export const questionsResponseSchema = z
  .object({ questions: z.array(questionSchema).min(1).max(5) })
  .strict();
export const freeQuestionsRequestSchema = z
  .object({
    context: contextSchema
      .pick({
        domain: true,
        modules: true,
        exportEnabled: true,
        integrations: true,
      })
      .strict(),
    consent: z.literal(true),
  })
  .strict();

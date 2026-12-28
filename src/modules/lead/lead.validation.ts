import { LeadPlatform, LeadStatus } from "@prisma/client";
import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((value) => value || null)
    .nullable()
    .optional();

// A lead's details. Either a profile link (instagram.com/tolascakes,
// wa.me/2348031234567...) or a platform + handle.
const leadFields = {
  link: z.string().trim().max(300).optional(),
  platform: z.nativeEnum(LeadPlatform).optional(),
  handle: z.string().trim().max(120).optional(),
  name: optionalText(120),
  category: optionalText(80),
  state: optionalText(60),
  area: optionalText(80),
  foundWhere: optionalText(160),
  notes: optionalText(2000),
};

const followUpField = z.coerce.date().nullable().optional();

export const createLeadSchema = z.object({
  body: z
    .object({ ...leadFields, followUpAt: followUpField })
    .refine((body) => !!body.link || !!body.handle, "Paste their profile link, or type their handle."),
});

// Rows from a spreadsheet (the website reads the CSV). Bad rows and
// duplicates are skipped and reported, not fatal.
export const importLeadsSchema = z.object({
  body: z.object({
    rows: z
      .array(
        z.object({
          link: z.string().max(300).optional(),
          platform: z.string().max(20).optional(),
          handle: z.string().max(120).optional(),
          name: z.string().max(120).optional(),
          category: z.string().max(80).optional(),
          state: z.string().max(60).optional(),
          area: z.string().max(80).optional(),
          foundWhere: z.string().max(160).optional(),
          notes: z.string().max(2000).optional(),
        })
      )
      .min(1, "The file has no rows.")
      .max(500, "Import up to 500 vendors at a time."),
  }),
});

export const updateLeadSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    ...leadFields,
    status: z.nativeEnum(LeadStatus).optional(),
    // The template used when messaging them (null = none / typed by hand).
    templateId: z.string().min(1).nullable().optional(),
    followUpAt: followUpField,
  }),
});

export const leadIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

// Where a lead is: the admin's own steps, or how far their invite got.
export const LEAD_STAGES = ["FOUND", "MESSAGED", "REPLIED", "NOT_INTERESTED", "SIGNED_UP", "STORE_OPEN", "FIRST_SALE"] as const;

export const listLeadsSchema = z.object({
  query: z.object({
    stage: z.enum(LEAD_STAGES).optional(),
    platform: z.nativeEnum(LeadPlatform).optional(),
    q: z.string().trim().max(100).optional(),
    // Only those whose follow-up date has come.
    followUpDue: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
});

const templateBody = z
  .string()
  .trim()
  .min(20, "Write the message (at least a sentence).")
  .max(1000, "Keep the message under 1,000 characters.")
  .refine((body) => body.includes("{link}"), "Put {link} where their invite link goes.");

export const createLeadTemplateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, "Give it a short name, e.g. Cakes.").max(60),
    body: templateBody,
  }),
});

export const updateLeadTemplateSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    name: z.string().trim().min(2).max(60).optional(),
    body: templateBody.optional(),
    isActive: z.boolean().optional(),
  }),
});

export const leadTemplateIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const listBuyerInvitesSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>["body"];
export type ImportLeadRow = z.infer<typeof importLeadsSchema>["body"]["rows"][number];
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>["body"];
export type ListLeadsQuery = z.infer<typeof listLeadsSchema>["query"];
export type CreateLeadTemplateInput = z.infer<typeof createLeadTemplateSchema>["body"];
export type UpdateLeadTemplateInput = z.infer<typeof updateLeadTemplateSchema>["body"];

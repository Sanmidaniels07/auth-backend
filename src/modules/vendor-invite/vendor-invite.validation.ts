import { z } from "zod";

// Who the invite is for, as the buyer remembers them ("Tola's cakes",
// "@tolascakes"). Only for their own list.
const vendorLabelField = z
  .string()
  .trim()
  .max(80, "Keep it under 80 characters.")
  .transform((value) => value || null);

const inviteCodeField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,20}$/, "That invite link isn't right.");

export const createVendorInviteSchema = z.object({
  body: z.object({
    vendorLabel: vendorLabelField.optional(),
    // Show the buyer's first name on the vendor's page. Default yes.
    showName: z.boolean().optional(),
  }),
});

export const updateVendorInviteSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      vendorLabel: vendorLabelField.optional(),
      showName: z.boolean().optional(),
    })
    .refine((body) => body.vendorLabel !== undefined || body.showName !== undefined, "Nothing to change."),
});

export const vendorInviteIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const vendorInviteCodeSchema = z.object({
  params: z.object({ code: inviteCodeField }),
});

export type CreateVendorInviteInput = z.infer<typeof createVendorInviteSchema>["body"];
export type UpdateVendorInviteInput = z.infer<typeof updateVendorInviteSchema>["body"];

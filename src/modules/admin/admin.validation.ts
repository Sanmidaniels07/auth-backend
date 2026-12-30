import { z } from "zod";
import { Role, UserStatus, SellerStatus } from "@prisma/client";

export const updateUserRoleSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  body: z.object({
    role: z.nativeEnum(Role),
  }),
});

export const updateUserStatusSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  body: z
    .object({
      status: z.nativeEnum(UserStatus),
      reason: z.string().trim().min(1).optional(),
    })
    .refine(
      (data) => data.status === UserStatus.ACTIVE || !!data.reason,
      {
        message:
          "A reason is required when suspending or banning a user.",
        path: ["reason"],
      }
    ),
});

export const listUsersAdminSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().optional(),
    role: z.nativeEnum(Role).optional(),
    status: z.nativeEnum(UserStatus).optional(),
    guests: z.enum(["all", "signed_up", "not_signed_up", "declined"]).optional(),
  }),
});

// Manual CAC check (admin looked the number up on the CAC public search).
export const setSellerVerifiedSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  body: z.object({
    isVerified: z.boolean(),
  }),
});

export const recheckSellerCacSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
});

export const updateSellerStatusSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  body: z
    .object({
      status: z.enum(["APPROVED", "REJECTED"]),
      reason: z.string().trim().min(1).optional(),
      // Rejecting: STOP_SALES (default) lets the seller finish orders already
      // paid; FRAUD cancels and refunds everything not yet delivered.
      rejectMode: z.enum(["STOP_SALES", "FRAUD"]).optional(),
    })
    .refine(
      (data) => data.status === "APPROVED" || !!data.reason,
      {
        message: "A reason is required when rejecting a seller.",
        path: ["reason"],
      }
    ),
});

export const listSellersAdminSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    status: z.nativeEnum(SellerStatus).optional(),
    // "true": only quick-start sellers waiting for a review.
    needsReview: z.enum(["true", "false"]).optional(),
  }),
});

export const listProductsAdminSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    // Title, SKU or store name.
    search: z.string().trim().max(100).optional(),
  }),
});

export const setProductFeaturedSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  body: z.object({
    isFeatured: z.boolean(),
  }),
});

export const productHistoryAdminSchema = z.object({
  params: z.object({
    id: z.string(),
  }),
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
  }),
});

export const adminOverviewSchema = z.object({
  query: z.object({
    days: z.enum(["7", "30", "90"]).optional(),
  }),
});

// Admin "Money": every paid order's breakdown.
export const adminFinanceOrdersSchema = z.object({
  query: z.object({
    page: z.string().regex(/^\d+$/).optional(),
    limit: z.string().regex(/^\d+$/).optional(),
    search: z.string().max(100).optional(),
    days: z.enum(["7", "30", "90"]).optional(),
  }),
});

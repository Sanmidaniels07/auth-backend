import { Router } from "express";

import { authMiddleware } from "../../middleware/auth-middleware";
import { validate } from "../../middleware/validate.middleware";
import { rateLimit } from "../../middleware/rate-limit.middleware";
import {
  createVendorInviteSchema,
  updateVendorInviteSchema,
  vendorInviteCodeSchema,
  vendorInviteIdSchema,
} from "./vendor-invite.validation";
import {
  createVendorInvite,
  deleteMyVendorInvite,
  getPublicVendorInvite,
  listMyVendorInvites,
  recordVendorInviteOpen,
  updateMyVendorInvite,
} from "./vendor-invite.controller";

const router = Router();

// Public - the vendor's page (/join?invite=CODE) and its visit count.
// (Before /:id so "code" isn't read as an invite id.)
const publicLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  message: "Too many requests. Please wait a few minutes and try again.",
});
router.get("/code/:code", publicLimit, validate(vendorInviteCodeSchema), getPublicVendorInvite);
router.post("/code/:code/open", publicLimit, validate(vendorInviteCodeSchema), recordVendorInviteOpen);

// The buyer's own invites.
router.post("/", authMiddleware, validate(createVendorInviteSchema), createVendorInvite);
router.get("/me", authMiddleware, listMyVendorInvites);
router.patch("/:id", authMiddleware, validate(updateVendorInviteSchema), updateMyVendorInvite);
router.delete("/:id", authMiddleware, validate(vendorInviteIdSchema), deleteMyVendorInvite);

export default router;

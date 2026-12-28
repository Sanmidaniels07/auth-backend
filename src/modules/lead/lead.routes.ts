import { Router } from "express";

import { authMiddleware } from "../../middleware/auth-middleware";
import { authorize } from "../../middleware/role.middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  createLeadSchema,
  createLeadTemplateSchema,
  importLeadsSchema,
  leadIdSchema,
  leadTemplateIdSchema,
  listBuyerInvitesSchema,
  listLeadsSchema,
  updateLeadSchema,
  updateLeadTemplateSchema,
} from "./lead.validation";
import {
  createLead,
  createLeadTemplate,
  deleteLead,
  deleteLeadTemplate,
  importLeads,
  listBuyerInvites,
  listLeads,
  listLeadTemplates,
  updateLead,
  updateLeadTemplate,
} from "./lead.controller";

// Admin -> Leads. Admins only.
const router = Router();
router.use(authMiddleware, authorize("ADMIN"));

// Fixed paths before /:id.
router.get("/templates", listLeadTemplates);
router.post("/templates", validate(createLeadTemplateSchema), createLeadTemplate);
router.patch("/templates/:id", validate(updateLeadTemplateSchema), updateLeadTemplate);
router.delete("/templates/:id", validate(leadTemplateIdSchema), deleteLeadTemplate);

router.get("/buyer-invites", validate(listBuyerInvitesSchema), listBuyerInvites);
router.post("/import", validate(importLeadsSchema), importLeads);

router.get("/", validate(listLeadsSchema), listLeads);
router.post("/", validate(createLeadSchema), createLead);
router.patch("/:id", validate(updateLeadSchema), updateLead);
router.delete("/:id", validate(leadIdSchema), deleteLead);

export default router;

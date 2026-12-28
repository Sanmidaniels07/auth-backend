import { Request, Response } from "express";

import { asyncHandler } from "../../utils/asyncHandlers";
import { apiResponse } from "../../utils/apiResponse";
import {
  createLeadService,
  createLeadTemplateService,
  deleteLeadService,
  deleteLeadTemplateService,
  importLeadsService,
  listBuyerInvitesService,
  listLeadsService,
  listLeadTemplatesService,
  updateLeadService,
  updateLeadTemplateService,
} from "./lead.service";
import { listBuyerInvitesSchema, listLeadsSchema } from "./lead.validation";

export const listLeads = asyncHandler(async (req: Request, res: Response) => {
  // Parsed here: Express 5 reads req.query afresh from the URL each time,
  // so the defaults the validate middleware fills in (page, limit) are lost.
  const leads = await listLeadsService(listLeadsSchema.shape.query.parse(req.query));
  res.status(200).json(apiResponse(leads, "Leads fetched successfully"));
});

export const createLead = asyncHandler(async (req: Request, res: Response) => {
  const lead = await createLeadService(req.user.id, req.body);
  res.status(201).json(apiResponse(lead, "Lead added"));
});

export const importLeads = asyncHandler(async (req: Request, res: Response) => {
  const result = await importLeadsService(req.user.id, req.body.rows);
  res.status(200).json(apiResponse(result, `${result.added} vendor${result.added === 1 ? "" : "s"} added`));
});

export const updateLead = asyncHandler(async (req: Request, res: Response) => {
  const lead = await updateLeadService(req.user.id, req.params.id as string, req.body);
  res.status(200).json(apiResponse(lead, "Lead updated"));
});

export const deleteLead = asyncHandler(async (req: Request, res: Response) => {
  await deleteLeadService(req.params.id as string);
  res.status(200).json(apiResponse(null, "Lead deleted"));
});

export const listLeadTemplates = asyncHandler(async (_req: Request, res: Response) => {
  const templates = await listLeadTemplatesService();
  res.status(200).json(apiResponse(templates, "Templates fetched successfully"));
});

export const createLeadTemplate = asyncHandler(async (req: Request, res: Response) => {
  const template = await createLeadTemplateService(req.body);
  res.status(201).json(apiResponse(template, "Template added"));
});

export const updateLeadTemplate = asyncHandler(async (req: Request, res: Response) => {
  const template = await updateLeadTemplateService(req.params.id as string, req.body);
  res.status(200).json(apiResponse(template, "Template updated"));
});

export const deleteLeadTemplate = asyncHandler(async (req: Request, res: Response) => {
  await deleteLeadTemplateService(req.params.id as string);
  res.status(200).json(apiResponse(null, "Template deleted"));
});

export const listBuyerInvites = asyncHandler(async (req: Request, res: Response) => {
  const invites = await listBuyerInvitesService(listBuyerInvitesSchema.shape.query.parse(req.query));
  res.status(200).json(apiResponse(invites, "Buyer invites fetched successfully"));
});

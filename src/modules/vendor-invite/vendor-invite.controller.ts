import { Request, Response } from "express";

import { asyncHandler } from "../../utils/asyncHandlers";
import { apiResponse } from "../../utils/apiResponse";
import {
  createVendorInviteService,
  deleteMyVendorInviteService,
  getPublicVendorInviteService,
  listMyVendorInvitesService,
  recordVendorInviteOpenService,
  updateMyVendorInviteService,
} from "./vendor-invite.service";

export const createVendorInvite = asyncHandler(async (req: Request, res: Response) => {
  const invite = await createVendorInviteService(req.user.id, req.body);
  res.status(201).json(apiResponse(invite, "Invite link created"));
});

export const listMyVendorInvites = asyncHandler(async (req: Request, res: Response) => {
  const invites = await listMyVendorInvitesService(req.user.id);
  res.status(200).json(apiResponse(invites, "Invites fetched successfully"));
});

export const updateMyVendorInvite = asyncHandler(async (req: Request, res: Response) => {
  const invite = await updateMyVendorInviteService(req.user.id, req.params.id as string, req.body);
  res.status(200).json(apiResponse(invite, "Invite updated"));
});

export const deleteMyVendorInvite = asyncHandler(async (req: Request, res: Response) => {
  await deleteMyVendorInviteService(req.user.id, req.params.id as string);
  res.status(200).json(apiResponse(null, "Invite removed"));
});

export const getPublicVendorInvite = asyncHandler(async (req: Request, res: Response) => {
  const invite = await getPublicVendorInviteService(req.params.code as string);
  res.status(200).json(apiResponse(invite, "Invite fetched successfully"));
});

export const recordVendorInviteOpen = asyncHandler(async (req: Request, res: Response) => {
  await recordVendorInviteOpenService(req.params.code as string);
  res.status(204).end();
});

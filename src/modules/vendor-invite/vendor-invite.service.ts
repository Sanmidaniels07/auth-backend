import prisma from "../../prisma/prisma";
import { AppError } from "../../utils/appError";
import { generateInviteCode, inviteProgress, STAGE_ORDER } from "../../utils/vendorInvite";
import { CreateVendorInviteInput, UpdateVendorInviteInput } from "./vendor-invite.validation";

// Invite your vendor: a buyer gets a personal link to send to a vendor they
// already buy from. The buyer sends it themselves - Nestly never messages
// the vendor. No reward for now; the buyer just sees how far it got.

/** Most new invites one person can make in a day (stops link farming). */
export const DAILY_INVITE_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export const invitePath = (code: string) => `/join?invite=${code}`;

const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

const INVITE_SELECT = {
  id: true,
  code: true,
  vendorLabel: true,
  showName: true,
  openCount: true,
  firstOpenedAt: true,
  lastOpenedAt: true,
  joinedUserId: true,
  joinedAt: true,
  createdAt: true,
} as const;

type InviteRow = { id: string; code: string; vendorLabel: string | null; showName: boolean; openCount: number; firstOpenedAt: Date | null; lastOpenedAt: Date | null; joinedUserId: string | null; joinedAt: Date | null; createdAt: Date };

// What the buyer sees: never the vendor's account details, just the shop
// once there is one (it's public anyway).
const present = async (invites: InviteRow[]) => {
  const progress = await inviteProgress(invites);
  return invites.map((invite) => {
    const p = progress.get(invite)!;
    return {
      id: invite.id,
      code: invite.code,
      path: invitePath(invite.code),
      vendorLabel: invite.vendorLabel,
      showName: invite.showName,
      stage: p.stage,
      openCount: invite.openCount,
      openedAt: invite.firstOpenedAt,
      joinedAt: invite.joinedAt,
      store: p.storeSlug ? { name: p.storeName, slug: p.storeSlug, openedAt: p.storeOpenedAt } : null,
      firstSaleAt: p.firstSaleAt,
      createdAt: invite.createdAt,
    };
  });
};

export const createVendorInviteService = async (userId: string, data: CreateVendorInviteInput) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isGuest: true, deletedAt: true } });
  if (!user || user.deletedAt) throw new AppError("User not found.", 404);
  if (user.isGuest) throw new AppError("Set a password for your account first, then you can invite vendors.", 403);

  const today = await prisma.vendorInvite.count({ where: { invitedById: userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
  if (today >= DAILY_INVITE_LIMIT) {
    throw new AppError(`You've made ${DAILY_INVITE_LIMIT} invite links today. You can make more tomorrow - or reuse one you've made.`, 429);
  }

  const invite = await prisma.vendorInvite.create({
    data: {
      code: await generateInviteCode(),
      invitedById: userId,
      vendorLabel: data.vendorLabel ?? null,
      showName: data.showName ?? true,
    },
    select: INVITE_SELECT,
  });
  return (await present([invite]))[0];
};

/** The buyer's invites, newest first, with how far each got. */
export const listMyVendorInvitesService = async (userId: string) => {
  const invites = await prisma.vendorInvite.findMany({
    where: { invitedById: userId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: INVITE_SELECT,
  });
  const items = await present(invites);
  const reached = (stage: (typeof STAGE_ORDER)[number]) => items.filter((item) => STAGE_ORDER.indexOf(item.stage) >= STAGE_ORDER.indexOf(stage)).length;
  return {
    invites: items,
    summary: { sent: items.length, opened: reached("OPENED"), joined: reached("STORE_OPEN"), selling: reached("FIRST_SALE") },
  };
};

const ownInvite = async (userId: string, id: string) => {
  const invite = await prisma.vendorInvite.findUnique({ where: { id }, select: { id: true, invitedById: true, joinedUserId: true } });
  if (!invite || invite.invitedById !== userId) throw new AppError("Invite not found.", 404);
  return invite;
};

export const updateMyVendorInviteService = async (userId: string, id: string, data: UpdateVendorInviteInput) => {
  await ownInvite(userId, id);
  const invite = await prisma.vendorInvite.update({
    where: { id },
    data: {
      ...(data.vendorLabel !== undefined ? { vendorLabel: data.vendorLabel } : {}),
      ...(data.showName !== undefined ? { showName: data.showName } : {}),
    },
    select: INVITE_SELECT,
  });
  return (await present([invite]))[0];
};

/** Remove an unused invite from the list (the link stops working). */
export const deleteMyVendorInviteService = async (userId: string, id: string) => {
  const invite = await ownInvite(userId, id);
  if (invite.joinedUserId) throw new AppError("They've joined through this invite, so it stays on your list.", 400);
  await prisma.vendorInvite.delete({ where: { id } });
};

/**
 * Public: what the vendor's page shows - who invited them (first name, if
 * the buyer allowed it). Unknown codes are a 404 so the page can say so.
 */
export const getPublicVendorInviteService = async (code: string) => {
  const invite = await prisma.vendorInvite.findUnique({
    where: { code },
    select: { code: true, showName: true, leadId: true, invitedBy: { select: { name: true, deletedAt: true } } },
  });
  if (!invite) throw new AppError("This invite link isn't valid any more.", 404);
  const name = invite.showName && invite.invitedBy && !invite.invitedBy.deletedAt ? firstName(invite.invitedBy.name) : null;
  return {
    code: invite.code,
    // "Tola invited you" - null when hidden (or an admin's invite).
    inviterFirstName: name,
    // From one of your customers (a buyer) or from the Nestly team.
    from: invite.leadId ? ("NESTLY" as const) : ("CUSTOMER" as const),
  };
};

/** Public: someone opened the link (the website calls this once a day per browser). */
export const recordVendorInviteOpenService = async (code: string) => {
  const now = new Date();
  const invite = await prisma.vendorInvite.findUnique({ where: { code }, select: { id: true, firstOpenedAt: true } });
  if (!invite) return;
  await prisma.vendorInvite.update({
    where: { id: invite.id },
    data: { openCount: { increment: 1 }, lastOpenedAt: now, ...(invite.firstOpenedAt ? {} : { firstOpenedAt: now }) },
  });
};

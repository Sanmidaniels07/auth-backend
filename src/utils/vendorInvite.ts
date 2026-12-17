import crypto from "crypto";
import { Prisma } from "@prisma/client";

import prisma from "../prisma/prisma";
import { REVENUE_STATUSES } from "./sellerRevenue";
import { SELLER_VISIBLE_ORDER } from "./giftOrders";

// Vendor invites (Invite your vendor, Admin -> Leads): a personal link
// nestlyapp.site/join?invite=CODE. Someone who signs up or starts selling
// after following one is linked to it - once, and never to their own invite.
// How far each invite got is worked out from real data (their store and its
// paid orders), so it can't drift out of step.

// No 0/O or 1/I, like store referral codes, so they read cleanly.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomCode = () => Array.from(crypto.randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join("");

export const INVITE_CODE = /^[A-Z0-9]{4,20}$/;

export const generateInviteCode = async () => {
  for (;;) {
    const code = randomCode();
    const taken = await prisma.vendorInvite.findUnique({ where: { code }, select: { id: true } });
    if (!taken) return code;
  }
};

/**
 * Link this account to the invite it came through, if it isn't linked to
 * one already and the invite isn't its own. Quietly does nothing otherwise:
 * a stale or mistyped code must never stop someone signing up or selling.
 */
export const linkVendorInvite = async (userId: string, code?: string | null) => {
  const normalized = code?.trim().toUpperCase();
  if (!normalized || !INVITE_CODE.test(normalized)) return false;
  try {
    const invite = await prisma.vendorInvite.findUnique({
      where: { code: normalized },
      select: { id: true, invitedById: true, joinedUserId: true },
    });
    if (!invite || invite.joinedUserId || invite.invitedById === userId) return false;
    const linked = await prisma.vendorInvite.updateMany({
      // Both conditions again: another sign-up may have taken it meanwhile,
      // and an account is linked to one invite at most (unique).
      where: { id: invite.id, joinedUserId: null },
      data: { joinedUserId: userId, joinedAt: new Date() },
    });
    return linked.count > 0;
  } catch (error) {
    // Already linked to another invite (unique joinedUserId) - keep that one.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    console.error("Couldn't link a vendor invite:", error);
    return false;
  }
};

export type InviteStage = "SENT" | "OPENED" | "SIGNED_UP" | "STORE_OPEN" | "FIRST_SALE";

interface InviteForStage {
  firstOpenedAt: Date | null;
  joinedUserId: string | null;
}

export interface InviteProgress {
  stage: InviteStage;
  storeName: string | null;
  storeSlug: string | null;
  storeOpenedAt: Date | null;
  firstSaleAt: Date | null;
}

/**
 * How far each invite got: opened the link, signed up, opened a store, made
 * a first paid sale. One query per step for the whole list.
 */
export const inviteProgress = async <T extends InviteForStage>(invites: T[]): Promise<Map<T, InviteProgress>> => {
  const userIds = [...new Set(invites.map((invite) => invite.joinedUserId).filter((id): id is string => !!id))];
  const stores = userIds.length
    ? await prisma.store.findMany({
        where: { seller: { userId: { in: userIds } } },
        select: { id: true, name: true, slug: true, createdAt: true, seller: { select: { userId: true } } },
      })
    : [];

  // First paid order with something from each store (one small query per
  // joined store - there are few).
  const firstSales = new Map<string, Date>();
  await Promise.all(
    stores.map(async (store) => {
      const first = await prisma.order.findFirst({
        where: { status: { in: REVENUE_STATUSES }, ...SELLER_VISIBLE_ORDER, items: { some: { product: { storeId: store.id } } } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      });
      if (first) firstSales.set(store.id, first.createdAt);
    })
  );
  const storeByUser = new Map(stores.map((store) => [store.seller.userId, store]));

  const result = new Map<T, InviteProgress>();
  for (const invite of invites) {
    const store = invite.joinedUserId ? storeByUser.get(invite.joinedUserId) : undefined;
    const firstSaleAt = store ? firstSales.get(store.id) ?? null : null;
    const stage: InviteStage = firstSaleAt
      ? "FIRST_SALE"
      : store
        ? "STORE_OPEN"
        : invite.joinedUserId
          ? "SIGNED_UP"
          : invite.firstOpenedAt
            ? "OPENED"
            : "SENT";
    result.set(invite, {
      stage,
      storeName: store?.name ?? null,
      storeSlug: store?.slug ?? null,
      storeOpenedAt: store?.createdAt ?? null,
      firstSaleAt,
    });
  }
  return result;
};

export const STAGE_ORDER: InviteStage[] = ["SENT", "OPENED", "SIGNED_UP", "STORE_OPEN", "FIRST_SALE"];

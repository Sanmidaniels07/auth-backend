import crypto from "crypto";
import { LeadStatus, NotificationType, Prisma } from "@prisma/client";

import prisma from "../../prisma/prisma";
import { AppError } from "../../utils/appError";
import { generateInviteCode, inviteProgress, InviteStage } from "../../utils/vendorInvite";
import { parseLeadHandle, platformFromText } from "../../utils/leadHandle";
import { createNotificationService } from "../notification/notification.service";
import { invitePath } from "../vendor-invite/vendor-invite.service";
import {
  CreateLeadInput,
  CreateLeadTemplateInput,
  ImportLeadRow,
  LEAD_STAGES,
  ListLeadsQuery,
  UpdateLeadInput,
  UpdateLeadTemplateInput,
} from "./lead.validation";

// Admin -> Leads: vendors an admin found by hand (Instagram, TikTok,
// Nairaland...) and is inviting one by one. Each lead has its own invite
// link, so "joined" and "first sale" fill in by themselves. Admins send
// every message themselves - nothing here contacts anyone.

const MAX_LEADS_LISTED = 5000;

type LeadStage = (typeof LEAD_STAGES)[number];

const LEAD_INCLUDE = {
  invite: { select: { id: true, code: true, openCount: true, firstOpenedAt: true, lastOpenedAt: true, joinedUserId: true, joinedAt: true } },
  template: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.VendorLeadInclude;

type LeadRow = Prisma.VendorLeadGetPayload<{ include: typeof LEAD_INCLUDE }>;

// Joined / first sale (from the invite) win over the admin's own steps.
const stageOf = (lead: LeadRow, inviteStage: InviteStage | undefined): LeadStage =>
  inviteStage === "FIRST_SALE" || inviteStage === "STORE_OPEN" || inviteStage === "SIGNED_UP" ? inviteStage : lead.status;

const withProgress = async (leads: LeadRow[]) => {
  const invites = leads.map((lead) => lead.invite).filter((invite): invite is NonNullable<LeadRow["invite"]> => !!invite);
  const progress = await inviteProgress(invites);
  return leads.map((lead) => {
    const p = lead.invite ? progress.get(lead.invite) : undefined;
    return {
      id: lead.id,
      platform: lead.platform,
      handle: lead.handle,
      profileUrl: lead.profileUrl,
      name: lead.name,
      category: lead.category,
      state: lead.state,
      area: lead.area,
      foundWhere: lead.foundWhere,
      notes: lead.notes,
      status: lead.status,
      stage: stageOf(lead, p?.stage),
      messagedAt: lead.messagedAt,
      repliedAt: lead.repliedAt,
      template: lead.template,
      followUpAt: lead.followUpAt,
      followUpDue: !!lead.followUpAt && lead.followUpAt <= new Date(),
      invite: lead.invite
        ? {
            code: lead.invite.code,
            path: invitePath(lead.invite.code),
            openCount: lead.invite.openCount,
            openedAt: lead.invite.firstOpenedAt,
            joinedAt: lead.invite.joinedAt,
          }
        : null,
      store: p?.storeSlug ? { name: p.storeName, slug: p.storeSlug, openedAt: p.storeOpenedAt } : null,
      firstSaleAt: p?.firstSaleAt ?? null,
      createdBy: lead.createdBy,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
    };
  });
};

type PresentedLead = Awaited<ReturnType<typeof withProgress>>[number];

const contacted = (lead: PresentedLead) => lead.status !== LeadStatus.FOUND || ["SIGNED_UP", "STORE_OPEN", "FIRST_SALE"].includes(lead.stage);
const replied = (lead: PresentedLead) => lead.status === LeadStatus.REPLIED || ["SIGNED_UP", "STORE_OPEN", "FIRST_SALE"].includes(lead.stage);
const joined = (lead: PresentedLead) => lead.stage === "STORE_OPEN" || lead.stage === "FIRST_SALE";
const selling = (lead: PresentedLead) => lead.stage === "FIRST_SALE";

const funnel = (leads: PresentedLead[]) => ({
  leads: leads.length,
  messaged: leads.filter(contacted).length,
  replied: leads.filter(replied).length,
  joined: leads.filter(joined).length,
  selling: leads.filter(selling).length,
});

const breakdown = (leads: PresentedLead[], keyOf: (lead: PresentedLead) => string | null) => {
  const groups = new Map<string, PresentedLead[]>();
  for (const lead of leads) {
    const key = keyOf(lead) || "Not set";
    groups.set(key, [...(groups.get(key) ?? []), lead]);
  }
  return [...groups].map(([key, group]) => ({ key, ...funnel(group) })).sort((a, b) => b.leads - a.leads);
};

/**
 * The list (filtered, newest change first) and the results for all leads:
 * the funnel, and by platform, category and message template.
 */
export const listLeadsService = async (query: ListLeadsQuery) => {
  const q = query.q?.replace(/^@/, "");
  const all = await prisma.vendorLead.findMany({
    orderBy: { updatedAt: "desc" },
    take: MAX_LEADS_LISTED,
    include: LEAD_INCLUDE,
  });
  const leads = await withProgress(all);

  const filtered = leads.filter((lead) => {
    if (query.stage && lead.stage !== query.stage) return false;
    if (query.platform && lead.platform !== query.platform) return false;
    if (query.followUpDue && !lead.followUpDue) return false;
    if (q) {
      const haystack = [lead.handle, lead.name, lead.category, lead.state, lead.area, lead.foundWhere, lead.notes].join(" ").toLowerCase();
      if (!haystack.includes(q.toLowerCase())) return false;
    }
    return true;
  });
  // Follow-ups that are due come first, so they're not missed.
  filtered.sort((a, b) => Number(b.followUpDue) - Number(a.followUpDue));

  const start = (query.page - 1) * query.limit;
  return {
    leads: filtered.slice(start, start + query.limit),
    total: filtered.length,
    page: query.page,
    pages: Math.max(1, Math.ceil(filtered.length / query.limit)),
    results: {
      funnel: funnel(leads),
      followUpsDue: leads.filter((lead) => lead.followUpDue).length,
      byPlatform: breakdown(leads, (lead) => lead.platform),
      byCategory: breakdown(leads, (lead) => lead.category),
      // Only leads that were messaged with a template say anything about it.
      byTemplate: breakdown(leads.filter(contacted), (lead) => lead.template?.name ?? "Typed by hand"),
    },
  };
};

const findLead = async (id: string) => {
  const lead = await prisma.vendorLead.findUnique({ where: { id }, include: LEAD_INCLUDE });
  if (!lead) throw new AppError("Lead not found.", 404);
  return lead;
};

const presentOne = async (id: string) => (await withProgress([await findLead(id)]))[0];

const duplicateError = (existing: { handle: string; createdBy: { name: string } | null }) =>
  new AppError(`Already on the list: @${existing.handle}${existing.createdBy ? `, added by ${existing.createdBy.name}` : ""}.`, 409);

const parsedOrThrow = (data: { link?: string | null; platform?: CreateLeadInput["platform"] | null; handle?: string | null }) => {
  const parsed = parseLeadHandle(data);
  if (!parsed) {
    throw new AppError(
      data.platform ? "That handle doesn't look right." : "Paste their full profile link (e.g. instagram.com/tolascakes), or choose the platform and type the handle.",
      400
    );
  }
  return parsed;
};

export const createLeadService = async (adminId: string, data: CreateLeadInput) => {
  const parsed = parsedOrThrow(data);
  const existing = await prisma.vendorLead.findUnique({
    where: { platform_handle: { platform: parsed.platform, handle: parsed.handle } },
    select: { handle: true, createdBy: { select: { name: true } } },
  });
  if (existing) throw duplicateError(existing);

  const code = await generateInviteCode();
  try {
    const lead = await prisma.vendorLead.create({
      data: {
        platform: parsed.platform,
        handle: parsed.handle,
        profileUrl: parsed.profileUrl,
        name: data.name ?? null,
        category: data.category ?? null,
        state: data.state ?? null,
        area: data.area ?? null,
        foundWhere: data.foundWhere ?? null,
        notes: data.notes ?? null,
        ...(data.followUpAt ? { followUpAt: data.followUpAt, followUpById: adminId } : {}),
        createdById: adminId,
        invite: { create: { code } },
      },
      select: { id: true },
    });
    return presentOne(lead.id);
  } catch (error) {
    // Two admins adding the same vendor at the same moment.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(`Already on the list: @${parsed.handle}.`, 409);
    }
    throw error;
  }
};

/**
 * Add many at once (from a spreadsheet). Duplicates - already on the list
 * or repeated in the file - and rows without a usable link/handle are
 * skipped and reported back by row number (1 = first data row).
 */
export const importLeadsService = async (adminId: string, rows: ImportLeadRow[]) => {
  const skipped: { row: number; reason: string }[] = [];
  const seen = new Set<string>();
  const valid: (Prisma.VendorLeadCreateManyInput & { key: string; row: number })[] = [];

  rows.forEach((row, index) => {
    const platform = platformFromText(row.platform);
    if (row.platform && !platform && !row.link) {
      skipped.push({ row: index + 1, reason: `Unknown platform "${row.platform}"` });
      return;
    }
    const parsed = parseLeadHandle({ link: row.link, platform, handle: row.handle });
    if (!parsed) {
      skipped.push({ row: index + 1, reason: "No usable profile link or handle" });
      return;
    }
    const key = `${parsed.platform}:${parsed.handle}`;
    if (seen.has(key)) {
      skipped.push({ row: index + 1, reason: `@${parsed.handle} is in the file twice` });
      return;
    }
    seen.add(key);
    const text = (value?: string) => value?.trim().slice(0, 2000) || null;
    valid.push({
      key,
      row: index + 1,
      platform: parsed.platform,
      handle: parsed.handle,
      profileUrl: parsed.profileUrl,
      name: text(row.name),
      category: text(row.category),
      state: text(row.state),
      area: text(row.area),
      foundWhere: text(row.foundWhere),
      notes: text(row.notes),
      createdById: adminId,
    });
  });

  // Already on the list.
  const existing = valid.length
    ? await prisma.vendorLead.findMany({
        where: { OR: valid.map((lead) => ({ platform: lead.platform, handle: lead.handle })) },
        select: { platform: true, handle: true },
      })
    : [];
  const taken = new Set(existing.map((lead) => `${lead.platform}:${lead.handle}`));
  const fresh = valid.filter((lead) => {
    if (!taken.has(lead.key)) return true;
    skipped.push({ row: lead.row, reason: `@${lead.handle} is already on the list` });
    return false;
  });

  // A few queries for the whole file (the production database is far away,
  // so one query per row would take minutes).
  let added = 0;
  if (fresh.length) {
    const created = await prisma.vendorLead.createMany({
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- drop the bookkeeping fields
      data: fresh.map(({ key, row, ...lead }) => lead),
      skipDuplicates: true,
    });
    added = created.count;
    const ids = await prisma.vendorLead.findMany({
      where: { OR: fresh.map((lead) => ({ platform: lead.platform, handle: lead.handle })), invite: { is: null } },
      select: { id: true },
    });
    // Random codes; a clash is vanishingly unlikely and skipDuplicates
    // would only leave that one lead without a link until it's edited.
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    await prisma.vendorInvite.createMany({
      data: ids.map((lead) => ({
        leadId: lead.id,
        code: Array.from(crypto.randomBytes(8), (byte) => alphabet[byte % alphabet.length]).join(""),
      })),
      skipDuplicates: true,
    });
  }

  return { added, skipped: skipped.sort((a, b) => a.row - b.row) };
};

export const updateLeadService = async (adminId: string, id: string, data: UpdateLeadInput) => {
  const lead = await findLead(id);

  // Changing who it is: same duplicate rules as adding.
  let identity: { platform: LeadRow["platform"]; handle: string; profileUrl: string | null } | undefined;
  if (data.link || data.handle || data.platform) {
    const parsed = parsedOrThrow({ link: data.link, platform: data.platform ?? lead.platform, handle: data.handle });
    if (parsed.platform !== lead.platform || parsed.handle !== lead.handle) {
      const existing = await prisma.vendorLead.findUnique({
        where: { platform_handle: { platform: parsed.platform, handle: parsed.handle } },
        select: { handle: true, createdBy: { select: { name: true } } },
      });
      if (existing) throw duplicateError(existing);
      identity = parsed;
    }
  }

  if (data.templateId) {
    const template = await prisma.leadTemplate.findUnique({ where: { id: data.templateId }, select: { id: true } });
    if (!template) throw new AppError("That message template no longer exists.", 400);
  }

  const now = new Date();
  const status = data.status;
  await prisma.vendorLead.update({
    where: { id },
    data: {
      ...(identity ?? {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.category !== undefined ? { category: data.category } : {}),
      ...(data.state !== undefined ? { state: data.state } : {}),
      ...(data.area !== undefined ? { area: data.area } : {}),
      ...(data.foundWhere !== undefined ? { foundWhere: data.foundWhere } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(data.templateId !== undefined ? { templateId: data.templateId } : {}),
      ...(status ? { status } : {}),
      // First time messaged / replied - kept if they go back a step.
      ...((status === LeadStatus.MESSAGED || status === LeadStatus.REPLIED) && !lead.messagedAt ? { messagedAt: now } : {}),
      ...(status === LeadStatus.REPLIED && !lead.repliedAt ? { repliedAt: now } : {}),
      // A new follow-up date reminds whoever set it.
      ...(data.followUpAt !== undefined
        ? { followUpAt: data.followUpAt, followUpById: data.followUpAt ? adminId : null, followUpNotifiedAt: null }
        : {}),
    },
  });
  return presentOne(id);
};

/** Forget a vendor (e.g. they asked). Their invite link stops working. */
export const deleteLeadService = async (id: string) => {
  await findLead(id);
  await prisma.vendorLead.delete({ where: { id } });
};

// ---- Message templates ------------------------------------------------------

export const listLeadTemplatesService = () =>
  prisma.leadTemplate.findMany({
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: { id: true, name: true, body: true, isActive: true, _count: { select: { leads: true } }, createdAt: true },
  });

export const createLeadTemplateService = (data: CreateLeadTemplateInput) =>
  prisma.leadTemplate.create({ data, select: { id: true, name: true, body: true, isActive: true, createdAt: true } });

export const updateLeadTemplateService = async (id: string, data: UpdateLeadTemplateInput) => {
  const template = await prisma.leadTemplate.findUnique({ where: { id }, select: { id: true } });
  if (!template) throw new AppError("Template not found.", 404);
  return prisma.leadTemplate.update({ where: { id }, data, select: { id: true, name: true, body: true, isActive: true, createdAt: true } });
};

/** Leads messaged with it keep their history as "Typed by hand". */
export const deleteLeadTemplateService = async (id: string) => {
  const template = await prisma.leadTemplate.findUnique({ where: { id }, select: { id: true } });
  if (!template) throw new AppError("Template not found.", 404);
  await prisma.leadTemplate.delete({ where: { id } });
};

// ---- Buyer invites (Invite your vendor) -----------------------------------

/** Every buyer's invites, newest first, with how far each got. */
export const listBuyerInvitesService = async ({ page, limit }: { page: number; limit: number }) => {
  const where = { invitedById: { not: null } } satisfies Prisma.VendorInviteWhereInput;
  const all = await prisma.vendorInvite.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: MAX_LEADS_LISTED,
    select: {
      id: true,
      code: true,
      vendorLabel: true,
      openCount: true,
      firstOpenedAt: true,
      joinedUserId: true,
      joinedAt: true,
      createdAt: true,
      invitedBy: { select: { id: true, name: true } },
    },
  });
  const progress = await inviteProgress(all);
  const rows = all.map((invite) => {
    const p = progress.get(invite)!;
    return {
      id: invite.id,
      vendorLabel: invite.vendorLabel,
      invitedBy: invite.invitedBy,
      stage: p.stage,
      openCount: invite.openCount,
      openedAt: invite.firstOpenedAt,
      joinedAt: invite.joinedAt,
      store: p.storeSlug ? { name: p.storeName, slug: p.storeSlug } : null,
      firstSaleAt: p.firstSaleAt,
      createdAt: invite.createdAt,
    };
  });
  const start = (page - 1) * limit;
  return {
    invites: rows.slice(start, start + limit),
    total: rows.length,
    page,
    pages: Math.max(1, Math.ceil(rows.length / limit)),
    results: {
      sent: rows.length,
      buyers: new Set(rows.map((row) => row.invitedBy?.id)).size,
      opened: rows.filter((row) => row.stage !== "SENT").length,
      signedUp: rows.filter((row) => ["SIGNED_UP", "STORE_OPEN", "FIRST_SALE"].includes(row.stage)).length,
      joined: rows.filter((row) => row.stage === "STORE_OPEN" || row.stage === "FIRST_SALE").length,
      selling: rows.filter((row) => row.stage === "FIRST_SALE").length,
    },
  };
};

// ---- Follow-up reminders (jobs/lead-follow-ups) ---------------------------

/** Remind admins of follow-ups that are due today. Returns how many. */
export const sendLeadFollowUpRemindersService = async () => {
  const due = await prisma.vendorLead.findMany({
    where: { followUpAt: { lte: new Date() }, followUpNotifiedAt: null },
    select: { id: true, handle: true, platform: true, name: true, followUpById: true, createdById: true },
    take: 200,
  });
  let sent = 0;
  for (const lead of due) {
    const adminId = lead.followUpById ?? lead.createdById;
    // Claim it first so two server instances don't both remind.
    const claimed = await prisma.vendorLead.updateMany({
      where: { id: lead.id, followUpNotifiedAt: null },
      data: { followUpNotifiedAt: new Date() },
    });
    if (!claimed.count) continue;
    const who = lead.name ? `${lead.name} (@${lead.handle})` : `@${lead.handle}`;
    await createNotificationService(adminId, "Follow up with a vendor", `Time to follow up with ${who} on ${lead.platform.toLowerCase()}.`, NotificationType.SYSTEM, {
      type: "ADMIN_LEAD",
      id: lead.id,
    }).catch((error) => console.error("Lead follow-up reminder failed:", error));
    sent += 1;
  }
  return sent;
};

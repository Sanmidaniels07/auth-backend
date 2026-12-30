import { CacCheckResult, Prisma, ProductStatus, Role } from "@prisma/client";

import { DeliveryVehicle, ShippingOptionType } from "@prisma/client";
import prisma from "../../prisma/prisma";
import { findState } from "../../data/nigeria-locations";
import { isAdminUser } from "../../utils/isAdmin";
import { withFlatRate } from "../../utils/flatDelivery";
import { generateReferralCode } from "../../utils/referral";
import { AppError } from "../../utils/appError";
import { generateUniqueSlug, RESERVED_STORE_SLUGS } from "../../utils/slugify";
import { getApprovedSellerProfile } from "../seller/seller.utils";
import { recheckCacNameMatch } from "../seller/cac-check.service";
import {
  resolveBankAccount,
  createOrUpdateSubaccount,
  listPaystackBanks,
} from "../../utils/paystack";
import { sendEmail } from "../auth/email.services";
import { payoutAccountChangedTemplate } from "../../templates/payout-account-changed.template";
import { createNotificationService } from "../notification/notification.service";
import {
  CreateStoreInput,
  UpdateStoreInput,
} from "./store.validation";


export const PAYOUT_ACCOUNT_HOLD_HOURS = 48;

export const isPayoutAccountEligibleForSplit = (store: {
  paystackSubaccountCode: string | null;
  payoutAccountUpdatedAt: Date | null;
}) => {
  if (!store.paystackSubaccountCode) return false;
  if (!store.payoutAccountUpdatedAt) return true;

  const holdUntil =
    store.payoutAccountUpdatedAt.getTime() +
    PAYOUT_ACCOUNT_HOLD_HOURS * 60 * 60 * 1000;

  return Date.now() >= holdUntil;
};

const maskAccountNumber = (accountNumber: string) =>
  `••••${accountNumber.slice(-4)}`;

const notifyPayoutAccountChanged = async (
  userId: string,
  store: { id: string; name: string },
  bankName: string,
  accountNumber: string
) => {
  const [user, admins] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.user.findMany({
      where: { role: Role.ADMIN },
      select: { id: true },
    }),
  ]);

  if (!user) return;

  sendEmail(
    user.email,
    "Your payout account was changed",
    payoutAccountChangedTemplate(
      user.name,
      store.name,
      bankName,
      maskAccountNumber(accountNumber),
      `${process.env.FRONTEND_URL}/settings/marketplace?tab=store`
    )
  ).catch((error) => {
    console.error("Payout account change email failed:", error);
  });

  for (const admin of admins) {
    createNotificationService(
      admin.id,
      "Payout account changed",
      `${user.name} changed the payout account for "${store.name}" to ${bankName} (${maskAccountNumber(accountNumber)}).`,
      undefined,
      { type: "ADMIN_PAYOUT_ACCOUNT_CHANGED", id: store.id }
    ).catch((error) => {
      console.error("Notification failed:", error);
    });
  }
};

const getOwnedStoreBySlug = async (
  userId: string,
  slug: string
) => {
  const seller = await getApprovedSellerProfile(userId);

  const store = await prisma.store.findUnique({
    where: { slug },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  if (store.sellerId !== seller.id) {
    throw new AppError(
      "You are not authorized to manage this store.",
      403
    );
  }

  return store;
};

const storeSlugTaken = async (candidate: string, exceptStoreId?: string) =>
  RESERVED_STORE_SLUGS.has(candidate) ||
  !!(await prisma.store.findFirst({
    where: {
      OR: [{ slug: candidate }, { previousSlugs: { has: candidate } }],
      ...(exceptStoreId ? { NOT: { id: exceptStoreId } } : {}),
    },
    select: { id: true },
  }));

export const createStoreService = async (
  userId: string,
  data: CreateStoreInput,
  // Quick start: selling before an admin review (utils/sellerReview).
  { underReview = false }: { underReview?: boolean } = {}
) => {
  const seller = await getApprovedSellerProfile(userId);

  const existingStore = await prisma.store.findUnique({
    where: { sellerId: seller.id },
  });

  if (existingStore) {
    throw new AppError(
      "You already have a store.",
      400
    );
  }

  const slug = await generateUniqueSlug(data.name, (candidate) => storeSlugTaken(candidate));

  const store = await prisma.store.create({
    data: {
      ...data,
      state: data.state ? findState(data.state)?.name ?? data.state.trim() : data.state,
      slug,
      sellerId: seller.id,
      referralCode: await generateReferralCode(),
      // A business already verified (by hand, before the store existed)
      // shows its badge from the start.
      isVerified: seller.isVerified,
      underReview,
    },
  });

  // Compare the new store name with the CAC-registered name, if it's been looked up.
  if ((await recheckCacNameMatch(seller.id)) === CacCheckResult.VERIFIED && !store.isVerified) {
    return { ...store, isVerified: true };
  }
  return store;
};

export const updateStoreService = async (
  userId: string,
  storeId: string,
  data: UpdateStoreInput
) => {
  const seller = await getApprovedSellerProfile(userId);

  const store = await prisma.store.findUnique({
    where: { id: storeId },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  if (store.sellerId !== seller.id) {
    throw new AppError(
      "You are not authorized to update this store.",
      403
    );
  }

  let slug = store.slug;

  if (data.name && data.name !== store.name) {
    slug = await generateUniqueSlug(data.name, (candidate) => storeSlugTaken(candidate, storeId));
  }
  // Renamed: the old slug keeps working (it redirects to the new one).
  const previousSlugs =
    slug === store.slug ? store.previousSlugs : [...new Set([...store.previousSlugs, store.slug])].filter((old) => old !== slug);

  const updated = await prisma.store.update({
    where: { id: storeId },
    data: {
      ...data,
      state: data.state ? findState(data.state)?.name ?? data.state.trim() : data.state,
      slug,
      previousSlugs,
    },
  });

  // A new name is compared with the CAC-registered name again: it can earn
  // the verified badge, or lose one that came from the old name matching.
  if (data.name && data.name !== store.name && (await recheckCacNameMatch(seller.id))) {
    return prisma.store.findUniqueOrThrow({ where: { id: storeId } });
  }
  return updated;
};

export const setupPayoutAccountService = async (
  userId: string,
  slug: string,
  bankCode: string,
  accountNumber: string
) => {
  const store = await getOwnedStoreBySlug(userId, slug);

  const banks = await listPaystackBanks();
  const bank = banks.find((b) => b.code === bankCode);

  if (!bank) {
    throw new AppError("Unknown bank.", 400);
  }

  const resolved = await resolveBankAccount(accountNumber, bankCode);

  const subaccount = await createOrUpdateSubaccount({
    businessName: store.name,
    bankCode,
    accountNumber,
    existingSubaccountCode: store.paystackSubaccountCode,
  });

  const [updated] = await prisma.$transaction([
    prisma.store.update({
      where: { id: store.id },
      data: {
        payoutBankName: bank.name,
        payoutBankCode: bankCode,
        payoutAccountNumber: accountNumber,
        payoutAccountName: resolved.account_name,
        paystackSubaccountCode: subaccount.subaccount_code,
        payoutAccountUpdatedAt: new Date(),
      },
    }),
    prisma.payoutAccountChange.create({
      data: {
        storeId: store.id,
        previousBankName: store.payoutBankName,
        previousAccountNumber: store.payoutAccountNumber,
        newBankName: bank.name,
        newAccountNumber: accountNumber,
      },
    }),
  ]);

  notifyPayoutAccountChanged(userId, store, bank.name, accountNumber).catch(
    (error) => {
      console.error("Failed to notify of payout account change:", error);
    }
  );

  return updated;
};

// Fields only the store owner may see (they get them from /stores/me).
const PRIVATE_STORE_FIELDS = [
  "payoutBankName",
  "payoutBankCode",
  "payoutAccountNumber",
  "payoutAccountName",
  "paystackSubaccountCode",
  "payoutAccountUpdatedAt",
] as const;

// Ways to reach the seller outside Nestly. Kept from buyers so every
// conversation and sale stays in the app (in-app messages, Nestly
// checkout); the owner and admins (checking a store is genuine) see them.
const CONTACT_STORE_FIELDS = ["email", "phone", "whatsapp", "instagram", "facebook", "tiktok"] as const;

const findStoreByOldSlug = (slug: string) =>
  prisma.store.findFirst({ where: { previousSlugs: { has: slug } }, select: { id: true } });

// The short link nestlyapp.site/{slug}: where it goes. Works with the
// store's current slug or an old one, and tags the visit with the store's
// referral code (buyers who join through the seller's link count as theirs).
export const resolveStoreLinkService = async (slug: string) => {
  const select = { slug: true, referralCode: true, isSuspended: true } as const;
  const store =
    (await prisma.store.findUnique({ where: { slug }, select })) ??
    (await prisma.store.findFirst({ where: { previousSlugs: { has: slug } }, select }));
  if (!store || store.isSuspended) throw new AppError("Store not found.", 404);
  return { slug: store.slug, referralCode: store.referralCode };
};

export const getPublicStoreService = async (
  slug: string,
  viewerId?: string
) => {
  const current = await prisma.store.findUnique({ where: { slug }, select: { id: true } });
  const renamed = current ? null : await findStoreByOldSlug(slug);
  const store = await prisma.store.findUnique({
    where: { id: current?.id ?? renamed?.id ?? "" },
    include: {
      seller: {
        select: {
          id: true,
          status: true,
          isVerified: true,
          user: {
            select: { id: true, name: true },
          },
        },
      },
      // Buyers only see active zones.
      shippingOptions: {
        where: { isArchived: false },
        orderBy: { fee: "asc" },
      },
      _count: {
        select: { followers: true },
      },
    },
  });

  const viewerIsAdmin = await isAdminUser(viewerId);

  // Suspended stores are hidden from everyone but admins.
  if (!store || (store.isSuspended && !viewerIsAdmin)) {
    throw new AppError("Store not found.", 404);
  }

  // Buyers see what they'd pay: the flat delivery rate on every zone.
  store.shippingOptions = withFlatRate(store.shippingOptions, store.flatDeliveryFee);

  let isFollowing = false;

  if (viewerId) {
    const follow = await prisma.storeFollow.findUnique({
      where: {
        userId_storeId: { userId: viewerId, storeId: store.id },
      },
    });
    isFollowing = !!follow;
  }

  // Don't count the owner's own visits (or admins reviewing a suspended
  // store); anonymous viewers are logged with a null viewerId.
  if (viewerId !== store.seller.user.id && !store.isSuspended) {
    await prisma.storeView.create({
      data: {
        storeId: store.id,
        viewerId: viewerId ?? null,
      },
    });
  }

  // Payout details are the seller's alone (they get them from /stores/me) -
  // never send bank details or the Paystack subaccount to the public.
  // previousSlugs: internal (old links), not for the public.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _count, previousSlugs, ...rest } = store;
  for (const field of PRIVATE_STORE_FIELDS) delete rest[field];
  // Stores no longer write their own return policy - Nestly's policy applies
  // to every order. Old text stays in the database but isn't shown.
  delete (rest as { returnPolicy?: string | null }).returnPolicy;
  if (!viewerIsAdmin && viewerId !== store.seller.user.id) for (const field of CONTACT_STORE_FIELDS) delete rest[field];

  return {
    ...rest,
    followersCount: _count.followers,
    isFollowing,
  };
};

export const followStoreService = async (
  userId: string,
  slug: string
) => {
  const store = await prisma.store.findUnique({
    where: { slug },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  const existing = await prisma.storeFollow.findUnique({
    where: {
      userId_storeId: { userId, storeId: store.id },
    },
  });

  if (existing) {
    throw new AppError(
      "You are already following this store.",
      400
    );
  }

  return prisma.storeFollow.create({
    data: { userId, storeId: store.id },
  });
};

export const unfollowStoreService = async (
  userId: string,
  slug: string
) => {
  const store = await prisma.store.findUnique({
    where: { slug },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  const existing = await prisma.storeFollow.findUnique({
    where: {
      userId_storeId: { userId, storeId: store.id },
    },
  });

  if (!existing) {
    throw new AppError(
      "You are not following this store.",
      404
    );
  }

  await prisma.storeFollow.delete({
    where: { id: existing.id },
  });
};

export const getStoreFollowStatusService = async (
  userId: string,
  slug: string
) => {
  const store = await prisma.store.findUnique({
    where: { slug },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  const existing = await prisma.storeFollow.findUnique({
    where: {
      userId_storeId: { userId, storeId: store.id },
    },
  });

  return { isFollowing: !!existing };
};

export const getSellerStoreService = async (
  userId: string
) => {
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId },
  });

  if (!seller) {
    throw new AppError(
      "Seller profile not found.",
      404
    );
  }

  const store = await prisma.store.findUnique({
    where: { sellerId: seller.id },
    // The seller manages every zone, including archived ones.
    include: {
      shippingOptions: { orderBy: [{ isArchived: "asc" }, { fee: "asc" }] },
    },
  });

  if (!store) {
    throw new AppError(
      "You have not created a store yet.",
      404
    );
  }

  return {
    ...store,
    isOnHold:
      !!store.paystackSubaccountCode &&
      !isPayoutAccountEligibleForSplit(store),
    holdHours: PAYOUT_ACCOUNT_HOLD_HOURS,
  };
};

// Public store listing fields only - payout bank details and the Paystack
// subaccount code must never leave the server on this unauthenticated route.
const PUBLIC_STORE_LIST_SELECT = {
  id: true,
  sellerId: true,
  name: true,
  slug: true,
  description: true,
  logo: true,
  banner: true,
  brandColor: true,
  city: true,
  state: true,
  country: true,
  rating: true,
  isVerified: true,
  createdAt: true,
  _count: {
    select: {
      products: { where: { status: ProductStatus.PUBLISHED } },
      followers: true,
    },
  },
  // A few products so listings can preview what the store sells.
  products: {
    where: { status: ProductStatus.PUBLISHED },
    orderBy: { createdAt: "desc" as const },
    take: 3,
    select: {
      id: true,
      title: true,
      price: true,
      images: { where: { isPrimary: true }, take: 1, select: { url: true } },
    },
  },
} satisfies Prisma.StoreSelect;

export const listStoresService = async (
  page: number,
  limit: number,
  search?: string,
  city?: string,
  sort: "newest" | "trending" = "newest"
) => {
  const skip = (page - 1) * limit;

  const where: Prisma.StoreWhereInput = { isSuspended: false };

  // Trending only makes sense for stores buyers can actually shop from.
  if (sort === "trending") {
    where.products = { some: { status: ProductStatus.PUBLISHED } };
  }

  if (search) {
    where.name = {
      contains: search,
      mode: "insensitive",
    };
  }

  if (city) {
    where.city = {
      equals: city,
      mode: "insensitive",
    };
  }

  const orderBy: Prisma.StoreOrderByWithRelationInput[] =
    sort === "trending"
      ? [
          { storeViews: { _count: "desc" } },
          { followers: { _count: "desc" } },
          { createdAt: "desc" },
        ]
      : [{ createdAt: "desc" }];

  const [rows, total] = await Promise.all([
    prisma.store.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      select: PUBLIC_STORE_LIST_SELECT,
    }),
    prisma.store.count({ where }),
  ]);

  const stores = rows.map(({ _count, products, ...store }) => ({
    ...store,
    productCount: _count.products,
    followersCount: _count.followers,
    previewProducts: products.map((product) => ({
      id: product.id,
      title: product.title,
      price: product.price,
      image: product.images[0]?.url ?? null,
    })),
  }));

  return {
    stores,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const getStoreProductsService = async (
  slug: string,
  page: number,
  limit: number,
  viewerId?: string
) => {
  const store = await prisma.store.findUnique({
    where: { slug },
  });

  if (!store || (store.isSuspended && !(await isAdminUser(viewerId)))) {
    throw new AppError("Store not found.", 404);
  }

  const skip = (page - 1) * limit;

  const where = {
    storeId: store.id,
    status: ProductStatus.PUBLISHED,
  };

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        images: { where: { isPrimary: true }, take: 1 },
      },
    }),
    prisma.product.count({ where }),
  ]);

  return {
    products,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

interface ShippingOptionInput {
  name?: string;
  fee: number;
  eta?: string;
  areas?: string[];
  state?: string;
  type?: ShippingOptionType;
  pickupAddress?: string;
  vehicle?: DeliveryVehicle;
}

const PICKUP_DEFAULT_NAME = "Pick up from seller";

const MAX_ZONES_PER_STORE = 100;

// Trims, de-duplicates (case-insensitively) and keeps the seller's order.
const cleanAreas = (areas: string[] = []) => {
  const seen = new Set<string>();
  return areas
    .map((area) => area.trim().replace(/\s+/g, " "))
    .filter((area) => {
      const key = area.toLowerCase();
      if (!area || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

// Shapes a zone for saving: the name defaults to its areas joined, and the
// state is stored under its canonical name when it's a known state.
// Pickup is always free and covers no areas - the buyer comes to the seller.
const toZoneData = (data: ShippingOptionInput) => {
  if (data.type === ShippingOptionType.PICKUP) {
    return {
      type: ShippingOptionType.PICKUP,
      name: data.name?.trim() || PICKUP_DEFAULT_NAME,
      fee: 0,
      eta: data.eta,
      areas: [],
      state: data.state ? findState(data.state)?.name ?? data.state.trim() : undefined,
      pickupAddress: data.pickupAddress?.trim() || undefined,
      vehicle: null,
    };
  }

  const areas = cleanAreas(data.areas);
  const name = data.name?.trim() || areas.join(" / ");

  return {
    type: ShippingOptionType.DELIVERY,
    name,
    fee: data.fee,
    eta: data.eta,
    areas,
    state: data.state ? findState(data.state)?.name ?? data.state.trim() : undefined,
    vehicle: data.vehicle ?? null,
  };
};

const assertZoneCapacity = async (storeId: string, adding: number) => {
  const existing = await prisma.shippingOption.count({ where: { storeId } });

  if (existing + adding > MAX_ZONES_PER_STORE) {
    throw new AppError(
      `A store can have up to ${MAX_ZONES_PER_STORE} shipping zones. Delete or merge some first.`,
      400
    );
  }
};

// The store's address as one line, used where a pickup option has none.
export const storePickupAddress = (store: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
}) => [store.address, store.city, store.state].filter(Boolean).join(", ") || null;

export const createShippingOptionService = async (
  userId: string,
  slug: string,
  data: ShippingOptionInput
) => {
  const store = await getOwnedStoreBySlug(userId, slug);
  await assertZoneCapacity(store.id, 1);

  return prisma.shippingOption.create({
    data: { ...toZoneData(data), storeId: store.id },
  });
};

// Saves several zones at once - e.g. a seller pricing the suggested zones
// for their state in one go.
export const bulkCreateShippingOptionsService = async (
  userId: string,
  slug: string,
  options: ShippingOptionInput[]
) => {
  const store = await getOwnedStoreBySlug(userId, slug);
  await assertZoneCapacity(store.id, options.length);

  return prisma.shippingOption.createManyAndReturn({
    data: options.map((option) => ({ ...toZoneData(option), storeId: store.id })),
  });
};

interface ShippingOptionUpdate extends Partial<Omit<ShippingOptionInput, "eta" | "pickupAddress" | "vehicle">> {
  eta?: string | null;
  pickupAddress?: string | null;
  vehicle?: ShippingOptionInput["vehicle"] | null;
  isArchived?: boolean;
}

export const updateShippingOptionService = async (
  userId: string,
  slug: string,
  optionId: string,
  data: ShippingOptionUpdate
) => {
  const store = await getOwnedStoreBySlug(userId, slug);

  const option = await prisma.shippingOption.findUnique({
    where: { id: optionId },
  });

  if (!option || option.storeId !== store.id) {
    throw new AppError("Shipping option not found.", 404);
  }

  const isPickup = (data.type ?? option.type) === ShippingOptionType.PICKUP;
  const switchingToPickup = isPickup && option.type !== ShippingOptionType.PICKUP;
  const areas = isPickup ? [] : data.areas !== undefined ? cleanAreas(data.areas) : undefined;
  const nextAreas = areas ?? option.areas;
  const name = data.name?.trim() || (areas?.length ? areas.join(" / ") : undefined);

  if (!isPickup && !(name ?? option.name) && nextAreas.length === 0) {
    throw new AppError("Give the zone a name or pick at least one area.", 400);
  }

  return prisma.shippingOption.update({
    where: { id: optionId },
    data: {
      type: data.type,
      name: name ?? (switchingToPickup ? PICKUP_DEFAULT_NAME : undefined),
      // Pickup is always free, whatever was sent.
      fee: isPickup ? 0 : data.fee,
      eta: data.eta,
      areas,
      state: data.state ? findState(data.state)?.name ?? data.state.trim() : undefined,
      pickupAddress: isPickup ? (data.pickupAddress === null ? null : data.pickupAddress?.trim()) : null,
      // Pickup has no vehicle - the buyer collects.
      vehicle: isPickup ? null : data.vehicle,
      isArchived: data.isArchived,
    },
  });
};

export const deleteShippingOptionService = async (
  userId: string,
  slug: string,
  optionId: string
) => {
  const store = await getOwnedStoreBySlug(userId, slug);

  const option = await prisma.shippingOption.findUnique({
    where: { id: optionId },
  });

  if (!option || option.storeId !== store.id) {
    throw new AppError("Shipping option not found.", 404);
  }

  await prisma.shippingOption.delete({
    where: { id: optionId },
  });
};

export const setStoreVerifiedService = async (
  storeId: string,
  isVerified: boolean
) => {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
  });

  if (!store) {
    throw new AppError("Store not found.", 404);
  }

  return prisma.store.update({
    where: { id: storeId },
    data: { isVerified },
  });
};

/**
 * Turns the store's flat delivery rate on (a price, 0 = free) or off (null).
 * Only the price changes - zones still decide where the store delivers, so
 * it needs at least one active delivery zone. Unpaid carts pick it up at
 * checkout; paid orders keep their own price.
 */
export const setFlatDeliveryService = async (userId: string, slug: string, fee: number | null) => {
  const store = await getOwnedStoreBySlug(userId, slug);

  if (fee !== null) {
    const zones = await prisma.shippingOption.count({
      where: { storeId: store.id, isArchived: false, type: ShippingOptionType.DELIVERY },
    });
    if (zones === 0) {
      throw new AppError("Add at least one delivery zone first, so buyers know where you deliver.", 400);
    }
  }

  return prisma.store.update({
    where: { id: store.id },
    data: { flatDeliveryFee: fee === null ? null : Math.round(fee * 100) / 100 },
    select: { id: true, slug: true, flatDeliveryFee: true },
  });
};

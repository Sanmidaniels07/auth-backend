import crypto from "crypto";
import {
  OrderStatus,
  ProductStatus,
  NotificationType,
  OrderEventActor,
  OrderEventType,
  ShippingOptionType,
  DeliveryVehicle,
  TrafficSource,
  GiftStatus,
} from "@prisma/client";

import prisma from "../../prisma/prisma";
import { broadcastOfferUpdate } from "../conversation/conversation.service";
import { AppError } from "../../utils/appError";
import {
  initializePaystackTransaction,
  verifyPaystackTransaction,
  chargeAuthorization,
  estimatePaystackFeeKobo,
  PaystackSplitConfig,
} from "../../utils/paystack";
import {
  validateCouponForOrder,
  redeemCouponService,
} from "../coupon/coupon.service";
import { createNotificationService } from "../notification/notification.service";
import { saveCardFromAuthorization } from "../payment-method/payment-method.service";
import { storePickupAddress } from "../store/store.service";
import { holdPayoutFor, routeViaSplit } from "../../utils/payoutMode";
import { assertWithinReviewLimit } from "../../utils/sellerReview";
import { generateDeliveryCode, recordOrderEvent } from "../order/order-delivery";
import { guestOrderUrl, notifyOrderPaid } from "../order/order-notifications";
import { generateGuestToken, guestAccountFor } from "./guest-account";
import { announceLivePurchase } from "../live/live.service";
import { snapshotOf } from "../../utils/orderItemSnapshot";
import { unitPriceOf, variationLabel } from "../../utils/productOptions";
import { VEHICLE_LABEL, canCarry, requiredVehicle } from "../../utils/deliveryVehicle";
import { referralCommission, referralRewardApplies } from "../../utils/referral";
import { hideContacts } from "../../utils/contactFilter";
import { STOCK_HOLD_TX, SoldOutError, assertStockAvailable } from "../../utils/stockHold";
import { cancelSoldOutOrder } from "./sold-out-refund";
import { GIFT_CLAIM_DAYS } from "../../utils/giftOrders";
import { notifyGiftSent } from "../gift/gift-notifications";
import { withFlatRate } from "../../utils/flatDelivery";

const NAIRA_TO_KOBO = 100;
const LOW_STOCK_THRESHOLD = 5;

interface ShippingSelection {
  storeId: string;
  shippingOptionId: string;
  // The delivery price the buyer was shown.
  expectedFee?: number;
}

export interface SellerNoteInput {
  storeId: string;
  note: string;
}

/**
 * The Paystack split for a payment: each seller's subaccount gets its flat
 * share. Nestly pays Paystack's whole fee out of what's left for the main
 * account (commission, less any coupon). If that can't cover it - a 0%
 * category, a small item with a big delivery fee - the fee is shared by
 * amount instead, so the payment still goes through.
 */
export const paystackSplitFor = (
  totalKobo: number,
  subaccounts: { subaccount: string; share: number }[],
): PaystackSplitConfig | undefined => {
  if (subaccounts.length === 0) return undefined;
  const mainAccountKobo = totalKobo - subaccounts.reduce((sum, s) => sum + s.share, 0);
  return {
    type: "flat",
    currency: "NGN",
    bearer_type: mainAccountKobo >= estimatePaystackFeeKobo(totalKobo) ? "account" : "all-proportional",
    subaccounts,
  };
};

const CART_PRODUCT_INCLUDE = {
  category: true,
  images: true,
  specifications: true,
  options: true,
  variations: { where: { isArchived: false }, select: { id: true } },
} as const;

/** One line a guest wants to buy (their cart is kept in the browser). */
export interface CheckoutLineInput {
  productId: string;
  variationId?: string | null;
  quantity: number;
}

/**
 * A guest's lines in the same shape as a saved cart, so one checkout serves
 * both. Same product + combination twice is merged; unknown items are refused.
 */
const cartFromLines = async (lines: CheckoutLineInput[]) => {
  const merged = new Map<string, CheckoutLineInput>();
  for (const line of lines) {
    const key = `${line.productId}:${line.variationId ?? ""}`;
    const existing = merged.get(key);
    merged.set(key, { ...line, quantity: (existing?.quantity ?? 0) + line.quantity });
  }
  const wanted = Array.from(merged.values());
  const [products, variations] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: wanted.map((line) => line.productId) } },
      include: CART_PRODUCT_INCLUDE,
    }),
    prisma.productVariation.findMany({
      where: { id: { in: wanted.flatMap((line) => (line.variationId ? [line.variationId] : [])) } },
    }),
  ]);
  const items = wanted.map((line) => {
    const product = products.find((p) => p.id === line.productId);
    if (!product) throw new AppError("An item in your cart is no longer on Nestly. Remove it and try again.", 400);
    const variation = line.variationId ? variations.find((v) => v.id === line.variationId) ?? null : null;
    if (line.variationId && (!variation || variation.productId !== product.id)) {
      throw new AppError(`That option of "${product.title}" is no longer available. Choose it again.`, 400);
    }
    return { productId: product.id, quantity: line.quantity, product, variation };
  });
  return { id: null as string | null, items };
};

const buildPendingOrder = async (
  userId: string,
  addressId: string,
  shippingSelections: ShippingSelection[],
  couponCode?: string,
  sellerNotes: SellerNoteInput[] = [],
  deliveryPhone?: string,
  source?: TrafficSource,
  // Guest checkout: the lines come from the browser instead of a saved
  // cart, and the order gets the guest's private tracking token.
  guest?: { lines: CheckoutLineInput[]; accessToken: string },
) => {
  const [user, address, cart] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.address.findUnique({ where: { id: addressId } }),
    guest
      ? cartFromLines(guest.lines)
      : prisma.cart.findUnique({
          where: { userId },
          include: { items: { include: { product: { include: CART_PRODUCT_INCLUDE }, variation: true } } },
        }),
  ]);

  if (!user) {
    throw new AppError("User not found.", 404);
  }

  if (!address || address.userId !== userId) {
    throw new AppError("Address not found.", 404);
  }

  if (!cart || cart.items.length === 0) {
    throw new AppError("Your cart is empty.", 400);
  }

  for (const item of cart.items) {
    if (item.product.status === ProductStatus.UPDATING) {
      throw new AppError(
        `The seller is updating "${item.product.title}". Try again in a few minutes.`,
        400,
      );
    }
    if (item.product.status !== ProductStatus.PUBLISHED) {
      throw new AppError(
        `"${item.product.title}" is no longer available.`,
        400,
      );
    }

    // Products with options are bought as one of their combinations - a
    // line added before the seller added options has to be chosen again.
    if (item.product.variations.length > 0 && !item.variation) {
      throw new AppError(`Choose an option for "${item.product.title}" in your cart.`, 400);
    }

    if (item.variation && (!item.variation.isActive || item.variation.isArchived)) {
      throw new AppError(
        `"${item.product.title}" (${variationLabel(item.product.options, item.variation)}) is no longer available.`,
        400,
      );
    }

    const stock = item.variation ? item.variation.stock : item.product.stock;
    if (item.quantity > stock) {
      throw new AppError(`Not enough stock for "${item.product.title}".`, 400);
    }
  }

  // A combination's own price, else the product's.
  const priceOf = (item: (typeof cart.items)[number]) => unitPriceOf(item.product, item.variation);

  const subtotal = cart.items.reduce(
    (sum, item) => sum + priceOf(item) * item.quantity,
    0,
  );

  // A cart can span multiple stores, and each store may have its own
  // shipping tiers - so shipping is selected and priced per store, not
  // once for the whole order.
  const storeIds = Array.from(
    new Set(cart.items.map((item) => item.product.storeId)),
  );

  const stores = await prisma.store.findMany({
    where: { id: { in: storeIds } },
    include: {
      shippingOptions: { where: { isArchived: false } },
      seller: { select: { userId: true } },
    },
  });

  // Buyers who joined through a store's share link: that store pays less
  // commission on their orders for a while.
  const rewardedStores = new Set(
    stores
      .filter((store) => referralRewardApplies(user, { id: store.id, sellerUserId: store.seller.userId }))
      .map((store) => store.id),
  );
  const commissionOf = (item: (typeof cart.items)[number]) =>
    rewardedStores.has(item.product.storeId)
      ? referralCommission(item.product.category.commissionRate)
      : item.product.category.commissionRate;

  const shippingRows: {
    storeId: string;
    optionName: string;
    fee: number;
    eta: string | null;
    type: ShippingOptionType;
    pickupAddress: string | null;
    vehicle: DeliveryVehicle | null;
    deliveryCode: string;
    paidViaSplit: boolean;
    heldForPayout: boolean;
  }[] = [];

  let deliveryFee = 0;

  for (const store of stores) {
    // A suspended (or rejected) store takes no new orders, even from carts
    // filled before it was taken down.
    if (store.isSuspended) {
      throw new AppError(
        `"${store.name}" isn't selling on Nestly right now. Remove its items from your cart to check out the rest.`,
        400,
      );
    }

    // The buyer needs a way to get the order - at least one delivery zone
    // or a pickup point (pickup on its own is fine).
    if (store.shippingOptions.length === 0) {
      throw new AppError(
        `"${store.name}" hasn't set up delivery or pickup yet, so this can't be ordered right now.` + " Remove it from your cart to check out the rest.",
        400,
      );
    }

    // Only zones whose vehicle can carry everything bought from this store
    // (plus pickup) are on offer.
    const storeProducts = cart.items.filter((item) => item.product.storeId === store.id).map((item) => item.product);
    const needed = requiredVehicle(storeProducts);
    const usable = store.shippingOptions.filter((option) => canCarry(option, needed));

    if (usable.length === 0) {
      const big = storeProducts.find((product) => product.deliveryVehicle === needed);
      throw new AppError(
        `"${store.name}" has no delivery zone that can carry "${big?.title ?? "your items"}" (it needs a ${VEHICLE_LABEL[needed]}). Remove it from your cart or ask the seller.`,
        400,
      );
    }

    const selection = shippingSelections.find((s) => s.storeId === store.id);

    if (!selection) {
      throw new AppError(`Select a shipping option for "${store.name}".`, 400);
    }

    const option = withFlatRate(store.shippingOptions, store.flatDeliveryFee).find(
      (o) => o.id === selection.shippingOptionId,
    );

    if (!option) {
      throw new AppError(`Invalid shipping option for "${store.name}".`, 400);
    }

    // The seller changed their delivery price (e.g. a flat rate) after the
    // buyer saw it: never charge a price they didn't see.
    if (selection.expectedFee !== undefined && Math.abs(selection.expectedFee - option.fee) >= 0.01) {
      const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;
      throw new AppError(
        `Delivery from "${store.name}" is now ${option.fee === 0 ? "free" : naira(option.fee)} (it was ${naira(selection.expectedFee)}). Check your new total and pay again.`,
        409,
      );
    }

    if (!canCarry(option, needed)) {
      throw new AppError(
        `"${option.name}" is by ${option.vehicle ? VEHICLE_LABEL[option.vehicle] : "a smaller vehicle"} - your items from "${store.name}" need a ${VEHICLE_LABEL[needed]}. Choose another delivery option.`,
        400,
      );
    }

    // A store under review: one order's part from them is capped.
    assertWithinReviewLimit(
      store,
      cart.items
        .filter((item) => item.product.storeId === store.id)
        .reduce((sum, item) => sum + priceOf(item) * item.quantity, 0) + option.fee,
    );

    shippingRows.push({
      storeId: store.id,
      optionName: option.name,
      fee: option.fee,
      eta: option.eta,
      type: option.type,
      // Snapshot the collection point so later edits to the store don't
      // change where an existing order is picked up.
      pickupAddress:
        option.type === ShippingOptionType.PICKUP
          ? option.pickupAddress ?? storePickupAddress(store)
          : null,
      vehicle: option.type === ShippingOptionType.PICKUP ? null : option.vehicle,
      // One code per seller in the order - the buyer hands it over when
      // that seller's items arrive.
      deliveryCode: generateDeliveryCode(),
      // The seller does the delivery, so the fee is theirs - it rides along
      // in their split share below when they're eligible for one.
      paidViaSplit: routeViaSplit(store),
      // Hold-then-pay: Nestly pays this seller once the return window
      // closes - always for a store still under review.
      heldForPayout: holdPayoutFor(store),
    });

    deliveryFee += option.fee;
  }

  // Stores with a Paystack subaccount get their net-of-commission share
  // (plus their delivery fee, which carries no commission) routed straight
  // to them via a dynamic split, built fresh for this
  // order - unless that subaccount's bank details changed too recently
  // (see isPayoutAccountEligibleForSplit) or hold-then-pay is on (see
  // utils/payoutMode), in which case they fall back to
  // the manual Payout ledger for now, same as a store with no subaccount
  // at all. This is what lets both flows coexist.
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const netKoboByStore = new Map<string, number>();

  for (const item of cart.items) {
    const store = storeById.get(item.product.storeId);
    if (!store || !routeViaSplit(store)) continue;

    const net =
      priceOf(item) *
      item.quantity *
      (1 - commissionOf(item) / 100);

    netKoboByStore.set(
      store.id,
      (netKoboByStore.get(store.id) ?? 0) + Math.round(net * NAIRA_TO_KOBO),
    );
  }

  for (const row of shippingRows) {
    if (!row.paidViaSplit || row.fee <= 0) continue;

    netKoboByStore.set(
      row.storeId,
      (netKoboByStore.get(row.storeId) ?? 0) + Math.round(row.fee * NAIRA_TO_KOBO),
    );
  }

  // No tax rules exist yet.
  const tax = 0;

  let discountAmount = 0;
  let appliedCouponCode: string | undefined;

  if (couponCode) {
    const validated = await validateCouponForOrder(
      couponCode,
      userId,
      subtotal,
    );
    discountAmount = validated.discountAmount;
    appliedCouponCode = validated.coupon.code;
  }

  const total = subtotal - discountAmount + deliveryFee + tax;

  const split = paystackSplitFor(
    Math.round(total * NAIRA_TO_KOBO),
    Array.from(netKoboByStore, ([storeId, shareKobo]) => ({
      subaccount: storeById.get(storeId)!.paystackSubaccountCode!,
      share: shareKobo,
    })),
  );

  const reference = `NESTLY_${crypto.randomUUID().replace(/-/g, "")}`;

  // Keep only non-empty notes for stores actually in this cart, one each.
  const noteByStore = new Map<string, string>();
  for (const { storeId, note } of sellerNotes) {
    // Contact details go in the delivery phone field, not notes (see
    // utils/contactFilter).
    const text = hideContacts(note.trim()).text;
    if (text && storeIds.includes(storeId)) noteByStore.set(storeId, text);
  }
  const noteRows = Array.from(noteByStore, ([storeId, note]) => ({ storeId, note }));

  // The unpaid order holds its stock while the buyer pays (utils/stockHold).
  const order = await prisma.$transaction(async (tx) => {
    await assertStockAvailable(
      tx,
      userId,
      cart.items.map((item) => ({
        productId: item.productId,
        variationId: item.variation?.id ?? null,
        quantity: item.quantity,
        title: item.product.title,
      })),
    );

    return tx.order.create({
      data: {
        userId,
        addressId,
        status: OrderStatus.PENDING,
        subtotal,
        deliveryFee,
        tax,
        discountAmount,
        couponCode: appliedCouponCode,
        total,
        paymentMethod: "PAYSTACK",
        paymentReference: reference,
        deliveryPhone: deliveryPhone?.trim() || address.phone,
        source,
        guestAccessToken: guest?.accessToken,
        items: {
          create: cart.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: priceOf(item),
            totalPrice: priceOf(item) * item.quantity,
            // Snapshot the category's current commission rate so a later
            // rate change doesn't retroactively affect this order.
            commissionRate: commissionOf(item),
            referralReward: rewardedStores.has(item.product.storeId),
            // What the buyer is paying for - later edits to the listing
            // don't change it.
            ...snapshotOf(item.product),
            variationId: item.variation?.id ?? null,
            variantLabel: item.variation ? variationLabel(item.product.options, item.variation) : null,
            autoPaidViaSplit: (() => {
              const itemStore = storeById.get(item.product.storeId);
              return !!itemStore && routeViaSplit(itemStore);
            })(),
          })),
        },
        shipping: shippingRows.length > 0 ? { create: shippingRows } : undefined,
        sellerNotes: noteRows.length > 0 ? { create: noteRows } : undefined,
      },
      include: { items: true, shipping: true },
    });
  }, STOCK_HOLD_TX);

  return { user, order, reference, total, split };
};

const notifyLowStock = (
  sellerUserId: string,
  productId: string,
  productTitle: string,
  stock: number,
) => {
  createNotificationService(
    sellerUserId,
    "Low stock alert",
    `"${productTitle}" is down to ${stock} unit${
      stock === 1 ? "" : "s"
    } in stock.`,
    NotificationType.ORDER,
    { type: "PRODUCT", id: productId },
  ).catch((error) => {
    console.error("Notification failed:", error);
  });
};

export const finalizeOrderPayment = async (order: {
  id: string;
  userId: string;
  couponCode: string | null;
  paymentLinkId: string | null;
  // Bought during a live - like a payment link, the buyer's cart is untouched.
  liveSessionId?: string | null;
  items: { productId: string; variationId: string | null; quantity: number }[];
}) => {
  // Sent only once the order has really gone through.
  const lowStock: { sellerUserId: string; productId: string; title: string; stock: number }[] = [];

  // A gift link's order: the sender's cart is untouched, and the seller
  // only hears about it once the recipient claims it.
  const gift = await prisma.gift.findUnique({ where: { orderId: order.id }, select: { id: true } });

  // A price agreed in chat on a listed product: the sale comes out of that
  // listing's stock too (the link has its own private copy of the item).
  const offerListing = order.paymentLinkId
    ? (await prisma.offer.findUnique({ where: { paymentLinkId: order.paymentLinkId }, select: { productId: true } }))?.productId ?? null
    : null;

  let updatedOrder;
  try {
    updatedOrder = await prisma.$transaction(async (tx) => {
      if (offerListing) {
        const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0);
        const taken = await tx.product.updateMany({
          where: { id: offerListing, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        // Sold out in the shop meanwhile: cancelled and refunded like any
        // other sold-out payment (named after the item the buyer paid for).
        if (taken.count === 0) throw new SoldOutError(order.items[0].productId);
        const listing = await tx.product.findUniqueOrThrow({
          where: { id: offerListing },
          include: { store: { select: { seller: { select: { userId: true } } } } },
        });
        if (listing.stock <= 0 && listing.status === ProductStatus.PUBLISHED) {
          await tx.product.update({ where: { id: listing.id }, data: { status: ProductStatus.OUT_OF_STOCK } });
        }
        if (listing.stock > 0 && listing.stock <= LOW_STOCK_THRESHOLD) {
          lowStock.push({ sellerUserId: listing.store.seller.userId, productId: listing.id, title: listing.title, stock: listing.stock });
        }
      }

      for (const item of order.items) {
        // Only take stock that's still there. If someone else's payment got
        // the last one first (e.g. this buyer's hold ran out mid-payment),
        // nothing is taken and the order is cancelled and refunded below.
        // The product's stock is the total of its combinations, so both move.
        if (item.variationId) {
          const taken = await tx.productVariation.updateMany({
            where: { id: item.variationId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          });
          if (taken.count === 0) throw new SoldOutError(item.productId);
        }

        const taken = await tx.product.updateMany({
          where: { id: item.productId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (taken.count === 0) throw new SoldOutError(item.productId);

        const updatedProduct = await tx.product.findUniqueOrThrow({
          where: { id: item.productId },
          include: { store: { select: { sellerId: true } } },
        });

        if (
          updatedProduct.stock <= 0 &&
          updatedProduct.status === ProductStatus.PUBLISHED
        ) {
          await tx.product.update({
            where: { id: item.productId },
            data: { status: ProductStatus.OUT_OF_STOCK },
          });
        }

        if (
          updatedProduct.stock > 0 &&
          updatedProduct.stock <= LOW_STOCK_THRESHOLD &&
          updatedProduct.status !== ProductStatus.PRIVATE
        ) {
          const seller = await tx.sellerProfile.findUnique({
            where: { id: updatedProduct.store.sellerId },
          });

          if (seller) {
            lowStock.push({
              sellerUserId: seller.userId,
              productId: updatedProduct.id,
              title: updatedProduct.title,
              stock: updatedProduct.stock,
            });
          }
        }
      }

      // Bought through a payment link or a live, or sent as a gift - the
      // buyer's cart is untouched.
      const cart = order.paymentLinkId || order.liveSessionId || gift
        ? null
        : await tx.cart.findUnique({ where: { userId: order.userId } });

      if (gift) {
        await tx.gift.update({
          where: { id: gift.id },
          data: {
            status: GiftStatus.SENT,
            expiresAt: new Date(Date.now() + GIFT_CLAIM_DAYS * 24 * 60 * 60 * 1000),
          },
        });
      }

      if (cart) {
        await tx.cartItem.deleteMany({
          where: { cartId: cart.id },
        });
      }

      await recordOrderEvent(tx, {
        orderId: order.id,
        type: OrderEventType.PAID,
        actor: OrderEventActor.SYSTEM,
      });

      return tx.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.PAID },
        include: { items: true },
      });
    });
  } catch (error) {
    if (error instanceof SoldOutError) return cancelSoldOutOrder(order.id, error.productId);
    throw error;
  }

  lowStock.forEach((alert) => notifyLowStock(alert.sellerUserId, alert.productId, alert.title, alert.stock));

  // Runs once per order (callers claim the order first), so the buyer and
  // sellers are told exactly once. Gifts: the sender gets their link and the
  // recipient is told; sellers hear when it's claimed.
  if (gift) notifyGiftSent(order.id);
  else notifyOrderPaid(order.id);

  // "Tolu just bought ..." for everyone still watching the live.
  if (order.liveSessionId) {
    announceLivePurchase(order.id).catch((error) => console.error("Live purchase announcement failed:", error));
  }

  if (order.couponCode) {
    const coupon = await prisma.coupon.findUnique({
      where: { code: order.couponCode },
    });

    if (coupon) {
      await redeemCouponService(coupon.id, order.userId, order.id).catch(
        (error) => {
          console.error("Coupon redemption recording failed:", error);
        },
      );
    }
  }

  return updatedOrder;
};

export const initiateCheckoutService = async (
  userId: string,
  addressId: string,
  shippingSelections: ShippingSelection[] = [],
  couponCode?: string,
  sellerNotes: SellerNoteInput[] = [],
  deliveryPhone?: string,
  source?: TrafficSource,
) => {
  const { user, order, reference, total, split } = await buildPendingOrder(
    userId,
    addressId,
    shippingSelections,
    couponCode,
    sellerNotes,
    deliveryPhone,
    source,
  );

  const paystackData = await initializePaystackTransaction({
    email: user.email,
    amountKobo: Math.round(total * NAIRA_TO_KOBO),
    reference,
    callbackUrl: process.env.FRONTEND_URL
      ? `${process.env.FRONTEND_URL}/marketplace/orders`
      : undefined,
    split,
  });

  return {
    order,
    authorizationUrl: paystackData.authorization_url,
    accessCode: paystackData.access_code,
    reference,
  };
};

export const checkoutWithSavedCardService = async (
  userId: string,
  addressId: string,
  savedCardId: string,
  shippingSelections: ShippingSelection[] = [],
  couponCode?: string,
  sellerNotes: SellerNoteInput[] = [],
  deliveryPhone?: string,
  source?: TrafficSource,
) => {
  const savedCard = await prisma.savedCard.findUnique({
    where: { id: savedCardId },
  });

  if (!savedCard || savedCard.userId !== userId) {
    throw new AppError("Saved card not found.", 404);
  }

  const { user, order, reference, total, split } = await buildPendingOrder(
    userId,
    addressId,
    shippingSelections,
    couponCode,
    sellerNotes,
    deliveryPhone,
    source,
  );

  const chargeResult = await chargeAuthorization({
    email: user.email,
    amountKobo: Math.round(total * NAIRA_TO_KOBO),
    reference,
    authorizationCode: savedCard.authorizationCode,
    split,
  });

  if (chargeResult.status !== "success") {
    throw new AppError(
      "Charge was not successful. Please try a different payment method.",
      400,
    );
  }

  return finalizeOrderPayment(order);
};

export const confirmPaymentByReferenceService = async (reference: string) => {
  const order = await prisma.order.findUnique({
    where: { paymentReference: reference },
    include: { items: true },
  });

  if (!order) {
    throw new AppError("Order not found for this payment reference.", 404);
  }

  // Idempotent: a webhook and a manual verify call can both land on the same order.
  if (order.status !== OrderStatus.PENDING) {
    return order;
  }

  const paystackData = await verifyPaystackTransaction(reference);

  if (paystackData.status !== "success") {
    throw new AppError("Payment was not successful.", 400);
  }

  if (Math.round(order.total * NAIRA_TO_KOBO) !== paystackData.amount) {
    throw new AppError("Payment amount mismatch.", 400);
  }

  // Atomically claim the order before finalizing it. A webhook and a manual
  // verify call can both reach this point for the same order almost
  // simultaneously - without this, both would pass the PENDING check above
  // and both would run finalizeOrderPayment, double-decrementing stock.
  // Only the caller whose conditional update actually matches a row wins.
  const claim = await prisma.order.updateMany({
    where: { id: order.id, status: OrderStatus.PENDING },
    data: { status: OrderStatus.PAID },
  });

  if (claim.count === 0) {
    return prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true },
    });
  }

  const updatedOrder = await finalizeOrderPayment(order);

  // Paid through a link from an offer in chat: its card there shows "Paid".
  if (order.paymentLinkId) {
    prisma.offer
      .findUnique({ where: { paymentLinkId: order.paymentLinkId }, select: { id: true } })
      .then((offer) => (offer ? broadcastOfferUpdate(offer.id) : null))
      .catch((error) => console.error("Offer card refresh failed:", error));
  }

  if (paystackData.authorization?.reusable) {
    saveCardFromAuthorization(order.userId, paystackData.authorization).catch(
      (error) => {
        console.error("Saving card failed:", error);
      },
    );
  }

  return updatedOrder;
};

export const verifyCheckoutService = async (
  userId: string,
  reference: string,
) => {
  const order = await prisma.order.findUnique({
    where: { paymentReference: reference },
  });

  if (!order || order.userId !== userId) {
    throw new AppError("Order not found.", 404);
  }

  return confirmPaymentByReferenceService(reference);
};

/**
 * Checkout without an account (the shop cart or Buy now): the guest's lines,
 * who they are and where it goes. Works exactly like a signed-in checkout -
 * several sellers in one payment, delivery per seller, splits, stock holds -
 * behind a guest account. They follow it through a private tracking link.
 */
export const guestCheckoutService = async (data: {
  items: CheckoutLineInput[];
  name: string;
  email: string;
  phone: string;
  address?: string;
  city?: string;
  state?: string;
  shippingSelections: ShippingSelection[];
  sellerNotes?: SellerNoteInput[];
  source?: TrafficSource;
  referralCode?: string;
}) => {
  // Everything is picked up: no address needed.
  const options = await prisma.shippingOption.findMany({
    where: { id: { in: data.shippingSelections.map((s) => s.shippingOptionId) } },
    select: { type: true },
  });
  const allPickup = options.length > 0 && options.every((o) => o.type === ShippingOptionType.PICKUP);
  if (!allPickup && (!data.address || !data.city || !data.state)) {
    throw new AppError("Enter the address, city and state to deliver to.", 400);
  }

  // Checked before an account is made, so a bad cart doesn't leave one behind.
  const preview = await cartFromLines(data.items);
  if (preview.items.length === 0) throw new AppError("Your cart is empty.", 400);

  const user = await guestAccountFor(data);
  const address = await prisma.address.create({
    data: {
      userId: user.id,
      fullName: data.name,
      phone: data.phone,
      address: allPickup ? data.address || "Pickup" : data.address!,
      city: allPickup ? data.city || "-" : data.city!,
      state: allPickup ? data.state || "-" : data.state!,
      country: "Nigeria",
    },
  });

  const accessToken = generateGuestToken();
  const { order, reference, total, split } = await buildPendingOrder(
    user.id,
    address.id,
    data.shippingSelections,
    undefined,
    data.sellerNotes ?? [],
    data.phone,
    data.source,
    { lines: data.items, accessToken },
  );

  const paystackData = await initializePaystackTransaction({
    email: user.email,
    amountKobo: Math.round(total * NAIRA_TO_KOBO),
    reference,
    callbackUrl: process.env.FRONTEND_URL ? guestOrderUrl(accessToken) : undefined,
    split,
  });

  return {
    orderId: order.id,
    reference,
    accessCode: paystackData.access_code,
    authorizationUrl: paystackData.authorization_url,
    total,
    guestToken: accessToken,
  };
};

/**
 * A guest's cart as it stands now (their cart lives in the browser): live
 * prices, what's still available, and each seller's delivery options that
 * can carry their items. Never throws for a bad line - it says what's wrong
 * so the cart page can show it.
 */
export const guestCartQuoteService = async (lines: CheckoutLineInput[]) => {
  const productIds = Array.from(new Set(lines.map((line) => line.productId)));
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    include: {
      images: { orderBy: [{ isPrimary: "desc" }, { id: "asc" }], take: 1 },
      options: { orderBy: { position: "asc" } },
      variations: { where: { isArchived: false } },
      store: {
        include: {
          shippingOptions: { where: { isArchived: false }, orderBy: { fee: "asc" } },
        },
      },
    },
  });

  const quoted = lines.map((line) => {
    const product = products.find((p) => p.id === line.productId);
    if (!product) {
      return { productId: line.productId, variationId: line.variationId ?? null, quantity: line.quantity, problem: "No longer on Nestly", product: null };
    }
    const variation = line.variationId ? product.variations.find((v) => v.id === line.variationId) ?? null : null;
    const stock = variation ? variation.stock : product.stock;
    const problem =
      product.status === ProductStatus.UPDATING
        ? "The seller is updating this - try again in a few minutes"
        : product.status !== ProductStatus.PUBLISHED && product.status !== ProductStatus.OUT_OF_STOCK
        ? "No longer available"
        : product.store.isSuspended
          ? "This shop isn't selling right now"
          : product.variations.length > 0 && !variation
            ? "Choose an option on the product page"
            : variation && !variation.isActive
              ? "This option is no longer available"
              : stock <= 0
                ? "Sold out"
                : line.quantity > stock
                  ? `Only ${stock} left`
                  : null;
    return { productId: product.id, variationId: variation?.id ?? null, quantity: line.quantity, problem, product, variation, stock };
  });

  const items = quoted.map((line) => ({
    productId: line.productId,
    variationId: line.variationId,
    quantity: line.quantity,
    problem: line.problem,
    title: line.product?.title ?? null,
    image: line.product?.images[0]?.url ?? null,
    variantLabel: line.product && line.variation ? variationLabel(line.product.options, line.variation) : null,
    unitPrice: line.product ? unitPriceOf(line.product, line.variation) : 0,
    maxQuantity: Math.max(0, line.stock ?? 0),
    storeId: line.product?.storeId ?? null,
  }));

  // Delivery per seller: options that can carry everything bought from them.
  const storeIds = Array.from(new Set(quoted.flatMap((line) => (line.product ? [line.product.storeId] : []))));
  const stores = storeIds.map((storeId) => {
    const storeLines = quoted.filter((line) => line.product?.storeId === storeId);
    const store = storeLines[0].product!.store;
    const needed = requiredVehicle(storeLines.map((line) => line.product!));
    const usable = withFlatRate(store.shippingOptions.filter((option) => canCarry(option, needed)), store.flatDeliveryFee);
    return {
      id: store.id,
      name: store.name,
      slug: store.slug,
      logo: store.logo,
      isVerified: store.isVerified,
      problem: usable.length === 0 ? "This shop can't deliver these items yet - remove them to check out the rest." : null,
      shippingOptions: usable.map(({ id, name, fee, eta, type, areas, state, vehicle, pickupAddress }) => ({
        id,
        name,
        fee,
        eta,
        type,
        areas,
        state,
        vehicle,
        pickupAddress: type === ShippingOptionType.PICKUP ? pickupAddress ?? storePickupAddress(store) : null,
      })),
    };
  });

  const subtotal = items.filter((item) => !item.problem).reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return { items, stores, subtotal };
};

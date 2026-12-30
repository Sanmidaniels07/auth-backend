import { GiftStatus, OrderItemStatus, OrderRefundStatus, OrderStatus, PayoutMethod, PayoutStatus, Prisma, ReturnRequestStatus } from "@prisma/client";

import prisma from "../../prisma/prisma";
import { estimatePaystackFeeKobo, estimateTransferFee, getPaystackBalance } from "../../utils/paystack";
import { holdPayoutsEnabled, transfersEnabled } from "../../utils/payoutMode";
import { getStoreAvailableBalance, REVENUE_STATUSES } from "../../utils/sellerRevenue";
import { evaluateUnit, UNIT_INCLUDE, UnitState } from "../payout/held-payout.service";
import { orderNumber } from "../order/order-delivery";

// Admin "Money": for every paid order, where the customer's money went -
// the seller's share, Nestly's commission, coupon and Paystack's fee - and
// whether the seller has been paid. Plus what Nestly's Paystack balance is
// made of: money still owed to sellers and buyers vs Nestly's own.
//
// Paystack fees here are estimates (utils/paystack); Paystack charges the
// real ones. Nestly pays the whole payment fee on held and manual orders, and
// on split orders whenever its part covers it (see paystackSplitFor).

const round = (naira: number) => Math.round(naira * 100) / 100;

/** How a seller's part of an order was (or will be) paid. */
type Route = "HELD" | "SPLIT" | "MANUAL";

/** Where the seller's money for one order stands. */
type SellerPayoutState =
  | Exclude<UnitState, "NOTHING_DUE">
  | "SENDING" // Paystack transfer started, not confirmed yet
  | "PAID" // paid out (held orders)
  | "PAID_AT_CHECKOUT" // went straight to the seller's subaccount (split)
  | "MANUAL_LEDGER" // older order, paid by hand from the seller's balance
  | "NOTHING_DUE" // everything refunded or cancelled
  | "GIFT_UNCLAIMED"; // gift not claimed yet - refundable to the sender

// Paid orders, plus paid orders Nestly cancelled (refunded or refund owed).
const FINANCE_ORDER_WHERE: Prisma.OrderWhereInput = {
  OR: [{ status: { in: REVENUE_STATUSES } }, { status: OrderStatus.CANCELLED, refundStatus: { not: null } }],
};

const ORDER_SELECT = {
  id: true,
  createdAt: true,
  status: true,
  total: true,
  subtotal: true,
  deliveryFee: true,
  discountAmount: true,
  couponCode: true,
  refundStatus: true,
  user: { select: { name: true, email: true } },
  gift: { select: { status: true } },
  items: {
    select: {
      status: true,
      totalPrice: true,
      commissionRate: true,
      autoPaidViaSplit: true,
      referralReward: true,
      product: { select: { storeId: true } },
      returnRequests: { select: { status: true } },
    },
  },
  shipping: {
    include: {
      ...UNIT_INCLUDE,
      store: { select: { id: true, name: true, slug: true } },
      payout: { select: { id: true, status: true, method: true, createdAt: true, updatedAt: true } },
    },
  },
} satisfies Prisma.OrderSelect;

type FinanceOrder = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

/** One order's money, split by seller. */
export const orderBreakdown = (order: FinanceOrder, now = new Date()) => {
  const cancelled = order.status === OrderStatus.CANCELLED;
  const giftUnclaimed = order.gift?.status === GiftStatus.SENT;

  const sellers = order.shipping.map((row) => {
    const items = order.items.filter((item) => item.product.storeId === row.storeId);
    const isRefunded = (item: (typeof items)[number]) =>
      cancelled || item.status === OrderItemStatus.CANCELLED || item.returnRequests.some((r) => r.status === ReturnRequestStatus.REFUNDED);
    const kept = items.filter((item) => !isRefunded(item));
    const refundedItems = items.filter(isRefunded);

    const itemsTotal = kept.reduce((sum, item) => sum + item.totalPrice, 0);
    const commission = kept.reduce((sum, item) => sum + (item.totalPrice * item.commissionRate) / 100, 0);
    const deliveryFee = kept.length > 0 ? row.fee : 0;
    const refunded = refundedItems.reduce((sum, item) => sum + item.totalPrice, 0) + (kept.length === 0 ? row.fee : 0);
    const rates = [...new Set(items.map((item) => item.commissionRate))];

    const route: Route = row.heldForPayout ? "HELD" : row.paidViaSplit || items.some((item) => item.autoPaidViaSplit) ? "SPLIT" : "MANUAL";

    let state: SellerPayoutState;
    let paidAt: Date | null = null;
    if (kept.length === 0) state = "NOTHING_DUE";
    else if (giftUnclaimed) state = "GIFT_UNCLAIMED";
    else if (route === "SPLIT") state = "PAID_AT_CHECKOUT";
    else if (route === "MANUAL") state = "MANUAL_LEDGER";
    else if (row.payout?.status === PayoutStatus.PAID) {
      state = "PAID";
      paidAt = row.payout.updatedAt;
    } else if (row.payout?.status === PayoutStatus.PENDING) state = "SENDING";
    else if (row.settledAt) state = "NOTHING_DUE";
    else {
      const unitState = evaluateUnit(row, now).state;
      state = unitState === "NOTHING_DUE" ? "NOTHING_DUE" : unitState;
    }

    return {
      store: row.store,
      route,
      state,
      paidAt,
      paidBy: row.payout ? (row.payout.method === PayoutMethod.TRANSFER ? "Paystack transfer" : "By hand") : null,
      commissionRates: rates,
      referralRate: items.some((item) => item.referralReward),
      itemsTotal: round(itemsTotal),
      commission: round(commission),
      deliveryFee: round(deliveryFee),
      sellerShare: round(itemsTotal - commission + deliveryFee),
      refunded: round(refunded),
    };
  });

  const commission = round(sellers.reduce((sum, s) => sum + s.commission, 0));
  // A refunded order gives its coupon back too.
  const discount = cancelled ? 0 : order.discountAmount;
  const paystackFee = estimatePaystackFeeKobo(Math.round(order.total * 100)) / 100;
  const refunded = cancelled ? order.total : round(sellers.reduce((sum, s) => sum + s.refunded, 0));

  return {
    id: order.id,
    orderNumber: orderNumber(order.id),
    createdAt: order.createdAt,
    status: order.status,
    buyer: order.user,
    giftUnclaimed,
    refundOwed: order.refundStatus === OrderRefundStatus.FAILED,
    customerPaid: round(order.total),
    refunded,
    sellerShare: round(sellers.reduce((sum, s) => sum + s.sellerShare, 0)),
    nestly: {
      commission,
      discount: round(discount),
      couponCode: order.couponCode,
      paystackFee: round(paystackFee),
      net: round(commission - discount - paystackFee),
    },
    sellers,
  };
};

const sinceFor = (days?: number) => (days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : undefined);

const searchWhere = (search?: string): Prisma.OrderWhereInput => {
  const q = search?.trim();
  if (!q) return {};
  const id = q.replace(/^#/, "").toLowerCase();
  return {
    OR: [
      { id: { endsWith: id } },
      { user: { email: { contains: q, mode: "insensitive" } } },
      { user: { name: { contains: q, mode: "insensitive" } } },
      { shipping: { some: { store: { name: { contains: q, mode: "insensitive" } } } } },
    ],
  };
};

/** Orders (newest first) with their money breakdown, and totals for the period. */
export const getAdminFinanceOrdersService = async ({
  page = 1,
  limit = 20,
  search,
  days,
}: {
  page?: number;
  limit?: number;
  search?: string;
  days?: number;
}) => {
  const since = sinceFor(days);
  const where: Prisma.OrderWhereInput = {
    AND: [FINANCE_ORDER_WHERE, searchWhere(search), since ? { createdAt: { gte: since } } : {}],
  };

  const [orders, total, all] = await Promise.all([
    prisma.order.findMany({ where, select: ORDER_SELECT, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit }),
    prisma.order.count({ where }),
    // Totals for the whole period, not just this page.
    prisma.order.findMany({ where, select: ORDER_SELECT }),
  ]);

  const now = new Date();
  const breakdowns = all.map((order) => orderBreakdown(order, now));
  const sum = (pick: (b: (typeof breakdowns)[number]) => number) => round(breakdowns.reduce((acc, b) => acc + pick(b), 0));

  return {
    totals: {
      orders: total,
      customerPaid: sum((b) => b.customerPaid),
      refunded: sum((b) => b.refunded),
      sellerShare: sum((b) => b.sellerShare),
      commission: sum((b) => b.nestly.commission),
      discount: sum((b) => b.nestly.discount),
      paystackFees: sum((b) => b.nestly.paystackFee),
      nestlyNet: sum((b) => b.nestly.net),
    },
    orders: orders.map((order) => orderBreakdown(order, now)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

/**
 * What Nestly's Paystack balance is made of: money owed to sellers (held
 * orders not paid yet, and older orders on the manual ledger), unclaimed
 * gifts and failed refunds owed to buyers - and what's left, Nestly's own.
 */
export const getAdminFinanceSummaryService = async () => {
  const now = new Date();

  const [balance, heldRows, ledgerStores, gifts, refunds, transfers, sending] = await Promise.all([
    getPaystackBalance().catch(() => null),
    prisma.orderShipping.findMany({
      where: {
        heldForPayout: true,
        settledAt: null,
        payoutId: null,
        order: { status: { in: REVENUE_STATUSES }, OR: [{ gift: { is: null } }, { gift: { is: { status: GiftStatus.CLAIMED } } }] },
      },
      include: UNIT_INCLUDE,
    }),
    // Stores with older orders whose money came to Nestly (not split, not held).
    prisma.orderShipping.findMany({
      where: { heldForPayout: false, paidViaSplit: false, order: { status: { in: REVENUE_STATUSES } } },
      distinct: ["storeId"],
      select: { storeId: true },
    }),
    prisma.order.aggregate({ where: { status: { in: REVENUE_STATUSES }, gift: { is: { status: GiftStatus.SENT } } }, _sum: { total: true } }),
    prisma.order.aggregate({ where: { refundStatus: OrderRefundStatus.FAILED }, _sum: { total: true } }),
    prisma.payout.findMany({ where: { method: PayoutMethod.TRANSFER, status: PayoutStatus.PAID }, select: { amount: true } }),
    prisma.payout.aggregate({ where: { status: PayoutStatus.PENDING }, _sum: { amount: true } }),
  ]);

  const owedHeld = { AWAITING_DELIVERY: 0, IN_RETURN_WINDOW: 0, ON_HOLD: 0, READY: 0 };
  for (const row of heldRows) {
    const { state, amount } = evaluateUnit(row, now);
    if (state !== "NOTHING_DUE") owedHeld[state] = round(owedHeld[state] + amount);
  }
  const heldTotal = round(Object.values(owedHeld).reduce((a, b) => a + b, 0));

  const ledger = await Promise.all(ledgerStores.map((s) => getStoreAvailableBalance(s.storeId)));
  const ledgerTotal = round(ledger.reduce((sum, l) => sum + Math.max(0, l.availableBalance), 0));

  const unclaimedGifts = round(gifts._sum.total ?? 0);
  const refundsOwed = round(refunds._sum.total ?? 0);
  const owedTotal = round(heldTotal + ledgerTotal + unclaimedGifts + refundsOwed);

  return {
    holdPayouts: holdPayoutsEnabled(),
    automaticTransfers: transfersEnabled(),
    paystackBalance: balance,
    owed: {
      sellersHeld: heldTotal,
      sellersHeldByState: owedHeld,
      sellersOlderOrders: ledgerTotal,
      unclaimedGifts,
      refundsOwed,
      total: owedTotal,
    },
    // Already left the balance; waiting for Paystack to confirm.
    sendingNow: round(sending._sum.amount ?? 0),
    transferFeesPaid: transfers.reduce((sum, t) => sum + estimateTransferFee(t.amount), 0),
    nestlyCanWithdraw: balance === null ? null : round(Math.max(0, balance - owedTotal)),
  };
};

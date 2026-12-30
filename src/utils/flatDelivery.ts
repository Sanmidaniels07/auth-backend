import { ShippingOptionType } from "@prisma/client";

// A store's flat delivery rate (Store.flatDeliveryFee): when set, every
// delivery zone charges it instead of its own price. Pickup is untouched.
// Zones still decide *where* the store delivers. Use this wherever a zone's
// price is shown to a buyer or charged - paid orders keep their own copy.

export const effectiveZoneFee = (option: { type: ShippingOptionType; fee: number }, flatDeliveryFee: number | null | undefined) =>
  flatDeliveryFee != null && option.type === ShippingOptionType.DELIVERY ? flatDeliveryFee : option.fee;

/** The store's zones with the flat rate applied (same objects otherwise). */
export const withFlatRate = <T extends { type: ShippingOptionType; fee: number }>(options: T[], flatDeliveryFee: number | null | undefined): T[] =>
  flatDeliveryFee == null ? options : options.map((option) => ({ ...option, fee: effectiveZoneFee(option, flatDeliveryFee) }));

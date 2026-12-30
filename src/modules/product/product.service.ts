import { ProductCondition, ProductStatus, ShippingOptionType } from "@prisma/client";

import prisma from "../../prisma/prisma";
import { AppError } from "../../utils/appError";
import { generateUniqueSlug } from "../../utils/slugify";
import { getSellerStore } from "../seller/seller.utils";
import { findState, stateSpellings } from "../../data/nigeria-locations";
import { findArea } from "../../utils/serviceAreas";
import { storeIdsServingArea } from "../seo/seo.service";
import { OPTIONS_INCLUDE, assertValidOptions, saveProductOptions } from "../../utils/productOptions";
import { diffProducts, isDifferentProduct, recordProductRevision, recordStatusChanges } from "../../utils/productHistory";
import { LISTED_STATUSES, UPDATE_COOLDOWN_MS, isBuyerFacingChange, relistDueProducts } from "../../utils/productCooldown";
import { isAdminUser } from "../../utils/isAdmin";
import {
  CreateProductInput,
  UpdateProductInput,
} from "./product.validation";

// Payment-link items (PRIVATE) are managed through the payment-link module,
// so the seller product endpoints below act as if they don't exist.
const NOT_LINK_ITEM = { status: { not: ProductStatus.PRIVATE } };

const PRIMARY_IMAGE_INCLUDE = {
  images: { where: { isPrimary: true }, take: 1 },
};

// Prisma cancels an interactive transaction after 5s by default. Each query
// to the production database is a long round trip, so saving a product
// with photos, specs and options needs more room than that.
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

const FULL_PRODUCT_INCLUDE = {
  images: true,
  specifications: true,
  ...OPTIONS_INCLUDE,
  category: true,
};

export const createProductService = async (
  userId: string,
  data: CreateProductInput
) => {
  const store = await getSellerStore(userId);

  const category = await prisma.category.findUnique({
    where: { id: data.categoryId },
  });

  if (!category) {
    throw new AppError("Category not found.", 404);
  }

  const existingSku = await prisma.product.findUnique({
    where: { sku: data.sku },
  });

  if (existingSku) {
    throw new AppError("SKU already in use.", 400);
  }

  const slug = await generateUniqueSlug(
    data.title,
    async (candidate) => {
      const found = await prisma.product.findUnique({
        where: { slug: candidate },
      });
      return !!found;
    }
  );

  const {
    images,
    specifications,
    options,
    variations,
    categoryId,
    ...fields
  } = data;

  if (options && variations) assertValidOptions(options, variations);

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        ...fields,
        slug,
        storeId: store.id,
        categoryId,
        images: images ? { create: images } : undefined,
        specifications: specifications
          ? { create: specifications }
          : undefined,
      },
    });

    if (options && variations && options.length > 0) {
      const stock = await saveProductOptions(tx, product.id, options, variations);
      if (stock !== null) {
        await tx.product.update({ where: { id: product.id }, data: { stock } });
      }
    }

    return tx.product.findUniqueOrThrow({
      where: { id: product.id },
      include: FULL_PRODUCT_INCLUDE,
    });
  }, TX_OPTIONS);
};

export const updateProductService = async (
  userId: string,
  productId: string,
  data: UpdateProductInput
) => {
  const store = await getSellerStore(userId);

  const product = await prisma.product.findFirst({
    where: { id: productId, ...NOT_LINK_ITEM },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  if (product.storeId !== store.id) {
    throw new AppError(
      "You are not authorized to update this product.",
      403
    );
  }

  if (data.categoryId) {
    const category = await prisma.category.findUnique({
      where: { id: data.categoryId },
    });

    if (!category) {
      throw new AppError("Category not found.", 404);
    }
  }

  if (data.sku && data.sku !== product.sku) {
    const skuTaken = await prisma.product.findFirst({
      where: {
        sku: data.sku,
        NOT: { id: productId },
      },
    });

    if (skuTaken) {
      throw new AppError("SKU already in use.", 400);
    }
  }

  let slug = product.slug;

  if (data.title && data.title !== product.title) {
    slug = await generateUniqueSlug(
      data.title,
      async (candidate) => {
        const found = await prisma.product.findFirst({
          where: {
            slug: candidate,
            NOT: { id: productId },
          },
        });
        return !!found;
      }
    );
  }

  const { images, specifications, options, variations, ...fields } =
    data;

  // Being updated: it goes back on sale by itself when the few minutes are
  // up - "Publish" doesn't skip them.
  if (product.status === ProductStatus.UPDATING && (fields.status === ProductStatus.PUBLISHED || fields.status === ProductStatus.OUT_OF_STOCK)) {
    delete fields.status;
  }

  if (options && variations) assertValidOptions(options, variations);

  // A product with options keeps its stock as the total of its combinations.
  if (!options && fields.stock !== undefined) {
    const hasOptions = await prisma.productVariation.count({ where: { productId, isArchived: false } });
    if (hasOptions > 0) delete fields.stock;
  }

  // Read and compare outside the transaction - it only holds the writes.
  const before = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: FULL_PRODUCT_INCLUDE,
  });

  await prisma.$transaction(async (tx) => {
    if (images) {
      await tx.productImage.deleteMany({
        where: { productId },
      });
    }

    if (specifications) {
      await tx.productSpecification.deleteMany({
        where: { productId },
      });
    }

    await tx.product.update({
      where: { id: productId },
      data: {
        ...fields,
        slug,
        images: images ? { create: images } : undefined,
        specifications: specifications
          ? { create: specifications }
          : undefined,
      },
    });

    // Options are only touched when sent, so editing other details of a
    // product never changes its options. With options, stock is the total
    // of the active combinations.
    if (options && variations) {
      const stock = await saveProductOptions(tx, productId, options, variations);
      if (stock !== null) {
        await tx.product.update({ where: { id: productId }, data: { stock } });
      }
    }

  }, TX_OPTIONS);

  // Sold out at checkout and now restocked: back on sale (unless the
  // seller chose a status in this edit) - back-in-stock alerts follow.
  if (fields.status === undefined) {
    await prisma.product.updateMany({
      where: { id: productId, status: ProductStatus.OUT_OF_STOCK, stock: { gt: 0 } },
      data: { status: ProductStatus.PUBLISHED },
    });
  }

  let after = await prisma.product.findUniqueOrThrow({
    where: { id: productId },
    include: FULL_PRODUCT_INCLUDE,
  });

  // A listed product that now looks or costs different is off the
  // marketplace for a few minutes before buyers see it again (unless the
  // seller moved it to draft or archived it in this edit).
  const changes = diffProducts(before, after);
  const keepsListed = fields.status === undefined || fields.status === ProductStatus.PUBLISHED || fields.status === ProductStatus.OUT_OF_STOCK;
  if (LISTED_STATUSES.includes(before.status) && keepsListed && isBuyerFacingChange(changes, before, after)) {
    after = await prisma.product.update({
      where: { id: productId },
      data: { status: ProductStatus.UPDATING, relistAt: new Date(Date.now() + UPDATE_COOLDOWN_MS) },
      include: FULL_PRODUCT_INCLUDE,
    });
  }

  // Log what changed for admins. Turning the listing into a different
  // product also marks its existing reviews as for an earlier version.
  // The edit is already saved, so a failure here mustn't fail the request.
  if (changes.length === 0) return after;

  const reviewsReset = isDifferentProduct(before, after);
  try {
    await recordProductRevision(prisma, { productId, editedById: userId, changes, reviewsReset });
    if (reviewsReset) {
      return await prisma.product.update({
        where: { id: productId },
        data: { reviewsResetAt: new Date() },
        include: FULL_PRODUCT_INCLUDE,
      });
    }
  } catch (error) {
    console.error(`Recording edit history for product ${productId} failed:`, error);
  }

  return after;
};

export const archiveProductService = async (
  userId: string,
  productId: string
) => {
  const store = await getSellerStore(userId);

  const product = await prisma.product.findFirst({
    where: { id: productId, ...NOT_LINK_ITEM },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  if (product.storeId !== store.id) {
    throw new AppError(
      "You are not authorized to delete this product.",
      403
    );
  }

  return prisma.$transaction(async (tx) => {
    await recordStatusChanges(tx, userId, [product], ProductStatus.ARCHIVED);
    return tx.product.update({
      where: { id: productId },
      data: { status: ProductStatus.ARCHIVED },
    });
  }, TX_OPTIONS);
};

interface ProductFilters {
  page: number;
  limit: number;
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: ProductCondition;
  brand?: string;
  state?: string;
  area?: string;
  sort?: string;
}

export const getProductsService = async (
  filters: ProductFilters
) => {
  const {
    page,
    limit,
    search,
    category,
    minPrice,
    maxPrice,
    condition,
    brand,
    state,
    area,
    sort,
  } = filters;

  const skip = (page - 1) * limit;

  const where: any = {
    status: ProductStatus.PUBLISHED,
    store: { isSuspended: false },
  };

  if (state && area) {
    // Sellers based in or delivering to the area - wherever they are.
    const canonical = findState(state)?.name;
    const known = canonical ? findArea(canonical, area) : null;
    where.storeId = { in: canonical && known ? await storeIdsServingArea(canonical, known) : [] };
  } else if (state) {
    const canonical = findState(state)?.name ?? state;
    where.store.OR = stateSpellings(canonical).map((spelling) => ({
      state: { equals: spelling, mode: "insensitive" },
    }));
  }

  if (search) {
    where.OR = [
      {
        title: {
          contains: search,
          mode: "insensitive",
        },
      },
      {
        description: {
          contains: search,
          mode: "insensitive",
        },
      },
    ];
  }

  if (category) {
    where.category = { slug: category };
  }

  if (condition) {
    where.condition = condition;
  }

  if (brand) {
    where.brand = { equals: brand, mode: "insensitive" };
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {};
    if (minPrice !== undefined) where.price.gte = minPrice;
    if (maxPrice !== undefined) where.price.lte = maxPrice;
  }

  const orderBy =
    sort === "price_asc"
      ? { price: "asc" as const }
      : sort === "price_desc"
      ? { price: "desc" as const }
      : sort === "oldest"
      ? { createdAt: "asc" as const }
      : { createdAt: "desc" as const };

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: {
        ...PRIMARY_IMAGE_INCLUDE,
        category: {
          select: { id: true, name: true, slug: true },
        },
        store: {
          select: { id: true, name: true, slug: true },
        },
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

export const getPublicProductByIdService = async (
  id: string,
  viewerId?: string
) => {
  // An edit's few minutes are up: back on sale now, not at the next job run.
  await relistDueProducts(new Date(), [id]);

  // Sold-out products stay viewable - buyers can ask to be told when
  // they're back - and so do ones being updated (the page says when they
  // can buy again). Listings and search only show PUBLISHED ones.
  const product = await prisma.product.findFirst({
    where: {
      id,
      status: { in: [ProductStatus.PUBLISHED, ProductStatus.OUT_OF_STOCK, ProductStatus.UPDATING] },
    },
    include: {
      ...FULL_PRODUCT_INCLUDE,
      store: {
        select: {
          id: true,
          name: true,
          slug: true,
          city: true,
          state: true,
          brandColor: true,
          isSuspended: true,
          // So buyers can message the seller about this product.
          flatDeliveryFee: true,
          seller: { select: { userId: true } },
          shippingOptions: { where: { isArchived: false }, select: { type: true } },
        },
      },
    },
  });

  // Products of a suspended store are hidden from everyone but admins.
  if (!product || (product.store.isSuspended && !(await isAdminUser(viewerId)))) {
    throw new AppError("Product not found.", 404);
  }

  // canDeliver: the store has a delivery zone or pickup point - without
  // one the product can be viewed but not bought. freeDelivery: the seller
  // set a flat delivery price of ₦0 and delivers somewhere.
  const { shippingOptions, seller, ...store } = product.store;
  const delivers = shippingOptions.some((option) => option.type === ShippingOptionType.DELIVERY);
  return {
    ...product,
    store: {
      ...store,
      sellerUserId: seller.userId,
      canDeliver: shippingOptions.length > 0,
      freeDelivery: delivers && store.flatDeliveryFee === 0,
    },
  };
};

export const getFeaturedProductsService = async (
  limit: number
) => {
  return prisma.product.findMany({
    where: {
      isFeatured: true,
      status: ProductStatus.PUBLISHED,
      store: { isSuspended: false },
    },
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      ...PRIMARY_IMAGE_INCLUDE,
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
  });
};

export const getRelatedProductsService = async (
  productId: string,
  limit: number
) => {
  const product = await prisma.product.findUnique({
    where: { id: productId },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  return prisma.product.findMany({
    where: {
      categoryId: product.categoryId,
      status: ProductStatus.PUBLISHED,
      store: { isSuspended: false },
      NOT: { id: productId },
    },
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      ...PRIMARY_IMAGE_INCLUDE,
      store: {
        select: { id: true, name: true, slug: true },
      },
    },
  });
};

export const getSellerProductsService = async (
  userId: string,
  page: number,
  limit: number,
  status?: ProductStatus
) => {
  const store = await getSellerStore(userId);

  const skip = (page - 1) * limit;

  const where: any = { storeId: store.id, ...NOT_LINK_ITEM };
  if (status) where.status = status;

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        ...PRIMARY_IMAGE_INCLUDE,
        category: {
          select: { id: true, name: true, slug: true },
        },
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

export const bulkUpdateProductStatusService = async (
  userId: string,
  productIds: string[],
  status: ProductStatus
) => {
  const store = await getSellerStore(userId);

  const result = await prisma.$transaction(async (tx) => {
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, storeId: store.id, ...NOT_LINK_ITEM },
      select: { id: true, status: true },
    });
    await recordStatusChanges(tx, userId, products, status);
    // Products being updated go back on sale by themselves - publishing
    // them here doesn't skip their few minutes.
    const skipUpdating = status === ProductStatus.PUBLISHED || status === ProductStatus.OUT_OF_STOCK;
    return tx.product.updateMany({
      where: { id: { in: productIds }, storeId: store.id, ...NOT_LINK_ITEM, ...(skipUpdating ? { status: { not: ProductStatus.UPDATING } } : {}) },
      data: { status, ...(status === ProductStatus.DRAFT || status === ProductStatus.ARCHIVED ? { relistAt: null } : {}) },
    });
  }, TX_OPTIONS);

  return { updatedCount: result.count };
};

export const bulkDeleteProductsService = async (
  userId: string,
  productIds: string[]
) => {
  const store = await getSellerStore(userId);

  const result = await prisma.$transaction(async (tx) => {
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, storeId: store.id, ...NOT_LINK_ITEM },
      select: { id: true, status: true },
    });
    await recordStatusChanges(tx, userId, products, ProductStatus.ARCHIVED);
    return tx.product.updateMany({
      where: { id: { in: productIds }, storeId: store.id, ...NOT_LINK_ITEM },
      data: { status: ProductStatus.ARCHIVED },
    });
  }, TX_OPTIONS);

  return { archivedCount: result.count };
};

const escapeCsvField = (value: unknown) => {
  const str = String(value ?? "");
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportSellerProductsCsvService = async (
  userId: string
) => {
  const store = await getSellerStore(userId);

  const products = await prisma.product.findMany({
    where: { storeId: store.id, ...NOT_LINK_ITEM },
    include: {
      category: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const headers = [
    "id",
    "title",
    "sku",
    "category",
    "price",
    "originalPrice",
    "stock",
    "status",
    "condition",
    "brand",
    "createdAt",
  ];

  const rows = products.map((product) =>
    [
      product.id,
      product.title,
      product.sku,
      product.category.name,
      product.price,
      product.originalPrice ?? "",
      product.stock,
      product.status,
      product.condition,
      product.brand ?? "",
      product.createdAt.toISOString(),
    ]
      .map(escapeCsvField)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\n");
};

export const getSellerProductByIdService = async (
  userId: string,
  productId: string
) => {
  const store = await getSellerStore(userId);

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId: store.id, ...NOT_LINK_ITEM },
    // legacyVariants: old free-form rows the edit form offers to turn into options.
    include: { ...FULL_PRODUCT_INCLUDE, legacyVariants: true },
  });

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  return product;
};

import { Request, Response } from "express";
import { Role, UserStatus, SellerStatus } from "@prisma/client";

import { asyncHandler } from "../../utils/asyncHandlers";
import { apiResponse } from "../../utils/apiResponse";
import { IdParams } from "../../types/request.types";
import { getAdminFinanceOrdersService, getAdminFinanceSummaryService } from "./admin-finance.service";
import {
  updateUserRoleService,
  updateUserStatusService,
  listUsersAdminService,
  listSellersAdminService,
  listProductsAdminService,
  getProductHistoryAdminService,
  setProductFeaturedAdminService,
  updateSellerStatusService,
  setSellerVerifiedService,
  recheckSellerCacService,
  getSellerOpenOrdersService,
} from "./admin.service";
import { getAdminOverviewService } from "./admin-overview.service";

export const setSellerVerified = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const seller = await setSellerVerifiedService(
      req.params.id,
      req.body.isVerified
    );

    res.status(200).json(
      apiResponse(
        seller,
        req.body.isVerified ? "Seller business verified" : "Seller business verification removed"
      )
    );
  }
);

export const recheckSellerCac = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const seller = await recheckSellerCacService(req.params.id);

    res.status(200).json(apiResponse(seller, "CAC number checked"));
  }
);

export const getSellerOpenOrders = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const summary = await getSellerOpenOrdersService(req.params.id);

    res.status(200).json(apiResponse(summary, "Open orders fetched"));
  }
);

export const updateUserRole = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const user = await updateUserRoleService(
      req.user.id,
      req.params.id,
      req.body.role
    );

    res.status(200).json(
      apiResponse(user, "User role updated successfully")
    );
  }
);

export const updateUserStatus = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const user = await updateUserStatusService(
      req.user.id,
      req.params.id,
      req.body.status,
      req.body.reason
    );

    res.status(200).json(
      apiResponse(user, "User status updated successfully")
    );
  }
);

export const listUsersAdmin = asyncHandler(
  async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const search = req.query.search as string;
    const role = req.query.role as Role | undefined;
    const status = req.query.status as UserStatus | undefined;
    const guests = req.query.guests as "all" | "signed_up" | "not_signed_up" | "declined" | undefined;

    const result = await listUsersAdminService({
      page,
      limit,
      search,
      role,
      status,
      guests,
    });

    res.status(200).json(
      apiResponse(result, "Users fetched successfully")
    );
  }
);

export const listSellersAdmin = asyncHandler(
  async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const status = req.query.status as SellerStatus | undefined;

    const result = await listSellersAdminService(
      page,
      limit,
      status,
      req.query.needsReview === "true"
    );

    res.status(200).json(
      apiResponse(result, "Sellers fetched successfully")
    );
  }
);

export const updateSellerStatus = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const seller = await updateSellerStatusService(
      req.params.id,
      req.body.status,
      req.body.reason,
      req.body.rejectMode
    );

    res.status(200).json(
      apiResponse(seller, "Seller status updated successfully")
    );
  }
);

export const listProductsAdmin = asyncHandler(
  async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const search = (req.query.search as string | undefined) || undefined;

    const result = await listProductsAdminService(page, limit, search);

    res.status(200).json(
      apiResponse(result, "Products fetched successfully")
    );
  }
);

export const getProductHistoryAdmin = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const result = await getProductHistoryAdminService(req.params.id, page, limit);

    res.status(200).json(
      apiResponse(result, "Product history fetched successfully")
    );
  }
);

export const setProductFeatured = asyncHandler(
  async (req: Request<IdParams>, res: Response) => {
    const product = await setProductFeaturedAdminService(req.params.id, req.body.isFeatured);

    res.status(200).json(
      apiResponse(product, product.isFeatured ? "Product featured" : "Product no longer featured")
    );
  }
);

export const getAdminOverview = asyncHandler(
  async (req: Request, res: Response) => {
    const days = Number(req.query.days) || 30;
    const overview = await getAdminOverviewService(days);

    res.status(200).json(
      apiResponse(overview, "Overview fetched successfully")
    );
  }
);

export const getAdminFinanceSummary = asyncHandler(async (_req: Request, res: Response) => {
  const summary = await getAdminFinanceSummaryService();
  res.status(200).json(apiResponse(summary, "Money summary fetched successfully"));
});

export const getAdminFinanceOrders = asyncHandler(async (req: Request, res: Response) => {
  const result = await getAdminFinanceOrdersService({
    page: Math.max(1, Number(req.query.page) || 1),
    limit: Math.min(50, Math.max(1, Number(req.query.limit) || 20)),
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    days: req.query.days ? Number(req.query.days) : undefined,
  });
  res.status(200).json(apiResponse(result, "Order money fetched successfully"));
});

/**
 * @swagger
 * tags:
 *   name: Administration
 *   description: Protected APIs
 */

/**
 * @swagger
 * /api/admin/overview:
 *   get:
 *     summary: Platform overview for the admin dashboard
 *     description: >
 *       Admin only. Headline numbers for the last `days` days, with the `days` before them for comparison (`*Prev`):
 *       users (total, new, active, Google sign-ups, verified, suspended, banned); sellers (pending/approved/rejected,
 *       business-verified, ready to sell, new applications, stores); products by status; orders (paid orders, sales
 *       = what buyers paid on orders that went through, Nestly's commission, average order, delivery fees,
 *       payment-link sales, unpaid checkouts past their hold, cancellations, failed refunds to handle); where
 *       sign-ups and paying orders came from (TrafficSource, UNKNOWN before sources were recorded); signed-in
 *       product/store/profile views; a per-day series (Lagos time) of sign-ups, orders and sales; top 5 stores
 *       and products by sales.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: days
 *         schema:
 *           type: string
 *           enum: ["7", "30", "90"]
 *           default: "30"
 *     responses:
 *       200:
 *         description: Overview fetched successfully
 *       403:
 *         description: Not an admin
 */

/**
 * @swagger
 * /api/profile:
 *   get:
 *     summary: Get current user profile
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 */

/**
 * @swagger
 * /api/admin/dashboard:
 *   get:
 *     summary: Admin dashboard
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 */

/**
 * @swagger
 * /api/admin/users/{id}/role:
 *   patch:
 *     summary: Update a user's role
 *     description: Requires authentication and ADMIN role. An admin cannot change their own role - another admin must do it, to avoid a self-lockout with no admins left.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - role
 *             properties:
 *               role:
 *                 type: string
 *                 enum: [USER, ADMIN]
 *     responses:
 *       200:
 *         description: User role updated successfully
 *       400:
 *         description: Cannot change your own role
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: User not found
 */

/**
 * @swagger
 * /api/admin/users:
 *   get:
 *     summary: List all users
 *     description: Requires authentication and ADMIN role. Richer than the public user list - includes email, role, status, verification state, and soft-delete state. Supports search and filtering.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Matches against name, email, or username
 *       - in: query
 *         name: role
 *         schema:
 *           type: string
 *           enum: [USER, ADMIN]
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ACTIVE, SUSPENDED, BANNED]
 *       - in: query
 *         name: guests
 *         description: People who checked out without an account (guestSince set). all; signed_up - went on to make a full account (password or Google); not_signed_up - still a guest; declined - still a guest and said "No thanks" to the account offer. Adds `guestSummary` { total, signedUp, notSignedUp, declined } to the response. Each user has isGuest, guestSince, guestJoinedAt (null for guests who signed up before this was recorded), guestDeclinedAt, signupSource and _count.orders (orders that were paid).
 *         schema:
 *           type: string
 *           enum: [all, signed_up, not_signed_up, declined]
 *     responses:
 *       200:
 *         description: Users fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 */

/**
 * @swagger
 * /api/admin/users/{id}/status:
 *   patch:
 *     summary: Suspend, ban, or reactivate a user
 *     description: Requires authentication and ADMIN role. An admin cannot change their own status - another admin must do it. Suspension/ban is indefinite until an admin sets status back to ACTIVE. Setting a non-ACTIVE status immediately revokes all of the user's sessions, so they will not be able to refresh into a new access token (an already-issued access token can still be used until it naturally expires, up to 15 minutes). A reason is required when suspending or banning. If the user is a seller, their store is automatically suspended (hidden from marketplace browsing and search) along with them, and un-suspended when they're set back to ACTIVE.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [ACTIVE, SUSPENDED, BANNED]
 *               reason:
 *                 type: string
 *                 description: Required when status is SUSPENDED or BANNED
 *     responses:
 *       200:
 *         description: User status updated successfully
 *       400:
 *         description: Cannot change your own status, or missing reason
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: User not found
 */

/**
 * @swagger
 * /api/admin/sellers:
 *   get:
 *     summary: List seller applications
 *     description: Requires authentication and ADMIN role. Defaults to all statuses; filter by status to see only pending applications.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, APPROVED, REJECTED]
 *       - in: query
 *         name: needsReview
 *         description: "true - only quick-start sellers already selling whose store is still underReview (payouts held, orders capped). Each seller's store has underReview and createdAt."
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Sellers fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 */

/**
 * @swagger
 * /api/admin/sellers/{id}/status:
 *   patch:
 *     summary: Approve or reject a seller (or review a quick-start seller)
 *     description: "Requires authentication and ADMIN role. The id is the SellerProfile id, not the user id (use GET /api/admin/sellers to look it up). A newly-created seller profile starts PENDING and cannot create a store or products until approved - the same createStoreService, createProductService, and every other seller-owned action check this status. A reason is required when rejecting. The seller is notified either way. Rejecting starts a 3-day cooldown (tracked via statusUpdatedAt) before the seller can reapply via POST /api/seller/become-seller - see that endpoint's docs for details. Quick-start sellers (POST /api/seller/quick-start) are already APPROVED with a store that is underReview: sending APPROVED for them is the review - the store's underReview is cleared (payouts released as usual, no order cap) and the seller is told; sending REJECTED also suspends their store, so their links and listings stop working, and money still held stays held for admins to refund or release."
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [APPROVED, REJECTED]
 *               reason:
 *                 type: string
 *                 description: Required when status is REJECTED
 *               rejectMode:
 *                 type: string
 *                 enum: [STOP_SALES, FRAUD]
 *                 description: |
 *                   Only when rejecting a seller who has a store (default STOP_SALES). Check GET /sellers/{id}/open-orders first.
 *                   - STOP_SALES: the store is suspended (no new orders) and Store.salesStoppedAt is set - the seller can still fulfil, finish and be paid for the orders already paid (orders, returns and earnings stay open to them). Approving them again later reopens the store.
 *                   - FRAUD: the store is suspended and every one of its items not yet delivered is cancelled and refunded through Paystack (whole order, or just this store's part plus its delivery fee); buyers are emailed. Orders already split to the seller, and refunds Paystack refuses, are left for admins (notified). Money held for delivered items stays held (underReview) - admins can pay it by hand if they decide to.
 *     responses:
 *       200:
 *         description: Seller status updated successfully. For FRAUD, `refunds` - { refunded, refundedAmount, failed, manual }.
 *       400:
 *         description: Missing reason when rejecting
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: Seller profile not found
 */

/**
 * @swagger
 * /api/admin/sellers/{id}/verify:
 *   patch:
 *     summary: Mark a seller's business as CAC-verified (manual check)
 *     description: Requires authentication and ADMIN role. Used after an admin has looked the seller's CAC number up on the CAC public search (search.cac.gov.ng) and confirmed the business exists, is active and matches the store. Sets SellerProfile.isVerified and the store's public isVerified badge together, and notifies the seller when the value changes. Verifying requires the seller to have supplied a CAC number. Changing the CAC number later (PATCH /api/seller, or reapplying) automatically removes the verification.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: SellerProfile id
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - isVerified
 *             properties:
 *               isVerified:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Verification updated
 *       400:
 *         description: Seller has no CAC number to verify
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: Seller profile not found
 */

/**
 * @swagger
 * /api/admin/sellers/{id}/cac-check:
 *   post:
 *     summary: Run the automatic CAC lookup again for a seller
 *     description: Requires authentication and ADMIN role. Looks the seller's CAC number up on the CAC register through Dojah (a paid call on the live keys) and acts on it exactly like when the seller adds a number - an active business whose registered name matches the store is verified automatically and the seller notified; otherwise the result is saved and admins are notified. A verification an admin gave by hand is never removed by this. Returns the seller in the same shape as GET /api/admin/sellers, including cacCheckResult (VERIFIED, AWAITING_STORE, NAME_MISMATCH, INACTIVE, NOT_FOUND, FAILED), cacCheckedName, cacCheckedStatus and cacCheckedAt.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: SellerProfile id
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: CAC number checked
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: CAC number checked
 *               data:
 *                 id: clx123
 *                 cacNumber: RC1261103
 *                 cacCompanyType: COMPANY
 *                 cacCheckResult: NAME_MISMATCH
 *                 cacCheckedName: JOHN DOE LIMITED
 *                 cacCheckedStatus: ACTIVE
 *                 cacCheckedAt: "2026-11-13T10:00:00.000Z"
 *                 isVerified: false
 *       400:
 *         description: Seller has no CAC number to check
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: Seller profile not found
 *       503:
 *         description: Automatic CAC checks aren't configured on this server (no Dojah keys)
 */

/**
 * @swagger
 * /api/admin/products:
 *   get:
 *     summary: List products for admins
 *     description: Requires ADMIN. Products in any status (including drafts and archived), most recently edited first, with `_count.revisions` (saved edits) and `_count.reviews`. `search` matches title, SKU or store name.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Products fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 */

/**
 * @swagger
 * /api/admin/products/{id}/history:
 *   get:
 *     summary: A product's edit history
 *     description: |
 *       Requires ADMIN. Every saved edit to the product, newest first:
 *       - `changes` - [{ field, from, to }] with readable values (e.g. Price "₦2,000" → "₦2,500"). `Photos` holds lists of image URLs, cover first.
 *       - `editedBy` - who saved it (the seller).
 *       - `reviewsReset` - this edit turned the listing into a different product (new category or mostly different title), so earlier reviews are now labelled as for an earlier version.
 *       Stock changes caused by orders are not logged - only edits.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Product history fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - admin role required
 *       404:
 *         description: Product not found
 */

/**
 * @swagger
 * /api/admin/products/{id}/featured:
 *   patch:
 *     summary: Feature or unfeature a product
 *     description: Admin only. Featured products appear in the marketplace's featured sections. Sellers can't feature their own products.
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isFeatured]
 *             properties:
 *               isFeatured:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Product featured / no longer featured
 *       403:
 *         description: Not an admin
 *       404:
 *         description: Product not found
 */

export {};

/**
 * @swagger
 * /api/admin/sellers/{id}/open-orders:
 *   get:
 *     summary: A seller's open orders, before rejecting them
 *     description: Requires ADMIN. The id is the SellerProfile id. Paid orders with something from the seller's store not yet delivered - `openOrders`, `openAmount` (their undelivered items plus delivery fee, naira); what a FRAUD rejection would refund automatically (`refundableOrders`, `refundableAmount` - money Nestly holds) and what would need a person (`manualOrders` - already split to the seller); and `heldAmount`, everything Nestly holds for the store. All zero without a store.
 *     tags:
 *       - Administration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: The summary
 */

/**
 * @swagger
 * /api/admin/finance/summary:
 *   get:
 *     summary: What Nestly's Paystack balance is made of
 *     description: "Requires ADMIN. Live Paystack NGN balance (`paystackBalance`, null if Paystack can't be reached), money in it that isn't Nestly's (`owed` - sellers' held orders by state, older orders on the manual ledger, unclaimed gifts, failed refunds), transfers in flight (`sendingNow`), estimated transfer fees paid so far, and `nestlyCanWithdraw` (balance less everything owed, never below 0)."
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Money summary fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - not an admin
 */

/**
 * @swagger
 * /api/admin/finance/orders:
 *   get:
 *     summary: Every paid order's money breakdown
 *     description: "Requires ADMIN. Newest first. Each order has what the customer paid, refunds, and per seller the items total, commission (rate snapshotted at checkout), delivery fee, seller share, how they're paid (`route` - HELD, SPLIT or MANUAL) and where that stands (`state` - AWAITING_DELIVERY, IN_RETURN_WINDOW, ON_HOLD, READY, SENDING, PAID, PAID_AT_CHECKOUT, MANUAL_LEDGER, NOTHING_DUE, GIFT_UNCLAIMED). `nestly` is commission less coupon less Paystack's estimated fee. `totals` cover every order matching the filters, not just this page."
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           maximum: 50
 *       - in: query
 *         name: search
 *         description: Order number, buyer name or email, or store name
 *         schema:
 *           type: string
 *       - in: query
 *         name: days
 *         schema:
 *           type: string
 *           enum: ["7", "30", "90"]
 *     responses:
 *       200:
 *         description: Order money fetched successfully
 *       400:
 *         description: Invalid query
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Forbidden - not an admin
 */

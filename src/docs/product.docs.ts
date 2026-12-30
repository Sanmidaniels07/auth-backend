/**
 * @swagger
 * tags:
 *   name: Product
 *   description: Product management, browsing, search and discovery
 */

/**
 * @swagger
 * /api/products:
 *   post:
 *     summary: Create a product
 *     description: Creates a product under the authenticated seller's store. Requires authentication, an APPROVED seller profile, and an existing store. Accepts nested images, specifications, and optional options/variations (e.g. Size x Colour, each combination with its own stock and optional price).
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - categoryId
 *               - title
 *               - description
 *               - sku
 *               - price
 *               - stock
 *             properties:
 *               categoryId:
 *                 type: string
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               sku:
 *                 type: string
 *               brand:
 *                 type: string
 *               condition:
 *                 type: string
 *                 enum: [NEW, USED, REFURBISHED]
 *               deliveryVehicle:
 *                 type: string
 *                 enum: [BIKE, CAR, TRUCK]
 *                 default: BIKE
 *                 description: The smallest vehicle that can deliver this product. At checkout buyers only see the store's delivery zones with a vehicle at least this big (plus pickup and zones with no vehicle set).
 *               price:
 *                 type: number
 *               originalPrice:
 *                 type: number
 *               stock:
 *                 type: integer
 *               highlights:
 *                 type: array
 *                 maxItems: 10
 *                 items:
 *                   type: string
 *               images:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     url:
 *                       type: string
 *                     isPrimary:
 *                       type: boolean
 *               specifications:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     name:
 *                       type: string
 *                     value:
 *                       type: string
 *               options:
 *                 type: array
 *                 maxItems: 2
 *                 description: Optional choices buyers make, e.g. Size and Colour (at most 2). Send together with variations; [] removes options. Leave both out to keep the product's options as they are.
 *                 items:
 *                   type: object
 *                   required: [name, values]
 *                   properties:
 *                     name:
 *                       type: string
 *                       example: Size
 *                     values:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example: [Small, Medium, Large]
 *               variations:
 *                 type: array
 *                 description: One per combination of option values. option2 only when there are 2 options. price null/omitted uses the product price. isActive false hides a combination from buyers. With options, the product's stock becomes the total of active combinations. Combinations removed here are deleted, or archived if they already have orders.
 *                 items:
 *                   type: object
 *                   required: [option1, stock]
 *                   properties:
 *                     option1:
 *                       type: string
 *                       example: Large
 *                     option2:
 *                       type: string
 *                       example: Vanilla
 *                     price:
 *                       type: number
 *                       nullable: true
 *                     stock:
 *                       type: integer
 *                     isActive:
 *                       type: boolean
 *     responses:
 *       201:
 *         description: Product created successfully
 *       400:
 *         description: SKU already in use
 *       403:
 *         description: Seller has no store, or seller application is pending/rejected
 *       404:
 *         description: Category not found
 *   get:
 *     summary: List products
 *     description: Public, paginated list of published products. Supports search, category, price range, condition, brand and sort.
 *     tags:
 *       - Product
 *     security: []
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
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *         description: Category slug
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: condition
 *         schema:
 *           type: string
 *           enum: [NEW, USED, REFURBISHED]
 *       - in: query
 *         name: brand
 *         schema:
 *           type: string
 *       - in: query
 *         name: state
 *         description: Store's state, e.g. Lagos or Abuja (any common spelling - "Lagos State", "FCT")
 *         schema:
 *           type: string
 *       - in: query
 *         name: area
 *         description: With state - only stores based in or delivering to this area (a known neighbourhood or LGA, e.g. Lekki). Unknown areas return no products.
 *         schema:
 *           type: string
 *       - in: query
 *         name: sort
 *         schema:
 *           type: string
 *           enum: [newest, oldest, price_asc, price_desc]
 *     responses:
 *       200:
 *         description: Products fetched successfully
 */

/**
 * @swagger
 * /api/products/featured:
 *   get:
 *     summary: Get featured products
 *     description: Returns published products marked as featured (`isFeatured = true`). Public endpoint. Only admins can feature a product (PATCH /api/admin/products/{id}/featured). Only admins can feature a product (PATCH /api/admin/products/{id}/featured).
 *     tags:
 *       - Product
 *     security: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 8
 *     responses:
 *       200:
 *         description: Featured products fetched successfully
 */

/**
 * @swagger
 * /api/products/nearby:
 *   get:
 *     summary: Get products from sellers near a place
 *     description: Public. "Shop near you" - pass an area, city and/or state (free text, e.g. from /api/locations/search or a saved address; at least one is required). Products come closest first - nearby.tier is AREA (seller based in the area), DELIVERS (seller has a delivery zone covering the area, or any area of the city), CITY (based elsewhere in the city) or STATE (based elsewhere in the state). nearby.deliveryFee is the cheapest zone fee to that area that can carry the product, or null. The response also has the resolved location and the product count per tier.
 *     tags:
 *       - Product
 *     security: []
 *     parameters:
 *       - in: query
 *         name: area
 *         schema:
 *           type: string
 *         example: Festac
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         example: Port Harcourt
 *       - in: query
 *         name: state
 *         schema:
 *           type: string
 *         example: Lagos
 *       - in: query
 *         name: category
 *         description: Category slug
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
 *         description: Nearby products fetched successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Nearby products fetched successfully
 *               data:
 *                 products: [{ id: "clx...", title: "Red velvet cake", price: 15000, nearby: { tier: "DELIVERS", deliveryFee: 2500 } }]
 *                 total: 14
 *                 page: 1
 *                 limit: 12
 *                 totalPages: 2
 *                 location: { state: "Lagos", city: null, area: "Festac", label: "Festac, Lagos" }
 *                 tierCounts: { AREA: 3, DELIVERS: 6, CITY: 0, STATE: 5 }
 *       400:
 *         description: No area, city or state provided
 *       404:
 *         description: The location couldn't be matched to a known place
 */

/**
 * @swagger
 * /api/products/me:
 *   get:
 *     summary: Get the authenticated seller's own products
 *     description: Returns all products belonging to the authenticated seller's store, in any status (draft, published, out of stock, archived). Requires authentication and an existing store.
 *     tags:
 *       - Product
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
 *         name: status
 *         schema:
 *           type: string
 *           enum: [DRAFT, PUBLISHED, OUT_OF_STOCK, ARCHIVED]
 *     responses:
 *       200:
 *         description: Your products fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Seller has no store
 */

/**
 * @swagger
 * /api/products/me/{id}:
 *   get:
 *     summary: Get one of the authenticated seller's own products by id
 *     description: Returns a product owned by the authenticated seller regardless of status, for editing. Requires authentication and ownership.
 *     tags:
 *       - Product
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
 *         description: Product fetched successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       404:
 *         description: Product not found
 */

/**
 * @swagger
 * /api/products/me/export:
 *   get:
 *     summary: Export the authenticated seller's products as CSV
 *     description: Requires authentication and an existing store. Returns a text/csv attachment covering every product regardless of status.
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CSV file streamed successfully
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Seller has no store
 */

/**
 * @swagger
 * /api/products/me/bulk-status:
 *   patch:
 *     summary: Bulk update product status
 *     description: Requires authentication. Only updates products owned by the authenticated seller's store; ids not owned by the seller are silently skipped.
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - productIds
 *               - status
 *             properties:
 *               productIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               status:
 *                 type: string
 *                 enum: [DRAFT, PUBLISHED, OUT_OF_STOCK, ARCHIVED]
 *     responses:
 *       200:
 *         description: Products updated successfully, returns updatedCount
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Seller has no store
 */

/**
 * @swagger
 * /api/products/me/bulk-delete:
 *   post:
 *     summary: Bulk archive (soft-delete) products
 *     description: Requires authentication. Only archives products owned by the authenticated seller's store; ids not owned by the seller are silently skipped.
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - productIds
 *             properties:
 *               productIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Products archived successfully, returns archivedCount
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Seller has no store
 */

/**
 * @swagger
 * /api/products/{id}/related:
 *   get:
 *     summary: Get related products
 *     description: Returns other published products in the same category as the given product. Public endpoint.
 *     tags:
 *       - Product
 *     security: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 8
 *     responses:
 *       200:
 *         description: Related products fetched successfully
 *       404:
 *         description: Product not found
 */

/**
 * @swagger
 * /api/products/{id}:
 *   get:
 *     summary: Get a published product by id
 *     description: Public endpoint. Returns products with status PUBLISHED, OUT_OF_STOCK or UPDATING (being updated by the seller - `relistAt` says when it can be bought again; sold-out pages stay viewable so buyers can ask to be told when they're back - see /api/stock-alerts); listings and search only include PUBLISHED. Products of a suspended store return 404, except to admins (send their token), who can still review them - store.isSuspended tells them. `store.sellerUserId` is the seller's user id (to start a chat). `store.canDeliver` is false when the store has no delivery zone and no pickup point - the product can be viewed but not added to a cart. `store.freeDelivery` is true when the seller set a flat delivery price of 0 (and delivers somewhere).
 *     tags:
 *       - Product
 *     security: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Product fetched successfully
 *       404:
 *         description: Product not found
 *   patch:
 *     summary: Update a product
 *     description: "Updates a product owned by the authenticated seller. Requires authentication and ownership. Also used to manage inventory (`stock`) and publishing (`status`) - there are no separate endpoints for these. Providing `images` or `specifications` replaces the existing set entirely; `options` + `variations` (sent together) replace the product's options. While a product has options, a plain `stock` value is ignored - stock is the total of its active combinations. Every save that changes something is logged for admins (see GET /api/admin/products/{id}/history); a new category or a mostly different title also sets `reviewsResetAt`, marking earlier reviews as for an earlier version. Update cooldown: when a listed product (PUBLISHED, OUT_OF_STOCK or UPDATING) changes what buyers judge it by - photos, title, description, price, compare-at price, condition, brand, category, highlights, specifications, options or option prices (not stock) - and the edit keeps it listed, its status becomes UPDATING with `relistAt` 5 minutes later: hidden from listings, carts and checkout until then, then back to PUBLISHED (or OUT_OF_STOCK with no stock). Sellers can't set UPDATING, and publishing an updating product doesn't skip the wait."
 *     tags:
 *       - Product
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
 *             properties:
 *               categoryId:
 *                 type: string
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               sku:
 *                 type: string
 *               brand:
 *                 type: string
 *               condition:
 *                 type: string
 *                 enum: [NEW, USED, REFURBISHED]
 *               deliveryVehicle:
 *                 type: string
 *                 enum: [BIKE, CAR, TRUCK]
 *                 default: BIKE
 *                 description: The smallest vehicle that can deliver this product. At checkout buyers only see the store's delivery zones with a vehicle at least this big (plus pickup and zones with no vehicle set).
 *               status:
 *                 type: string
 *                 enum: [DRAFT, PUBLISHED, OUT_OF_STOCK, ARCHIVED]
 *               price:
 *                 type: number
 *               originalPrice:
 *                 type: number
 *               stock:
 *                 type: integer
 *               highlights:
 *                 type: array
 *                 maxItems: 10
 *                 items:
 *                   type: string
 *               images:
 *                 type: array
 *                 items:
 *                   type: object
 *               specifications:
 *                 type: array
 *                 items:
 *                   type: object
 *               options:
 *                 type: array
 *                 maxItems: 2
 *                 description: Optional choices buyers make, e.g. Size and Colour (at most 2). Send together with variations; [] removes options. Leave both out to keep the product's options as they are.
 *                 items:
 *                   type: object
 *                   required: [name, values]
 *                   properties:
 *                     name:
 *                       type: string
 *                       example: Size
 *                     values:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example: [Small, Medium, Large]
 *               variations:
 *                 type: array
 *                 description: One per combination of option values. option2 only when there are 2 options. price null/omitted uses the product price. isActive false hides a combination from buyers. With options, the product's stock becomes the total of active combinations. Combinations removed here are deleted, or archived if they already have orders.
 *                 items:
 *                   type: object
 *                   required: [option1, stock]
 *                   properties:
 *                     option1:
 *                       type: string
 *                       example: Large
 *                     option2:
 *                       type: string
 *                       example: Vanilla
 *                     price:
 *                       type: number
 *                       nullable: true
 *                     stock:
 *                       type: integer
 *                     isActive:
 *                       type: boolean
 *     responses:
 *       200:
 *         description: Product updated successfully
 *       400:
 *         description: SKU already in use
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Not the owner of this product
 *       404:
 *         description: Product or category not found
 *   delete:
 *     summary: Archive a product
 *     description: Soft-deletes a product owned by the authenticated seller by setting its status to ARCHIVED (products are never hard-deleted, since past orders may reference them). Requires authentication and ownership.
 *     tags:
 *       - Product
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
 *         description: Product archived successfully
 *       401:
 *         description: Unauthorized - no or invalid token
 *       403:
 *         description: Not the owner of this product
 *       404:
 *         description: Product not found
 */

export {};

/**
 * @swagger
 * /api/products/ai-draft/status:
 *   get:
 *     summary: Photo-to-listing availability
 *     description: Whether photo-to-listing is switched on (the server has an ANTHROPIC_API_KEY) and how many tries the signed-in seller has left today (Nigeria time, AI_LISTING_DAILY_LIMIT, default 30). The website hides the button when enabled is false. Requires authentication.
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Status
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Photo-to-listing status
 *               data: { enabled: true, remainingToday: 28 }
 *       401:
 *         description: Not signed in
 *
 * /api/products/ai-draft:
 *   post:
 *     summary: Suggest listing details from product photos
 *     description: |
 *       Sends 1-4 of the seller's already-uploaded product photos (Cloudinary URLs from POST /api/uploads, this account's cloud only) to Claude and returns suggested listing details for the add product form - title, description, category, brand (only if visible), condition, delivery vehicle, highlights and specifications. Nothing is saved; the seller reviews and edits before saving. The price guide is the middle half of live prices in the suggested category on Nestly (shown only with 5+ products), never an AI guess.
 *       Requires authentication, an APPROVED seller profile and a store. Limited per seller per day.
 *     tags:
 *       - Product
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [imageUrls]
 *             properties:
 *               imageUrls:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 4
 *                 items: { type: string, format: uri }
 *           example:
 *             imageUrls: ["https://res.cloudinary.com/<cloud>/image/upload/v1/nestly/posts/abc.jpg"]
 *     responses:
 *       200:
 *         description: Suggestion ready
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Listing suggestion ready
 *               data:
 *                 title: Red Ankara Wrap Dress with Puff Sleeves
 *                 description: A bright red Ankara wrap dress with short puff sleeves...
 *                 categoryId: cm123
 *                 categoryName: Fashion
 *                 brand: ""
 *                 condition: NEW
 *                 deliveryVehicle: BIKE
 *                 highlights: [Bold Ankara print, Adjustable wrap waist]
 *                 specifications: [{ name: Colour, value: Red }]
 *                 priceGuide: { low: 15000, high: 28000, basedOn: 42 }
 *                 remainingToday: 27
 *       400:
 *         description: No photos / more than 4 / not a Nestly-uploaded photo
 *       403:
 *         description: Not an approved seller, or no store yet
 *       422:
 *         description: The photos don't show a product for sale, or couldn't be read
 *       429:
 *         description: Daily tries used up, or the AI service is busy
 *       503:
 *         description: Photo-to-listing is switched off or unavailable - fill in the form by hand
 */

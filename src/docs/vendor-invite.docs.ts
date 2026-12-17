/**
 * @swagger
 * tags:
 *   name: VendorInvite
 *   description: Invite your vendor - a buyer's personal link (/join?invite=CODE) for a vendor they already buy from. The buyer sends it themselves; Nestly never messages anyone.
 */

/**
 * @swagger
 * /api/vendor-invites:
 *   post:
 *     summary: Make an invite link for a vendor
 *     description: Up to 20 a day per account (429 after). Guest accounts must set a password first (403). The website builds the full link and message from `path`.
 *     tags: [VendorInvite]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               vendorLabel:
 *                 type: string
 *                 maxLength: 80
 *                 example: "@tolascakes"
 *                 description: Who it's for, for the buyer's own list. Only the buyer and admins see it.
 *               showName:
 *                 type: boolean
 *                 default: true
 *                 description: Show the buyer's first name on the vendor's page ("Tola invited you").
 *     responses:
 *       201:
 *         description: The invite - { id, code, path, vendorLabel, showName, stage, openCount, openedAt, joinedAt, store, firstSaleAt, createdAt }
 *       429:
 *         description: Daily limit reached
 */

/**
 * @swagger
 * /api/vendor-invites/me:
 *   get:
 *     summary: My invites and how far each got
 *     description: >-
 *       Newest first (up to 200). `stage` is SENT, OPENED (link opened), SIGNED_UP (an account joined through it),
 *       STORE_OPEN (that account opened a shop) or FIRST_SALE (the shop has a paid order) - worked out from real data.
 *       `store` is { name, slug, openedAt } once there's a shop. `summary` is { sent, opened, joined, selling }.
 *     tags: [VendorInvite]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: "{ invites, summary }"
 */

/**
 * @swagger
 * /api/vendor-invites/{id}:
 *   patch:
 *     summary: Change an invite's label or name setting
 *     tags: [VendorInvite]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               vendorLabel:
 *                 type: string
 *                 nullable: true
 *               showName:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: The updated invite
 *       404:
 *         description: Not one of yours
 *   delete:
 *     summary: Remove an unused invite (the link stops working)
 *     description: Invites someone has joined through can't be removed (400).
 *     tags: [VendorInvite]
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
 *         description: Removed
 */

/**
 * @swagger
 * /api/vendor-invites/code/{code}:
 *   get:
 *     summary: What the vendor's page shows
 *     description: Public (rate limited). `inviterFirstName` is the buyer's first name when they allowed it, else null. `from` is CUSTOMER (a buyer's invite) or NESTLY (the Nestly team's). Unknown codes are 404.
 *     tags: [VendorInvite]
 *     parameters:
 *       - in: path
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *           example: K7Q2M9WX
 *     responses:
 *       200:
 *         description: "{ code, inviterFirstName, from }"
 *       404:
 *         description: Not a valid invite
 */

/**
 * @swagger
 * /api/vendor-invites/code/{code}/open:
 *   post:
 *     summary: Count an open of the invite link
 *     description: Public (rate limited). The website calls it at most once a day per browser. Unknown codes are ignored. No personal data is stored.
 *     tags: [VendorInvite]
 *     parameters:
 *       - in: path
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       204:
 *         description: Counted
 */

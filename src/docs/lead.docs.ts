/**
 * @swagger
 * tags:
 *   name: Leads
 *   description: Admin -> Leads - vendors an admin found by hand and is inviting one by one. Each lead has its own invite link, so joined / first sale fill in by themselves. Admins only. Nothing here contacts anyone.
 */

/**
 * @swagger
 * /api/admin/leads:
 *   get:
 *     summary: Leads, filtered, with results
 *     description: >-
 *       `stage` is the admin's own step (FOUND, MESSAGED, REPLIED, NOT_INTERESTED) unless the invite got further
 *       (SIGNED_UP, STORE_OPEN, FIRST_SALE). Due follow-ups come first. `results` covers every lead: `funnel`
 *       { leads, messaged, replied, joined, selling }, `followUpsDue`, and the same funnel by platform, category and
 *       message template (`byPlatform`, `byCategory`, `byTemplate`).
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: stage
 *         schema:
 *           type: string
 *           enum: [FOUND, MESSAGED, REPLIED, NOT_INTERESTED, SIGNED_UP, STORE_OPEN, FIRST_SALE]
 *       - in: query
 *         name: platform
 *         schema:
 *           type: string
 *           enum: [INSTAGRAM, TIKTOK, WHATSAPP, FACEBOOK, X, NAIRALAND, OTHER]
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Search handle, name, category, area, where found and notes
 *       - in: query
 *         name: followUpDue
 *         schema:
 *           type: boolean
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *           maximum: 100
 *     responses:
 *       200:
 *         description: "{ leads, total, page, pages, results }"
 *   post:
 *     summary: Add a lead
 *     description: >-
 *       Give a profile link (instagram.com/tolascakes, tiktok.com/@tola.cakes, wa.me/234..., facebook.com/..., x.com/...,
 *       nairaland.com/...) or a platform + handle. Handles are stored lower-case without "@"; Nigerian WhatsApp numbers
 *       as 234XXXXXXXXXX. The same vendor twice is a 409 naming who added them. Gets its own invite link.
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               link:
 *                 type: string
 *                 example: https://www.instagram.com/tolascakes/
 *               platform:
 *                 type: string
 *                 enum: [INSTAGRAM, TIKTOK, WHATSAPP, FACEBOOK, X, NAIRALAND, OTHER]
 *               handle:
 *                 type: string
 *               name:
 *                 type: string
 *               category:
 *                 type: string
 *                 example: Cakes
 *               state:
 *                 type: string
 *                 example: Lagos
 *               area:
 *                 type: string
 *                 example: Festac
 *               foundWhere:
 *                 type: string
 *                 example: "#lagoscakes"
 *               notes:
 *                 type: string
 *               followUpAt:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       201:
 *         description: The lead
 *       400:
 *         description: No usable link or handle
 *       409:
 *         description: Already on the list
 */

/**
 * @swagger
 * /api/admin/leads/import:
 *   post:
 *     summary: Add up to 500 leads from a spreadsheet
 *     description: The website reads the CSV and sends rows. Rows without a usable link/handle, unknown platforms, repeats in the file and vendors already on the list are skipped and reported by row number. Returns { added, skipped [{ row, reason }] }.
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [rows]
 *             properties:
 *               rows:
 *                 type: array
 *                 maxItems: 500
 *                 items:
 *                   type: object
 *                   properties:
 *                     link: { type: string }
 *                     platform: { type: string, example: instagram }
 *                     handle: { type: string }
 *                     name: { type: string }
 *                     category: { type: string }
 *                     state: { type: string }
 *                     area: { type: string }
 *                     foundWhere: { type: string }
 *                     notes: { type: string }
 *     responses:
 *       200:
 *         description: "{ added, skipped }"
 */

/**
 * @swagger
 * /api/admin/leads/{id}:
 *   patch:
 *     summary: Update a lead (details, step, template used, follow-up date)
 *     description: >-
 *       MESSAGED / REPLIED record when that first happened. `templateId` is the message template used (null = typed by
 *       hand). A `followUpAt` date reminds the admin who set it (in-app notification) when it comes round; null clears it.
 *     tags: [Leads]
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
 *               status:
 *                 type: string
 *                 enum: [FOUND, MESSAGED, REPLIED, NOT_INTERESTED]
 *               templateId:
 *                 type: string
 *                 nullable: true
 *               followUpAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: The lead
 *   delete:
 *     summary: Delete a lead (e.g. the vendor asked) - their invite link stops working
 *     tags: [Leads]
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
 *         description: Deleted
 */

/**
 * @swagger
 * /api/admin/leads/templates:
 *   get:
 *     summary: Message templates ({name} and {link} are filled in by the website)
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: "[{ id, name, body, isActive, _count: { leads } }]"
 *   post:
 *     summary: Add a template
 *     description: The body must contain {link}.
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, body]
 *             properties:
 *               name: { type: string, example: Fashion }
 *               body: { type: string }
 *     responses:
 *       201:
 *         description: The template
 */

/**
 * @swagger
 * /api/admin/leads/templates/{id}:
 *   patch:
 *     summary: Edit or switch off a template
 *     tags: [Leads]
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
 *               name: { type: string }
 *               body: { type: string }
 *               isActive: { type: boolean }
 *     responses:
 *       200:
 *         description: The template
 *   delete:
 *     summary: Delete a template (leads messaged with it count as "typed by hand")
 *     tags: [Leads]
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
 *         description: Deleted
 */

/**
 * @swagger
 * /api/admin/leads/buyer-invites:
 *   get:
 *     summary: Every buyer's vendor invites and how far each got
 *     description: Newest first, with the buyer, label, stage and the shop once there is one. `results` is { sent, buyers, opened, signedUp, joined, selling }.
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: "{ invites, total, page, pages, results }"
 */

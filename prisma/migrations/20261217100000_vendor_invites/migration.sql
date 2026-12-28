-- CreateEnum
CREATE TYPE "LeadPlatform" AS ENUM ('INSTAGRAM', 'TIKTOK', 'WHATSAPP', 'FACEBOOK', 'X', 'NAIRALAND', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('FOUND', 'MESSAGED', 'REPLIED', 'NOT_INTERESTED');

-- CreateTable
CREATE TABLE "VendorInvite" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "invitedById" TEXT,
    "vendorLabel" TEXT,
    "showName" BOOLEAN NOT NULL DEFAULT true,
    "leadId" TEXT,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "joinedUserId" TEXT,
    "joinedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorLead" (
    "id" TEXT NOT NULL,
    "platform" "LeadPlatform" NOT NULL,
    "handle" TEXT NOT NULL,
    "profileUrl" TEXT,
    "name" TEXT,
    "category" TEXT,
    "state" TEXT,
    "area" TEXT,
    "foundWhere" TEXT,
    "notes" TEXT,
    "status" "LeadStatus" NOT NULL DEFAULT 'FOUND',
    "messagedAt" TIMESTAMP(3),
    "repliedAt" TIMESTAMP(3),
    "templateId" TEXT,
    "followUpAt" TIMESTAMP(3),
    "followUpById" TEXT,
    "followUpNotifiedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvite_code_key" ON "VendorInvite"("code");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvite_leadId_key" ON "VendorInvite"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvite_joinedUserId_key" ON "VendorInvite"("joinedUserId");

-- CreateIndex
CREATE INDEX "VendorInvite_invitedById_createdAt_idx" ON "VendorInvite"("invitedById", "createdAt");

-- CreateIndex
CREATE INDEX "VendorLead_status_idx" ON "VendorLead"("status");

-- CreateIndex
CREATE INDEX "VendorLead_followUpAt_followUpNotifiedAt_idx" ON "VendorLead"("followUpAt", "followUpNotifiedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorLead_platform_handle_key" ON "VendorLead"("platform", "handle");

-- AddForeignKey
ALTER TABLE "VendorInvite" ADD CONSTRAINT "VendorInvite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvite" ADD CONSTRAINT "VendorInvite_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "VendorLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvite" ADD CONSTRAINT "VendorInvite_joinedUserId_fkey" FOREIGN KEY ("joinedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorLead" ADD CONSTRAINT "VendorLead_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "LeadTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorLead" ADD CONSTRAINT "VendorLead_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Starter message templates for Admin -> Leads (editable there).
INSERT INTO "LeadTemplate" ("id", "name", "body", "isActive", "createdAt", "updatedAt") VALUES
('lt_starter_general', 'General vendors', 'Hi {name}! I came across your page and really like what you sell. I''m with Nestly, a Nigerian marketplace where customers pay through a secure checkout and you get paid once they receive their order, so buyers who are scared of "pay first" feel safe ordering from you. Opening a shop is free (Nestly only takes a small commission when you sell) and takes about 2 minutes: {link}
Happy to help you set it up if you like!', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('lt_starter_food', 'Food & cakes', 'Hi {name}! Your cakes/food look amazing. I''m with Nestly, a Nigerian marketplace where customers order and pay securely, then give a delivery code when the order reaches them, so nobody gets "scammed" on either side. You set your own delivery areas and fees, or offer pickup. It''s free to open a shop and takes about 2 minutes: {link}
Let me know if you''d like help setting it up!', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

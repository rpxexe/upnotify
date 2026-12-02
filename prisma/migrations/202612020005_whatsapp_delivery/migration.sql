-- CreateEnum
CREATE TYPE "WhatsAppDestinationType" AS ENUM ('PHONE_NUMBER', 'CLOUD_RECIPIENT', 'CHANNEL_OR_GROUP');

-- CreateEnum
CREATE TYPE "ReportDeliveryChannel" AS ENUM ('WHATSAPP');

-- CreateEnum
CREATE TYPE "ReportDeliveryKind" AS ENUM ('DAILY_REPORT', 'TEST_MESSAGE');

-- CreateEnum
CREATE TYPE "ReportDeliveryStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "whatsapp_connections" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'meta_cloud',
    "businessAccountId" TEXT,
    "phoneNumberId" TEXT NOT NULL,
    "displayPhoneNumber" TEXT,
    "encryptedAccessToken" TEXT NOT NULL,
    "tokenLast4" TEXT NOT NULL,
    "webhookVerifyTokenHash" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoDeliveryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_destinations" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "destinationType" "WhatsAppDestinationType" NOT NULL DEFAULT 'PHONE_NUMBER',
    "recipientValue" TEXT NOT NULL,
    "capabilityNotes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_deliveries" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "reportId" TEXT,
    "destinationId" TEXT,
    "channel" "ReportDeliveryChannel" NOT NULL DEFAULT 'WHATSAPP',
    "kind" "ReportDeliveryKind" NOT NULL DEFAULT 'DAILY_REPORT',
    "status" "ReportDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "idempotencyKey" TEXT NOT NULL,
    "recipientSnapshot" TEXT NOT NULL,
    "destinationLabel" TEXT,
    "messagePreview" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "providerResponse" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_connections_workspaceId_key" ON "whatsapp_connections"("workspaceId");

-- CreateIndex
CREATE INDEX "whatsapp_destinations_workspaceId_isActive_idx" ON "whatsapp_destinations"("workspaceId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_destinations_workspaceId_recipientValue_key" ON "whatsapp_destinations"("workspaceId", "recipientValue");

-- CreateIndex
CREATE UNIQUE INDEX "report_deliveries_providerMessageId_key" ON "report_deliveries"("providerMessageId");

-- CreateIndex
CREATE INDEX "report_deliveries_workspaceId_createdAt_idx" ON "report_deliveries"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "report_deliveries_reportId_status_idx" ON "report_deliveries"("reportId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "report_deliveries_workspaceId_idempotencyKey_key" ON "report_deliveries"("workspaceId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "whatsapp_connections" ADD CONSTRAINT "whatsapp_connections_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_destinations" ADD CONSTRAINT "whatsapp_destinations_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "daily_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_deliveries" ADD CONSTRAINT "report_deliveries_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "whatsapp_destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

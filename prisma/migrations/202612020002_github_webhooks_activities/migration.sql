-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "ActivitySource" AS ENUM ('GITHUB');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('GITHUB_PUSH');

-- CreateTable
CREATE TABLE "repository_connections" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'github',
    "externalRepoId" TEXT,
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "defaultBranch" TEXT NOT NULL DEFAULT 'main',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'github',
    "deliveryId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "action" TEXT,
    "signature256" TEXT,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'RECEIVED',
    "workspaceId" TEXT,
    "repositoryId" TEXT,
    "repositoryFullName" TEXT,
    "payloadHash" TEXT NOT NULL,
    "headers" JSONB NOT NULL,
    "payload" JSONB NOT NULL,
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "webhookDeliveryId" TEXT NOT NULL,
    "source" "ActivitySource" NOT NULL DEFAULT 'GITHUB',
    "type" "ActivityType" NOT NULL DEFAULT 'GITHUB_PUSH',
    "externalEventId" TEXT NOT NULL,
    "repositoryFullName" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorEmail" TEXT,
    "authorUsername" TEXT,
    "commitMessage" TEXT NOT NULL,
    "commitUrl" TEXT NOT NULL,
    "commitTimestamp" TIMESTAMP(3) NOT NULL,
    "changedFiles" JSONB NOT NULL,
    "changedFileCount" INTEGER NOT NULL DEFAULT 0,
    "additions" INTEGER,
    "deletions" INTEGER,
    "sourceData" JSONB NOT NULL,
    "summaryTitle" TEXT NOT NULL,
    "summaryBody" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "repository_connections_fullName_idx" ON "repository_connections"("fullName");

-- CreateIndex
CREATE INDEX "repository_connections_externalRepoId_idx" ON "repository_connections"("externalRepoId");

-- CreateIndex
CREATE UNIQUE INDEX "repository_connections_workspaceId_fullName_key" ON "repository_connections"("workspaceId", "fullName");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_deliveryId_key" ON "webhook_deliveries"("deliveryId");

-- CreateIndex
CREATE INDEX "webhook_deliveries_workspaceId_receivedAt_idx" ON "webhook_deliveries"("workspaceId", "receivedAt");

-- CreateIndex
CREATE INDEX "webhook_deliveries_status_receivedAt_idx" ON "webhook_deliveries"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "webhook_deliveries_eventName_status_idx" ON "webhook_deliveries"("eventName", "status");

-- CreateIndex
CREATE INDEX "activities_workspaceId_commitTimestamp_idx" ON "activities"("workspaceId", "commitTimestamp");

-- CreateIndex
CREATE INDEX "activities_repositoryId_commitTimestamp_idx" ON "activities"("repositoryId", "commitTimestamp");

-- CreateIndex
CREATE UNIQUE INDEX "activities_workspaceId_externalEventId_key" ON "activities"("workspaceId", "externalEventId");

-- AddForeignKey
ALTER TABLE "repository_connections" ADD CONSTRAINT "repository_connections_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repository_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repository_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_webhookDeliveryId_fkey" FOREIGN KEY ("webhookDeliveryId") REFERENCES "webhook_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

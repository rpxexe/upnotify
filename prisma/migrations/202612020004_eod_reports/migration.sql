-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'GENERATING', 'GENERATED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReportSection" AS ENUM ('WORK_COMPLETED', 'FIXES_IMPROVEMENTS', 'OTHER_UPDATES');

-- CreateEnum
CREATE TYPE "ReportTriggerSource" AS ENUM ('SCHEDULED', 'MANUAL', 'REGENERATED');

-- AlterTable
ALTER TABLE "workspaces"
  ADD COLUMN "reportEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "reportTime" TEXT NOT NULL DEFAULT '18:00',
  ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'UTC';

-- CreateTable
CREATE TABLE "daily_reports" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "reportDate" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "triggerSource" "ReportTriggerSource" NOT NULL DEFAULT 'SCHEDULED',
    "generatorKind" TEXT NOT NULL DEFAULT 'deterministic',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "markdownBody" TEXT NOT NULL,
    "activityCount" INTEGER NOT NULL DEFAULT 0,
    "commitCount" INTEGER NOT NULL DEFAULT 0,
    "manualEntryCount" INTEGER NOT NULL DEFAULT 0,
    "generationCount" INTEGER NOT NULL DEFAULT 1,
    "generatedByUserId" TEXT,
    "errorMessage" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_report_items" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "section" "ReportSection" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "repositoryFullName" TEXT,
    "sourceActivityIds" JSONB NOT NULL,
    "sourceCommitShas" JSONB,
    "sourceUrls" JSONB,
    "activityCount" INTEGER NOT NULL DEFAULT 1,
    "commitCount" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_report_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_reports_workspaceId_reportDate_idx" ON "daily_reports"("workspaceId", "reportDate");

-- CreateIndex
CREATE INDEX "daily_reports_workspaceId_status_idx" ON "daily_reports"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "daily_reports_workspaceId_reportDate_key" ON "daily_reports"("workspaceId", "reportDate");

-- CreateIndex
CREATE INDEX "daily_report_items_reportId_sortOrder_idx" ON "daily_report_items"("reportId", "sortOrder");

-- CreateIndex
CREATE INDEX "daily_report_items_workspaceId_idx" ON "daily_report_items"("workspaceId");

-- AddForeignKey
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_reports" ADD CONSTRAINT "daily_reports_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_report_items" ADD CONSTRAINT "daily_report_items_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "daily_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_report_items" ADD CONSTRAINT "daily_report_items_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

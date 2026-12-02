-- CreateIndex
CREATE INDEX "workspace_members_workspaceId_role_idx" ON "workspace_members"("workspaceId", "role");

-- CreateIndex
CREATE INDEX "webhook_deliveries_workspaceId_status_receivedAt_idx" ON "webhook_deliveries"("workspaceId", "status", "receivedAt");

-- CreateIndex
CREATE INDEX "report_deliveries_workspaceId_status_createdAt_idx" ON "report_deliveries"("workspaceId", "status", "createdAt");

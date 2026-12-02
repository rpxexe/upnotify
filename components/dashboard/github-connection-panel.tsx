import Link from "next/link";
import { GitBranch, ShieldCheck, Webhook } from "lucide-react";
import { CopyValueButton } from "@/components/dashboard/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function GitHubConnectionPanel({
  webhookUrl,
  webhookSecretConfigured,
  activeRepoCount,
  connectedRepoCount,
  processedDeliveryCount,
  failedDeliveryCount,
  lastReceivedAt,
  showActivityLink = true,
}: {
  webhookUrl: string;
  webhookSecretConfigured: boolean;
  activeRepoCount: number;
  connectedRepoCount: number;
  processedDeliveryCount: number;
  failedDeliveryCount: number;
  lastReceivedAt: string | null;
  showActivityLink?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Webhook className="size-4" />
              GitHub App / Webhook Connection Settings
            </CardTitle>
            <CardDescription>
              Configure a GitHub repository or organization webhook to stream
              verified push events into this workspace via Inngest.
            </CardDescription>
          </div>
          <Badge variant={webhookSecretConfigured ? "default" : "destructive"}>
            {webhookSecretConfigured
              ? "Webhook Secret Active"
              : "GITHUB_WEBHOOK_SECRET Missing"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Payload Webhook Endpoint URL
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground">
              {webhookUrl}
            </code>
            <CopyValueButton value={webhookUrl} label="Copy URL" />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border p-3 text-sm">
            <p className="text-xs text-muted-foreground">Connected Repos</p>
            <p className="mt-1 flex items-center gap-1.5 font-semibold">
              <GitBranch className="size-4 text-muted-foreground" />
              {activeRepoCount} active / {connectedRepoCount} total
            </p>
          </div>
          <div className="rounded-lg border p-3 text-sm">
            <p className="text-xs text-muted-foreground">Webhook Deliveries</p>
            <p className="mt-1 font-semibold">
              {processedDeliveryCount} processed · {failedDeliveryCount} failed
            </p>
          </div>
          <div className="rounded-lg border p-3 text-sm">
            <p className="text-xs text-muted-foreground">Last Delivery</p>
            <p className="mt-1 text-xs font-medium">
              {lastReceivedAt
                ? new Date(lastReceivedAt).toLocaleString()
                : "No events received yet"}
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
          <p className="flex items-center gap-1.5 font-medium text-foreground">
            <ShieldCheck className="size-3.5" />
            Required GitHub Webhook Settings
          </p>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              <strong>Content type:</strong> <code>application/json</code>
            </li>
            <li>
              <strong>Signature verification:</strong> <code>X-Hub-Signature-256</code>{" "}
              signed with server <code>GITHUB_WEBHOOK_SECRET</code>
            </li>
            <li>
              <strong>Trigger events:</strong> Select <code>push</code> (duplicate{" "}
              <code>X-GitHub-Delivery</code> IDs are safely deduplicated)
            </li>
          </ul>
        </div>

        {showActivityLink && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/integrations" />}
            >
              Manage Repositories &amp; Deliveries
            </Button>
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={<Link href="/activity" />}
            >
              Open Work Scratchpad
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

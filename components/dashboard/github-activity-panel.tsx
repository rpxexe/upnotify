"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  GitBranch,
  GitCommit,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";
import {
  connectRepositoryAction,
  disconnectRepositoryAction,
  testRepositoryWebhookAction,
} from "@/actions/github.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ConnectedRepoItem {
  id: string;
  fullName: string;
  defaultBranch: string;
  externalRepoId: string | null;
  isActive: boolean;
}

export interface ActivityFeedItem {
  id: string;
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  authorName: string;
  authorUsername: string | null;
  commitMessage: string;
  commitUrl: string;
  commitTimestamp: string;
  changedFileCount: number;
  additions: number | null;
  deletions: number | null;
  summaryTitle: string;
  summaryBody: string;
  sourceDataJson: string;
}

export interface WebhookDeliveryItem {
  id: string;
  deliveryId: string;
  eventName: string;
  status: string;
  repositoryFullName: string | null;
  attempts: number;
  errorMessage: string | null;
  receivedAt: string;
}

export function ConnectRepositoryForm({
  workspaceId,
  disabled,
}: {
  workspaceId: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fullName, setFullName] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await connectRepositoryAction({
        workspaceId,
        fullName,
        defaultBranch,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setFullName("");
      setSuccess(`Connected ${result.data.fullName} to this workspace.`);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
        <div className="space-y-1">
          <Label htmlFor="repo-fullname" className="sr-only">
            Repository (owner/repo)
          </Label>
          <Input
            id="repo-fullname"
            placeholder="acme/upnotify"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            disabled={disabled || isPending}
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="repo-branch" className="sr-only">
            Default branch
          </Label>
          <Input
            id="repo-branch"
            placeholder="main"
            value={defaultBranch}
            onChange={(e) => setDefaultBranch(e.target.value)}
            disabled={disabled || isPending}
            required
          />
        </div>
        <Button type="submit" disabled={disabled || isPending}>
          <Plus className="size-4" />
          Connect repo
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {success && (
        <p className="text-xs text-emerald-600 dark:text-emerald-400">
          {success}
        </p>
      )}
    </form>
  );
}

export function ConnectedRepositoriesList({
  workspaceId,
  repositories,
  canManage,
}: {
  workspaceId: string;
  repositories: ConnectedRepoItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingAction, setPendingAction] = useState<{
    repositoryId: string;
    type: "test" | "disconnect";
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  if (repositories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No GitHub repositories mapped to this workspace yet.
      </p>
    );
  }

  function handleTestWebhook(repo: ConnectedRepoItem) {
    setFeedback(null);
    setPendingAction({ repositoryId: repo.id, type: "test" });

    startTransition(async () => {
      try {
        const res = await testRepositoryWebhookAction({
          workspaceId,
          repositoryId: repo.id,
        });
        if (!res.ok) {
          setFeedback({ type: "error", message: res.error.message });
          return;
        }
        setFeedback({
          type: "success",
          message: `Test webhook (${res.data.event}) acknowledged for ${res.data.repositoryFullName} (delivery ${res.data.deliveryId}).`,
        });
        router.refresh();
      } finally {
        setPendingAction(null);
      }
    });
  }

  function handleDisconnect(repo: ConnectedRepoItem) {
    setFeedback(null);
    setPendingAction({ repositoryId: repo.id, type: "disconnect" });

    startTransition(async () => {
      try {
        const res = await disconnectRepositoryAction({
          workspaceId,
          repositoryId: repo.id,
        });
        if (!res.ok) {
          setFeedback({ type: "error", message: res.error.message });
          return;
        }
        router.refresh();
      } finally {
        setPendingAction(null);
      }
    });
  }

  return (
    <div className="space-y-3">
      {feedback && (
        <div
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              : "rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
          }
        >
          {feedback.message}
        </div>
      )}

      <div className="space-y-2">
        {repositories.map((repo) => {
          const isTesting =
            isPending &&
            pendingAction?.repositoryId === repo.id &&
            pendingAction.type === "test";

          return (
            <div
              key={repo.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            >
              <div className="flex items-center gap-2.5">
                <GitBranch className="size-4 text-muted-foreground" />
                <div>
                  <p className="font-mono font-medium">{repo.fullName}</p>
                  <p className="text-xs text-muted-foreground">
                    Default branch: {repo.defaultBranch}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge variant={repo.isActive ? "secondary" : "outline"}>
                  {repo.isActive ? "Active" : "Inactive"}
                </Badge>
                {canManage && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPending || !repo.isActive}
                      aria-label={`Test webhook for ${repo.fullName}`}
                      onClick={() => handleTestWebhook(repo)}
                    >
                      <Webhook className="size-3.5" />
                      {isTesting ? "Testing..." : "Test webhook"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isPending}
                      aria-label={`Disconnect ${repo.fullName}`}
                      onClick={() => handleDisconnect(repo)}
                    >
                      <Trash2 className="size-4 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ActivityFeedList({ items }: { items: ActivityFeedItem[] }) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No GitHub push activities recorded yet. Configure your GitHub webhook to
        point to <code className="font-mono">/api/webhooks/github</code>.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.id} className="space-y-2 rounded-lg border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="font-medium text-foreground">{item.summaryTitle}</p>
              <p className="text-sm text-muted-foreground">
                {item.summaryBody}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono">
                {item.branch}
              </Badge>
              <a
                href={item.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-xs text-primary underline"
              >
                <GitCommit className="size-3.5" />
                {item.commitSha.slice(0, 7)}
                <ExternalLink className="size-3" />
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>Author: {item.authorUsername || item.authorName}</span>
            <span>Files: {item.changedFileCount}</span>
            {item.additions !== null && item.deletions !== null && (
              <span>
                +{item.additions} / -{item.deletions}
              </span>
            )}
            <span>{new Date(item.commitTimestamp).toLocaleString()}</span>
          </div>

          <details className="rounded-md bg-muted/40 p-2 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              Original GitHub source data
            </summary>
            <pre className="mt-2 max-h-60 overflow-auto font-mono text-[11px]">
              {item.sourceDataJson}
            </pre>
          </details>
        </div>
      ))}
    </div>
  );
}

export function WebhookDeliveriesList({
  deliveries,
}: {
  deliveries: WebhookDeliveryItem[];
}) {
  if (deliveries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No webhook deliveries recorded for this workspace yet.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {deliveries.map((d) => (
        <div
          key={d.id}
          className="flex flex-col justify-between gap-2 rounded-lg border p-3 text-xs sm:flex-row sm:items-center"
        >
          <div className="space-y-0.5">
            <p className="font-mono font-medium">{d.deliveryId}</p>
            <p className="text-muted-foreground">
              {d.eventName} · {d.repositoryFullName ?? "unmapped"} · attempts:{" "}
              {d.attempts}
            </p>
            {d.errorMessage && (
              <p className="text-destructive">{d.errorMessage}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant={
                d.status === "PROCESSED"
                  ? "default"
                  : d.status === "FAILED"
                    ? "destructive"
                    : "secondary"
              }
            >
              {d.status}
            </Badge>
            <span className="text-muted-foreground">
              {new Date(d.receivedAt).toLocaleString()}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

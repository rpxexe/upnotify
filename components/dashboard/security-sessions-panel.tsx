"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Laptop, MailCheck, RefreshCw, ShieldAlert } from "lucide-react";
import {
  resendVerificationEmailAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  rotateSessionAction,
} from "@/actions/auth.actions";
import { updateWorkspaceAction } from "@/actions/workspace.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ActiveSessionItem {
  id: string;
  isCurrent: boolean;
  deviceLabel: string | null;
  ipAddress: string | null;
  lastSeenAt: string;
  lastRotatedAt: string;
  expiresAt: string;
}

export function EmailVerificationBanner({
  email,
  emailVerifiedAt,
}: {
  email: string;
  emailVerifiedAt: string | null;
}) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (emailVerifiedAt) {
    return (
      <div className="flex items-center justify-between rounded-lg border p-3 text-sm">
        <div className="flex items-center gap-2">
          <MailCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            Email <span className="font-medium">{email}</span> is verified.
          </span>
        </div>
        <Badge variant="secondary">Verified</Badge>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <p className="font-medium text-foreground">
            Verify your email address ({email})
          </p>
          <p className="text-xs text-muted-foreground">
            Confirm ownership of your email for account recovery and team
            invites.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={() => {
            setError(null);
            setMessage(null);
            startTransition(async () => {
              const result = await resendVerificationEmailAction();
              if (!result.ok) {
                setError(result.error.message);
                return;
              }
              setMessage("Verification email requested.");
              setPreviewPath(result.data.devPreviewPath ?? null);
            });
          }}
        >
          {isPending ? "Sending..." : "Send verification email"}
        </Button>
      </div>

      {message && <p className="text-xs text-muted-foreground">{message}</p>}
      {previewPath && (
        <Link
          href={previewPath}
          className="block break-all font-mono text-xs text-primary underline"
        >
          Dev verification link: {previewPath}
        </Link>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function RenameWorkspaceForm({
  workspaceId,
  initialName,
  disabled,
}: {
  workspaceId: string;
  initialName: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await updateWorkspaceAction({ workspaceId, name });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="rename-workspace">Active workspace name</Label>
        <div className="flex gap-2">
          <Input
            id="rename-workspace"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={disabled || isPending}
            required
          />
          <Button type="submit" disabled={disabled || isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {saved && (
        <p className="text-xs text-emerald-600 dark:text-emerald-400">
          Workspace name updated.
        </p>
      )}
    </form>
  );
}

export function SecuritySessionsPanel({
  sessions,
}: {
  sessions: ActiveSessionItem[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleRotate() {
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      const result = await rotateSessionAction();
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setStatusMessage("Current session token rotated.");
      router.refresh();
    });
  }

  function handleRevoke(sessionId: string) {
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      const result = await revokeSessionAction({ sessionId });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (result.data.revokedCurrent) {
        router.push("/sign-in");
        router.refresh();
        return;
      }
      setStatusMessage("Session revoked.");
      router.refresh();
    });
  }

  function handleRevokeOthers() {
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      const result = await revokeOtherSessionsAction();
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setStatusMessage(
        `Revoked ${result.data.revokedCount} other session(s).`
      );
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={handleRotate}
          >
            <RefreshCw className="size-3.5" />
            Rotate current session
          </Button>
          {sessions.length > 1 && (
            <Button
              variant="destructive"
              size="sm"
              disabled={isPending}
              onClick={handleRevokeOthers}
            >
              <ShieldAlert className="size-3.5" />
              Revoke other sessions
            </Button>
          )}
        </div>
      </div>

      {statusMessage && (
        <p className="text-xs text-emerald-600 dark:text-emerald-400">
          {statusMessage}
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}

      <div className="space-y-2">
        {sessions.map((item) => (
          <div
            key={item.id}
            className="flex flex-col justify-between gap-3 rounded-lg border p-3 sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <Laptop className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="space-y-0.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium">
                    {item.deviceLabel ?? "Unknown device"}
                  </span>
                  {item.isCurrent && <Badge>Current</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">
                  IP: {item.ipAddress ?? "unavailable"} · Last seen:{" "}
                  {new Date(item.lastSeenAt).toLocaleString()}
                </p>
                <p className="text-xs text-muted-foreground">
                  Rotated: {new Date(item.lastRotatedAt).toLocaleString()} ·
                  Expires: {new Date(item.expiresAt).toLocaleDateString()}
                </p>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => handleRevoke(item.id)}
            >
              {item.isCurrent ? "Sign out" : "Revoke"}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

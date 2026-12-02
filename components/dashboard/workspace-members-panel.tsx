"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Trash2, UserPlus } from "lucide-react";
import {
  addWorkspaceMemberAction,
  removeWorkspaceMemberAction,
  switchWorkspaceAction,
  updateWorkspaceMemberRoleAction,
} from "@/actions/workspace.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";

export interface MemberItem {
  id: string;
  userId: string;
  role: WorkspaceRole;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

interface WorkspaceMembersPanelProps {
  workspaceId: string;
  workspaceName: string;
  currentUserId: string;
  currentUserRole: WorkspaceRole;
  members: MemberItem[];
}

export function WorkspaceMembersPanel({
  workspaceId,
  workspaceName,
  currentUserId,
  currentUserRole,
  members,
}: WorkspaceMembersPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("MEMBER");
  const [memberSearch, setMemberSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredMembers = members.filter((m) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.user.name.toLowerCase().includes(q) ||
      m.user.email.toLowerCase().includes(q) ||
      m.role.toLowerCase().includes(q)
    );
  });

  const canManage = currentUserRole === "OWNER" || currentUserRole === "ADMIN";
  const assignableRoles: WorkspaceRole[] =
    currentUserRole === "OWNER"
      ? ["OWNER", "ADMIN", "MEMBER", "VIEWER"]
      : ["MEMBER", "VIEWER"];

  function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const result = await addWorkspaceMemberAction({
        workspaceId,
        email,
        role,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setEmail("");
      setSuccess("Member added to workspace.");
      router.refresh();
    });
  }

  function handleRoleChange(memberUserId: string, nextRole: WorkspaceRole) {
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await updateWorkspaceMemberRoleAction({
        workspaceId,
        memberUserId,
        role: nextRole,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSuccess("Member role updated.");
      router.refresh();
    });
  }

  function handleRemove(memberUserId: string) {
    setError(null);
    setSuccess(null);
    startTransition(async () => {
      const result = await removeWorkspaceMemberAction({
        workspaceId,
        memberUserId,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSuccess("Member removed.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {canManage && (
        <form onSubmit={handleAddMember} className="space-y-3 rounded-lg border p-4">
          <p className="text-sm font-medium">
            Add member to {workspaceName}
          </p>
          <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto]">
            <div className="space-y-1">
              <Label htmlFor="member-email" className="sr-only">
                Member email
              </Label>
              <Input
                id="member-email"
                type="email"
                placeholder="teammate@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isPending}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="member-role" className="sr-only">
                Role
              </Label>
              <select
                id="member-role"
                value={role}
                onChange={(e) => setRole(e.target.value as WorkspaceRole)}
                disabled={isPending}
                className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {assignableRoles.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" disabled={isPending}>
              <UserPlus className="size-4" />
              Add member
            </Button>
          </div>
        </form>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      {success && (
        <p className="text-sm text-emerald-600 dark:text-emerald-400">
          {success}
        </p>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <p className="text-xs font-medium text-muted-foreground">
            {filteredMembers.length} of {members.length} member(s)
          </p>
          <Input
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Search members or roles..."
            className="h-8 w-56 text-xs"
            aria-label="Search workspace members"
          />
        </div>

        {filteredMembers.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            No workspace members match your search.
          </p>
        ) : (
          filteredMembers.map((member) => {
          const isSelf = member.userId === currentUserId;
          const actorCanModify =
            currentUserRole === "OWNER" ||
            (currentUserRole === "ADMIN" &&
              (member.role === "MEMBER" || member.role === "VIEWER"));

          return (
            <div
              key={member.id}
              className="flex flex-col justify-between gap-3 rounded-lg border p-3 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">
                    {member.user.name}
                  </span>
                  {isSelf && <Badge variant="secondary">You</Badge>}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {member.user.email}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {actorCanModify ? (
                  <select
                    aria-label={`Role for ${member.user.email}`}
                    value={member.role}
                    onChange={(e) =>
                      handleRoleChange(
                        member.userId,
                        e.target.value as WorkspaceRole
                      )
                    }
                    disabled={isPending}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-medium outline-none focus-visible:border-ring"
                  >
                    {assignableRoles.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Badge variant="outline">{member.role}</Badge>
                )}

                {(actorCanModify || isSelf) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => handleRemove(member.userId)}
                    disabled={isPending}
                    aria-label={`Remove ${member.user.email}`}
                  >
                    <Trash2 className="size-4 text-muted-foreground hover:text-destructive" />
                  </Button>
                )}
              </div>
            </div>
          );
        })
        )}
      </div>
    </div>
  );
}

export function SwitchWorkspaceButton({
  workspaceId,
  isActive,
}: {
  workspaceId: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  if (isActive) {
    return <Badge>Active</Badge>;
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() => {
        startTransition(async () => {
          const result = await switchWorkspaceAction({ workspaceId });
          if (result.ok) {
            router.refresh();
          }
        });
      }}
    >
      {isPending ? "Switching..." : "Switch"}
    </Button>
  );
}

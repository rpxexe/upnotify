"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { switchWorkspaceAction } from "@/actions/workspace.actions";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";

export interface WorkspaceOption {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  memberCount: number;
}

interface WorkspaceSwitcherProps {
  workspaces: WorkspaceOption[];
  activeWorkspace: WorkspaceOption | null;
  isAuthenticated: boolean;
}

export function WorkspaceSwitcher({
  workspaces,
  activeWorkspace,
  isAuthenticated,
}: WorkspaceSwitcherProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSwitch(workspaceId: string) {
    if (workspaceId === activeWorkspace?.id) return;
    setErrorMessage(null);
    startTransition(async () => {
      const result = await switchWorkspaceAction({ workspaceId });
      if (!result.ok) {
        setErrorMessage(result.error.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={isPending}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-background px-2.5 py-2 text-left text-sm transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Building2 className="size-3.5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-medium leading-none">
                {activeWorkspace?.name ?? "Default Workspace"}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground leading-none">
                {activeWorkspace
                  ? `/${activeWorkspace.slug}`
                  : isAuthenticated
                    ? "No workspace selected"
                    : "Sign in to select"}
              </p>
            </div>
          </div>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>

        <DropdownMenuContent className="w-60" align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
            {workspaces.length > 0 ? (
              workspaces.map((workspace) => {
                const isActive = workspace.id === activeWorkspace?.id;
                return (
                  <DropdownMenuItem
                    key={workspace.id}
                    onClick={() => handleSwitch(workspace.id)}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{workspace.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        /{workspace.slug}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary" className="text-[10px]">
                        {workspace.role}
                      </Badge>
                      {isActive && <Check className="size-3.5 text-primary" />}
                    </div>
                  </DropdownMenuItem>
                );
              })
            ) : (
              <div className="px-2 py-2 text-xs text-muted-foreground">
                {isAuthenticated
                  ? "No workspaces yet."
                  : "Sign in to load your workspaces."}
              </div>
            )}
          </DropdownMenuGroup>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            render={
              <Link
                href={isAuthenticated ? "/workspaces" : "/sign-in"}
                className="flex items-center gap-2"
              />
            }
          >
            <Plus className="size-4" />
            <span>
              {isAuthenticated ? "Manage workspaces" : "Sign in to continue"}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {errorMessage && (
        <p className="px-1 text-xs text-destructive">{errorMessage}</p>
      )}
    </div>
  );
}

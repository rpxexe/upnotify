"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Menu, ShieldCheck } from "lucide-react";
import { SidebarNav } from "@/components/dashboard/sidebar-nav";
import { UserMenu } from "@/components/dashboard/user-menu";
import type { WorkspaceOption } from "@/components/dashboard/workspace-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

interface DashboardShellProps {
  children: ReactNode;
  user: {
    id: string;
    name: string;
    email: string;
  } | null;
  workspaces: WorkspaceOption[];
  activeWorkspace: WorkspaceOption | null;
}

export function DashboardShell({
  children,
  user,
  workspaces,
  activeWorkspace,
}: DashboardShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isAuthenticated = Boolean(user);

  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border lg:block">
        <div className="sticky top-0 h-screen">
          <SidebarNav
            workspaces={workspaces}
            activeWorkspace={activeWorkspace}
            isAuthenticated={isAuthenticated}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/75 lg:px-6">
          <div className="flex items-center gap-2.5">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="lg:hidden"
                    aria-label="Open navigation menu"
                  />
                }
              >
                <Menu className="size-4" />
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0" showCloseButton={false}>
                <SheetHeader className="sr-only">
                  <SheetTitle>Upnotify Navigation</SheetTitle>
                </SheetHeader>
                <SidebarNav
                  workspaces={workspaces}
                  activeWorkspace={activeWorkspace}
                  isAuthenticated={isAuthenticated}
                  onNavigate={() => setMobileOpen(false)}
                />
              </SheetContent>
            </Sheet>

            {activeWorkspace ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium text-foreground">
                  {activeWorkspace.name}
                </span>
                <Badge variant="outline" className="hidden sm:inline-flex">
                  {activeWorkspace.role}
                </Badge>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="size-4" />
                <span>Workspace Foundation</span>
                {!isAuthenticated && (
                  <Badge variant="secondary" className="hidden sm:inline-flex">
                    Guest Preview
                  </Badge>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex"
              nativeButton={false}
              render={<Link href="/api/health" target="_blank" />}
            >
              Health JSON
            </Button>
            <ThemeToggle />
            <UserMenu user={user} />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto w-full max-w-6xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}

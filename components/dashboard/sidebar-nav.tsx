"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Building2,
  FileText,
  GitBranch,
  LayoutDashboard,
  Plug,
  Radio,
  Settings,
} from "lucide-react";
import { cn } from "cn";
import { DASHBOARD_NAV_ITEMS, type DashboardNavItem } from "@/components/dashboard/nav-config";
import {
  WorkspaceSwitcher,
  type WorkspaceOption,
} from "@/components/dashboard/workspace-switcher";
import { Separator } from "@/components/ui/separator";

interface SidebarNavProps {
  workspaces: WorkspaceOption[];
  activeWorkspace: WorkspaceOption | null;
  isAuthenticated: boolean;
  onNavigate?: () => void;
}

function NavIcon({ icon }: { icon: DashboardNavItem["icon"] }) {
  switch (icon) {
    case "overview":
      return <LayoutDashboard className="size-4" />;
    case "workspaces":
      return <Building2 className="size-4" />;
    case "activity":
      return <GitBranch className="size-4" />;
    case "reports":
      return <FileText className="size-4" />;
    case "integrations":
      return <Plug className="size-4" />;
    case "system":
      return <Activity className="size-4" />;
    case "settings":
      return <Settings className="size-4" />;
  }
}

export function SidebarNav({
  workspaces,
  activeWorkspace,
  isAuthenticated,
  onNavigate,
}: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 font-semibold tracking-tight"
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Radio className="size-4" />
          </span>
          <span>Upnotify</span>
        </Link>
        <span className="ml-auto rounded-md border border-sidebar-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          SaaS
        </span>
      </div>

      <Separator />

      <div className="p-3">
        <WorkspaceSwitcher
          workspaces={workspaces}
          activeWorkspace={activeWorkspace}
          isAuthenticated={isAuthenticated}
        />
      </div>

      <nav className="flex-1 space-y-1 px-3 py-1" aria-label="Main navigation">
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              )}
            >
              <NavIcon icon={item.icon} />
              <span>{item.title}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="rounded-lg border border-sidebar-border bg-background/80 p-2.5 text-xs">
          <p className="font-medium text-foreground">Multi-Tenant Core</p>
          <p className="mt-0.5 text-muted-foreground">
            Next.js App Router, Prisma, Neon, Inngest &amp; Zod active.
          </p>
        </div>
      </div>
    </div>
  );
}

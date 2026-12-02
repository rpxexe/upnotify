export interface DashboardNavItem {
  title: string;
  href: string;
  icon:
    | "overview"
    | "activity"
    | "reports"
    | "integrations"
    | "workspaces"
    | "system"
    | "settings";
  description: string;
}

export const DASHBOARD_NAV_ITEMS: DashboardNavItem[] = [
  {
    title: "Overview",
    href: "/",
    icon: "overview",
    description: "Today's activity summary, schedule, and delivery status",
  },
  {
    title: "Scratchpad",
    href: "/activity",
    icon: "activity",
    description: "Daily work scratchpad, GitHub summaries, and manual logs",
  },
  {
    title: "Reports",
    href: "/reports",
    icon: "reports",
    description: "Scheduled & manual EOD daily development reports",
  },
  {
    title: "Integrations",
    href: "/integrations",
    icon: "integrations",
    description: "GitHub repositories, webhooks, and WhatsApp delivery status",
  },
  {
    title: "Workspaces",
    href: "/workspaces",
    icon: "workspaces",
    description: "Multi-tenant workspaces, members, and roles",
  },
  {
    title: "System Health",
    href: "/system",
    icon: "system",
    description: "Neon DB, Inngest, auth, and Sentry diagnostics",
  },
  {
    title: "Settings",
    href: "/settings",
    icon: "settings",
    description: "Account, workspace schedule, GitHub & WhatsApp settings",
  },
];

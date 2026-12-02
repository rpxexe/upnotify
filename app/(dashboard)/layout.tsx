import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { authService } from "@/services/auth.service";

function DashboardShellFallback() {
  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar p-4 lg:block">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-6 h-12 w-full rounded-lg" />
        <div className="mt-6 space-y-2">
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b px-6">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-8 w-28 rounded-full" />
        </header>
        <main className="flex-1 p-6">
          <div className="mx-auto w-full max-w-6xl space-y-6">
            <Skeleton className="h-28 w-full rounded-xl" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-32 rounded-xl" />
              <Skeleton className="h-32 rounded-xl" />
              <Skeleton className="h-32 rounded-xl" />
              <Skeleton className="h-32 rounded-xl" />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

async function DashboardShellLoader({ children }: { children: ReactNode }) {
  await connection();
  const auth = await authService.getAuthContext();

  return (
    <DashboardShell
      user={
        auth
          ? {
              id: auth.user.id,
              name: auth.user.name,
              email: auth.user.email,
            }
          : null
      }
      workspaces={auth?.workspaces ?? []}
      activeWorkspace={auth?.activeWorkspace ?? null}
    >
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<DashboardShellFallback />}>
      <DashboardShellLoader>{children}</DashboardShellLoader>
    </Suspense>
  );
}

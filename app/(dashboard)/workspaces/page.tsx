import { Suspense } from "react";
import { connection } from "next/server";
import { Building2, Users } from "lucide-react";
import { CreateWorkspaceForm } from "@/components/dashboard/create-workspace-form";
import {
  SwitchWorkspaceButton,
  WorkspaceMembersPanel,
} from "@/components/dashboard/workspace-members-panel";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requirePageAuth } from "@/lib/auth/session";
import { authService } from "@/services/auth.service";
import { workspaceService } from "@/services/workspace.service";

async function WorkspacesContent() {
  await connection();
  await requirePageAuth("/sign-in?next=/workspaces");

  const auth = await authService.getAuthContext();
  if (!auth) {
    return null;
  }

  const activeMembers = auth.activeWorkspace
    ? await workspaceService.listMembersForWorkspace(auth.activeWorkspace.id)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Workspaces</h1>
        <p className="text-sm text-muted-foreground">
          Create, switch, and manage role-based memberships across your
          workspaces.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create a new workspace</CardTitle>
          <CardDescription>
            You will be assigned the OWNER role on the new workspace and
            switched to it automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateWorkspaceForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your workspaces</CardTitle>
          <CardDescription>
            Workspaces you belong to and your server-verified role in each
            tenant.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2">
            {auth.workspaces.map((workspace) => {
              const isActive = workspace.id === auth.activeWorkspace?.id;
              return (
                <div
                  key={workspace.id}
                  className="flex items-start justify-between gap-3 rounded-lg border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Building2 className="size-4 text-muted-foreground" />
                      <span className="font-medium">{workspace.name}</span>
                      <Badge variant="outline">{workspace.role}</Badge>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      /{workspace.slug}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Users className="size-3.5" />
                      {workspace.memberCount} member(s)
                    </p>
                  </div>
                  <SwitchWorkspaceButton
                    workspaceId={workspace.id}
                    isActive={isActive}
                  />
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {auth.activeWorkspace && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Members — {auth.activeWorkspace.name}
            </CardTitle>
            <CardDescription>
              Owners and admins can add registered users and manage workspace
              roles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WorkspaceMembersPanel
              workspaceId={auth.activeWorkspace.id}
              workspaceName={auth.activeWorkspace.name}
              currentUserId={auth.user.id}
              currentUserRole={auth.activeWorkspace.role}
              members={activeMembers.map((m) => ({
                id: m.id,
                userId: m.userId,
                role: m.role,
                user: {
                  id: m.user.id,
                  name: m.user.name,
                  email: m.user.email,
                },
              }))}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function WorkspacesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
      <WorkspacesContent />
    </Suspense>
  );
}

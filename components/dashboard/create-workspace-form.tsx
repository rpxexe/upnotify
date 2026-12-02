"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { createWorkspaceAction } from "@/actions/workspace.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface CreateWorkspaceFormProps {
  disabled?: boolean;
}

export function CreateWorkspaceForm({
  disabled = false,
}: CreateWorkspaceFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    startTransition(async () => {
      const payload = {
        name,
        ...(slug.trim() ? { slug: slug.trim().toLowerCase() } : {}),
      };
      const result = await createWorkspaceAction(payload);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      setName("");
      setSlug("");
      setSuccess(`Created workspace "${result.data.name}" (/${result.data.slug}).`);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="workspace-name">Workspace name</Label>
          <Input
            id="workspace-name"
            name="name"
            placeholder="Acme Production"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={disabled || isPending}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="workspace-slug">Slug (optional)</Label>
          <Input
            id="workspace-slug"
            name="slug"
            placeholder="acme-prod"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            disabled={disabled || isPending}
          />
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {success && <p className="text-sm text-emerald-600 dark:text-emerald-400">{success}</p>}

      <Button type="submit" disabled={disabled || isPending}>
        <Plus className="size-4" />
        {isPending ? "Creating..." : "Create workspace"}
      </Button>
    </form>
  );
}

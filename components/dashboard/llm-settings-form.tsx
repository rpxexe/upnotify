"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { updateWorkspaceLlmSettingsAction } from "@/actions/report.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const PROVIDER_OPTIONS = [
  { id: "openai", label: "OpenAI (default: gpt-4o-mini)" },
  { id: "anthropic", label: "Anthropic (default: claude-3-5-haiku-latest)" },
  { id: "gemini", label: "Google Gemini (default: gemini-2.5-flash)" },
  { id: "openrouter", label: "OpenRouter (default: openai/gpt-4o-mini)" },
] as const;

export function LlmSettingsForm({
  workspaceId,
  initialEnabled,
  initialProvider,
  initialModel,
  hasCustomApiKey,
  llmKeyLast4,
  disabled,
}: {
  workspaceId: string;
  initialEnabled: boolean;
  initialProvider: string;
  initialModel: string;
  hasCustomApiKey: boolean;
  llmKeyLast4: string | null;
  disabled: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [llmEnabled, setLlmEnabled] = useState(initialEnabled);
  const [llmProvider, setLlmProvider] = useState(initialProvider || "openai");
  const [llmModel, setLlmModel] = useState(initialModel);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);

    startTransition(async () => {
      const result = await updateWorkspaceLlmSettingsAction({
        workspaceId,
        llmEnabled,
        llmProvider,
        llmModel,
        apiKey: apiKey.trim() || undefined,
        clearApiKey,
      });

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      setApiKey("");
      setClearApiKey(false);
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={llmEnabled}
            onChange={(e) => setLlmEnabled(e.target.checked)}
            disabled={disabled || isPending}
          />
          <span className="font-medium">
            Enable optional LLM summary enhancement
          </span>
        </label>

        <Badge variant={llmEnabled ? "default" : "secondary"}>
          <Sparkles className="mr-1 size-3" />
          {llmEnabled ? "LLM + Fallback" : "Deterministic Default"}
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="llm-provider">LLM Provider</Label>
          <select
            id="llm-provider"
            value={llmProvider}
            onChange={(e) => setLlmProvider(e.target.value)}
            disabled={disabled || isPending}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
          >
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="llm-model">Model Override (optional)</Label>
          <Input
            id="llm-model"
            value={llmModel}
            onChange={(e) => setLlmModel(e.target.value)}
            placeholder="Leave blank for provider default"
            disabled={disabled || isPending}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="llm-api-key">
          Workspace API Key Override (optional{" "}
          {hasCustomApiKey && llmKeyLast4
            ? `· stored ending in ${llmKeyLast4}`
            : "· uses server env key when blank"}
          )
        </Label>
        <Input
          id="llm-api-key"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            hasCustomApiKey
              ? "Leave blank to keep encrypted workspace key"
              : "Optional provider API key (encrypted at rest)"
          }
          disabled={disabled || isPending || clearApiKey}
        />
        {hasCustomApiKey && !disabled && (
          <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={clearApiKey}
              onChange={(e) => setClearApiKey(e.target.checked)}
              disabled={isPending}
            />
            <span>Remove stored workspace API key override</span>
          </label>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Safety guarantee: the model only receives structured source activities,
        runs against versioned prompts, enforces commit traceability, and
        automatically falls back to deterministic generation if the provider
        times out, hits rate limits, or emits invalid output.
      </p>

      {error && <p className="text-xs text-destructive">{error}</p>}
      {saved && (
        <p className="text-xs text-emerald-600 dark:text-emerald-400">
          AI report enhancement preferences saved.
        </p>
      )}

      {!disabled && (
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={isPending}>
            {isPending ? "Saving..." : "Save AI settings"}
          </Button>
        </div>
      )}
    </form>
  );
}

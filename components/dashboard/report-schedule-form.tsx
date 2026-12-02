"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { updateWorkspaceReportScheduleAction } from "@/actions/report.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

export function ReportScheduleForm({
  workspaceId,
  initialTimezone,
  initialReportTime,
  initialReportEnabled,
  disabled,
}: {
  workspaceId: string;
  initialTimezone: string;
  initialReportTime: string;
  initialReportEnabled: boolean;
  disabled: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [timezone, setTimezone] = useState(initialTimezone);
  const [reportTime, setReportTime] = useState(initialReportTime);
  const [reportEnabled, setReportEnabled] = useState(initialReportEnabled);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);

    startTransition(async () => {
      const result = await updateWorkspaceReportScheduleAction({
        workspaceId,
        timezone,
        reportTime,
        reportEnabled,
      });

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      setSaved(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="schedule-timezone">Workspace timezone (IANA)</Label>
          <Input
            id="schedule-timezone"
            list="upnotify-timezone-options"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            disabled={disabled || isPending}
            placeholder="America/New_York"
            required
          />
          <datalist id="upnotify-timezone-options">
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="schedule-time">Daily EOD report time</Label>
          <Input
            id="schedule-time"
            type="time"
            value={reportTime}
            onChange={(e) => setReportTime(e.target.value)}
            disabled={disabled || isPending}
            required
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={reportEnabled}
          onChange={(e) => setReportEnabled(e.target.checked)}
          disabled={disabled || isPending}
        />
        <span>Enable automatic scheduled EOD reports for this workspace</span>
      </label>

      {error && <p className="text-xs text-destructive">{error}</p>}
      {saved && (
        <p className="text-xs text-emerald-600 dark:text-emerald-400">
          EOD report schedule saved.
        </p>
      )}

      <Button type="submit" disabled={disabled || isPending}>
        <Clock className="size-4" />
        {isPending ? "Saving..." : "Save report schedule"}
      </Button>
    </form>
  );
}

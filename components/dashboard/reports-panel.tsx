"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  FileText,
  GitBranch,
  GitCommit,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { generateDailyReportAction } from "@/actions/report.actions";
import { sendReportWhatsAppAction } from "@/actions/whatsapp.actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  ReportDeliveryStatus,
  ReportSection,
  ReportStatus,
  ReportTriggerSource,
} from "@/lib/generated/prisma/enums";
import type { PublicReportDeliveryDTO } from "@/services/whatsapp.core";

export interface ReportSummaryDTO {
  id: string;
  reportDate: string;
  timezone: string;
  status: ReportStatus;
  triggerSource: ReportTriggerSource;
  generatorKind: string;
  title: string;
  summary: string;
  activityCount: number;
  commitCount: number;
  manualEntryCount: number;
  generationCount: number;
  errorMessage: string | null;
  generatedAt: string | null;
}

export interface ReportItemDTO {
  id: string;
  section: ReportSection;
  sortOrder: number;
  title: string;
  description: string;
  repositoryFullName: string | null;
  sourceActivityIds: string[];
  sourceCommitShas: string[];
  sourceUrls: string[];
  activityCount: number;
  commitCount: number;
}

export interface ReportDetailDTO extends ReportSummaryDTO {
  workspaceId: string;
  windowStart: string;
  windowEnd: string;
  markdownBody: string;
  generationMetadata?: Record<string, unknown> | null;
  items: ReportItemDTO[];
  deliveries?: PublicReportDeliveryDTO[];
}

function getDeliveryStatusVariant(
  status: ReportDeliveryStatus
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "DELIVERED":
    case "READ":
    case "SENT":
      return "default";
    case "FAILED":
      return "destructive";
    case "QUEUED":
    case "SENDING":
      return "secondary";
    case "SKIPPED":
      return "outline";
  }
}

function getStatusVariant(
  status: ReportStatus
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "GENERATED":
      return "default";
    case "FAILED":
      return "destructive";
    case "GENERATING":
      return "secondary";
    case "PENDING":
      return "outline";
  }
}

const SECTION_LABELS: Record<ReportSection, string> = {
  WORK_COMPLETED: "Work Completed",
  FIXES_IMPROVEMENTS: "Fixes & Improvements",
  OTHER_UPDATES: "Other Updates",
};

export function GenerateReportForm({
  workspaceId,
  defaultDate,
  timezone,
  canGenerate,
}: {
  workspaceId: string;
  defaultDate: string;
  timezone: string;
  canGenerate: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reportDate, setReportDate] = useState(defaultDate);
  const [regenerate, setRegenerate] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canGenerate) {
    return null;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    startTransition(async () => {
      const result = await generateDailyReportAction({
        workspaceId,
        reportDate,
        regenerate,
      });

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      if (result.data.skipped) {
        setMessage(
          `Report for ${result.data.reportDate} already exists. Enable "Regenerate existing report" to overwrite it.`
        );
      } else {
        setMessage(
          `Generated report for ${result.data.reportDate}.`
        );
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[220px_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="report-date">Business date ({timezone})</Label>
          <Input
            id="report-date"
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            disabled={isPending}
            required
          />
        </div>

        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={regenerate}
            onChange={(e) => setRegenerate(e.target.checked)}
            disabled={isPending}
          />
          <span>Regenerate if report already exists</span>
        </label>

        <Button type="submit" disabled={isPending}>
          <FileText className="size-4" />
          {isPending ? "Generating..." : "Generate EOD report"}
        </Button>
      </div>

      {message && <p className="text-xs text-muted-foreground">{message}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}

export function ReportHistoryList({
  reports,
  initialSearch = "",
  initialStatus = "ALL",
  page = 1,
  totalPages = 1,
  totalCount = reports.length,
}: {
  reports: ReportSummaryDTO[];
  initialSearch?: string;
  initialStatus?: ReportStatus | "ALL";
  page?: number;
  totalPages?: number;
  totalCount?: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initialSearch);
  const [status, setStatus] = useState<ReportStatus | "ALL">(initialStatus);

  function pushFilters(
    nextSearch: string,
    nextStatus: ReportStatus | "ALL",
    nextPage: number
  ) {
    const params = new URLSearchParams();
    if (nextSearch.trim()) params.set("q", nextSearch.trim());
    if (nextStatus !== "ALL") params.set("status", nextStatus);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    router.push(qs ? `/reports?${qs}` : "/reports");
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pushFilters(search, status, 1);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h2 className="text-base font-semibold">
          Report History ({totalCount})
        </h2>

        <form
          onSubmit={handleFilterSubmit}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search date or summary..."
            className="h-8 w-48 text-sm"
            aria-label="Search report history"
          />
          <select
            value={status}
            onChange={(e) => {
              const next = e.target.value as ReportStatus | "ALL";
              setStatus(next);
              pushFilters(search, next, 1);
            }}
            aria-label="Filter report status"
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="ALL">All statuses</option>
            <option value="GENERATED">GENERATED</option>
            <option value="FAILED">FAILED</option>
            <option value="GENERATING">GENERATING</option>
            <option value="PENDING">PENDING</option>
          </select>
          <Button type="submit" variant="outline" size="sm">
            Filter
          </Button>
        </form>
      </div>

      {reports.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <p className="font-medium">No matching daily reports</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Generate a report above, adjust filters, or wait for the scheduled
            workspace EOD window.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => (
            <div
              key={report.id}
              className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Calendar className="size-4 text-muted-foreground" />
                    {report.reportDate}
                  </span>
                  <Badge variant={getStatusVariant(report.status)}>
                    {report.status}
                  </Badge>
                  <Badge variant="outline">{report.triggerSource}</Badge>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {report.timezone}
                  </Badge>
                  {report.generationCount > 1 && (
                    <Badge variant="secondary">
                      v{report.generationCount}
                    </Badge>
                  )}
                </div>

                <p className="text-sm text-muted-foreground">{report.summary}</p>

                {report.errorMessage && (
                  <p className="text-xs text-destructive">
                    {report.errorMessage}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>{report.activityCount} activities</span>
                  <span>{report.commitCount} commits</span>
                  <span>{report.manualEntryCount} manual entries</span>
                  {report.generatedAt && (
                    <span>
                      Generated {new Date(report.generatedAt).toLocaleString()}
                    </span>
                  )}
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href={`/reports/${report.id}`} />}
              >
                View report
              </Button>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => pushFilters(search, status, page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => pushFilters(search, status, page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ReportDetailPanel({
  report,
  canRegenerate,
}: {
  report: ReportDetailDTO;
  canRegenerate: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleRegenerate() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await generateDailyReportAction({
        workspaceId: report.workspaceId,
        reportDate: report.reportDate,
        regenerate: true,
      });

      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.refresh();
    });
  }

  function handleSendWhatsApp() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await sendReportWhatsAppAction({
        workspaceId: report.workspaceId,
        reportId: report.id,
      });

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      setNotice(
        `Queued ${result.data.queuedCount} WhatsApp delivery job(s) via Inngest.`
      );
      router.refresh();
    });
  }

  const sections: ReportSection[] = [
    "WORK_COMPLETED",
    "FIXES_IMPROVEMENTS",
    "OTHER_UPDATES",
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            nativeButton={false}
            render={<Link href="/reports" />}
          >
            <ArrowLeft className="size-4" />
            Back to reports
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {report.title}
            </h1>
            <Badge variant={getStatusVariant(report.status)}>
              {report.status}
            </Badge>
            <Badge variant="outline">{report.triggerSource}</Badge>
            {typeof report.generationMetadata?.promptVersion === "string" && (
              <Badge variant="secondary" className="font-mono text-xs">
                {report.generationMetadata.promptVersion}
              </Badge>
            )}
            {report.generationMetadata?.fallbackUsed === true && (
              <Badge variant="outline" className="text-xs">
                Deterministic Fallback
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Business date {report.reportDate} ({report.timezone}) · Window{" "}
            {new Date(report.windowStart).toLocaleString()} →{" "}
            {new Date(report.windowEnd).toLocaleString()}
          </p>
        </div>

        {canRegenerate && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isPending || report.status !== "GENERATED"}
              onClick={handleSendWhatsApp}
            >
              <MessageSquare className="size-4" />
              Send to WhatsApp
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={handleRegenerate}
            >
              <RefreshCw className="size-4" />
              {isPending ? "Working..." : "Regenerate report"}
            </Button>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {report.errorMessage && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          Generation error: {report.errorMessage}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Activities</CardDescription>
            <CardTitle className="text-2xl">{report.activityCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>GitHub Commits</CardDescription>
            <CardTitle className="text-2xl">{report.commitCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Manual Entries</CardDescription>
            <CardTitle className="text-2xl">
              {report.manualEntryCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Version / Generator</CardDescription>
            <CardTitle className="text-lg font-mono">
              v{report.generationCount} · {report.generatorKind}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Executive Summary</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {report.summary}
        </CardContent>
      </Card>

      <Tabs defaultValue="structured" className="space-y-4">
        <TabsList>
          <TabsTrigger value="structured">
            Structured Items ({report.items.length})
          </TabsTrigger>
          <TabsTrigger value="markdown">Markdown Update</TabsTrigger>
          <TabsTrigger value="deliveries">
            WhatsApp Deliveries ({report.deliveries?.length ?? 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="structured" className="space-y-4">
          {report.items.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                No source activities occurred during this local business day.
              </CardContent>
            </Card>
          ) : (
            sections.map((section) => {
              const sectionItems = report.items.filter(
                (i) => i.section === section
              );
              if (sectionItems.length === 0) return null;

              return (
                <Card key={section}>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {SECTION_LABELS[section]}
                    </CardTitle>
                    <CardDescription>
                      {sectionItems.length} item(s) traced to source activities
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {sectionItems.map((item) => (
                      <div
                        key={item.id}
                        className="space-y-2 rounded-lg border p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <p className="font-medium">{item.title}</p>
                            <p className="text-sm text-muted-foreground">
                              {item.description}
                            </p>
                          </div>
                          {item.repositoryFullName && (
                            <Badge
                              variant="outline"
                              className="font-mono text-xs"
                            >
                              <GitBranch className="mr-1 size-3" />
                              {item.repositoryFullName}
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {item.sourceCommitShas.map((sha, idx) => {
                            const url = item.sourceUrls[idx];
                            return url ? (
                              <a
                                key={sha}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-primary underline"
                              >
                                <GitCommit className="size-3" />
                                {sha.slice(0, 7)}
                                <ExternalLink className="size-2.5" />
                              </a>
                            ) : (
                              <span
                                key={sha}
                                className="rounded bg-muted px-1.5 py-0.5 font-mono"
                              >
                                {sha.slice(0, 7)}
                              </span>
                            );
                          })}

                          {item.sourceActivityIds.map((actId, idx) => (
                            <Link
                              key={actId}
                              href={`/activity/${actId}`}
                              className="rounded border px-1.5 py-0.5 text-muted-foreground hover:text-foreground"
                            >
                              Source #{idx + 1}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="markdown">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Rendered Daily Development Update
              </CardTitle>
              <CardDescription>
                Deterministic Markdown output ready to share.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-mono text-xs">
                {report.markdownBody}
              </pre>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="deliveries">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                WhatsApp Delivery Status &amp; Audit Log
              </CardTitle>
              <CardDescription>
                Automatic and manual WhatsApp Business Cloud API delivery
                attempts for this report.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!report.deliveries || report.deliveries.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No WhatsApp deliveries recorded for this report yet.
                </p>
              ) : (
                report.deliveries.map((delivery) => (
                  <div
                    key={delivery.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={getDeliveryStatusVariant(delivery.status)}
                        >
                          {delivery.status}
                        </Badge>
                        <span className="font-medium">
                          {delivery.destinationLabel ??
                            delivery.recipientSnapshot}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Recipient: <code>{delivery.recipientSnapshot}</code> ·
                        Attempts: {delivery.attempts}
                        {delivery.providerMessageId
                          ? ` · Provider ID: ${delivery.providerMessageId}`
                          : ""}
                      </p>
                      {delivery.errorMessage && (
                        <p className="text-xs text-destructive">
                          {delivery.errorCode
                            ? `[${delivery.errorCode}] `
                            : ""}
                          {delivery.errorMessage}
                        </p>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {new Date(delivery.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

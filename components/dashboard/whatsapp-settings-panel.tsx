"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  createWhatsAppDestinationAction,
  deleteWhatsAppDestinationAction,
  sendTestWhatsAppMessageAction,
  toggleWhatsAppAutoDeliveryAction,
  toggleWhatsAppDestinationAction,
  upsertWhatsAppConnectionAction,
} from "@/actions/whatsapp.actions";
import { CopyValueButton } from "@/components/dashboard/empty-state";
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
import type {
  ReportDeliveryStatus,
  WhatsAppDestinationType,
} from "@/lib/generated/prisma/enums";
import type {
  PublicReportDeliveryDTO,
  PublicWhatsAppConnectionDTO,
  PublicWhatsAppDestinationDTO,
} from "@/services/whatsapp.core";

function getDeliveryBadgeVariant(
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

const DESTINATION_TYPE_LABELS: Record<WhatsAppDestinationType, string> = {
  PHONE_NUMBER: "E.164 Phone Number",
  CLOUD_RECIPIENT: "Cloud API Recipient ID",
  CHANNEL_OR_GROUP: "Channel / Group ID (Account-Dependent)",
};

export function WhatsAppSettingsPanel({
  workspaceId,
  initialConnection,
  initialDestinations,
  initialDeliveries,
  canManage,
  webhookUrl,
}: {
  workspaceId: string;
  initialConnection: PublicWhatsAppConnectionDTO | null;
  initialDestinations: PublicWhatsAppDestinationDTO[];
  initialDeliveries: PublicReportDeliveryDTO[];
  canManage: boolean;
  webhookUrl: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Connection form state
  const [phoneNumberId, setPhoneNumberId] = useState(
    initialConnection?.phoneNumberId ?? ""
  );
  const [businessAccountId, setBusinessAccountId] = useState(
    initialConnection?.businessAccountId ?? ""
  );
  const [displayPhoneNumber, setDisplayPhoneNumber] = useState(
    initialConnection?.displayPhoneNumber ?? ""
  );
  const [accessToken, setAccessToken] = useState("");
  const [webhookVerifyToken, setWebhookVerifyToken] = useState("");
  const [isEnabled, setIsEnabled] = useState(
    initialConnection?.isEnabled ?? true
  );
  const [autoDeliveryEnabled, setAutoDeliveryEnabled] = useState(
    initialConnection?.autoDeliveryEnabled ?? true
  );

  // Destination creation form state
  const [destLabel, setDestLabel] = useState("");
  const [destType, setDestType] =
    useState<WhatsAppDestinationType>("PHONE_NUMBER");
  const [destValue, setDestValue] = useState("");
  const [destNotes, setDestNotes] = useState("");

  // Test message form state
  const [testDestinationId, setTestDestinationId] = useState(
    initialDestinations.find((d) => d.isActive)?.id ?? ""
  );
  const [testMessage, setTestMessage] = useState("");
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState<
    ReportDeliveryStatus | "ALL"
  >("ALL");
  const [deliveryPage, setDeliveryPage] = useState(1);

  function handleSaveConnection(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await upsertWhatsAppConnectionAction({
        workspaceId,
        phoneNumberId,
        businessAccountId,
        displayPhoneNumber,
        accessToken: accessToken.trim() || undefined,
        webhookVerifyToken: webhookVerifyToken.trim() || undefined,
        isEnabled,
        autoDeliveryEnabled,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }

      setAccessToken("");
      setWebhookVerifyToken("");
      setFeedback({
        type: "success",
        message: "WhatsApp Business Cloud API credentials encrypted and saved.",
      });
      router.refresh();
    });
  }

  function handleToggleAutoDelivery(nextAutoDelivery: boolean) {
    setFeedback(null);
    startTransition(async () => {
      const result = await toggleWhatsAppAutoDeliveryAction({
        workspaceId,
        autoDeliveryEnabled: nextAutoDelivery,
      });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }
      setAutoDeliveryEnabled(result.data.connection.autoDeliveryEnabled);
      setFeedback({
        type: "success",
        message: result.data.connection.autoDeliveryEnabled
          ? "Automatic EOD WhatsApp delivery enabled."
          : "Automatic EOD WhatsApp delivery paused.",
      });
      router.refresh();
    });
  }

  function handleAddDestination(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await createWhatsAppDestinationAction({
        workspaceId,
        label: destLabel,
        destinationType: destType,
        recipientValue: destValue,
        capabilityNotes: destNotes,
        isActive: true,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }

      setDestLabel("");
      setDestValue("");
      setDestNotes("");
      if (!testDestinationId) {
        setTestDestinationId(result.data.destination.id);
      }
      setFeedback({
        type: "success",
        message: `Added destination "${result.data.destination.label}".`,
      });
      router.refresh();
    });
  }

  function handleToggleDestination(destinationId: string, nextActive: boolean) {
    setFeedback(null);
    startTransition(async () => {
      const result = await toggleWhatsAppDestinationAction({
        workspaceId,
        destinationId,
        isActive: nextActive,
      });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }
      router.refresh();
    });
  }

  function handleDeleteDestination(destinationId: string) {
    setFeedback(null);
    startTransition(async () => {
      const result = await deleteWhatsAppDestinationAction({
        workspaceId,
        destinationId,
      });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }
      setFeedback({
        type: "success",
        message: "Removed WhatsApp destination.",
      });
      router.refresh();
    });
  }

  function handleSendTest(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await sendTestWhatsAppMessageAction({
        workspaceId,
        destinationId: testDestinationId,
        customMessage: testMessage.trim() || undefined,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error.message });
        return;
      }

      setFeedback({
        type: "success",
        message: `Test message dispatched (provider ID: ${
          result.data.delivery.providerMessageId ?? "queued"
        }).`,
      });
      router.refresh();
    });
  }

  const activeDestinations = initialDestinations.filter((d) => d.isActive);

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              : "rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300"
          }
        >
          {feedback.message}
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4" />
                Meta WhatsApp Business Cloud API
              </CardTitle>
              <CardDescription>
                Access tokens are encrypted at rest with AES-256-GCM and never
                returned to the browser.
              </CardDescription>
            </div>
            {initialConnection && (
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    initialConnection.isEnabled ? "default" : "secondary"
                  }
                >
                  {initialConnection.isEnabled ? "Connected" : "Paused"}
                </Badge>
                <Badge
                  variant={
                    initialConnection.autoDeliveryEnabled
                      ? "default"
                      : "outline"
                  }
                >
                  Auto-send:{" "}
                  {initialConnection.autoDeliveryEnabled ? "ON" : "OFF"}
                </Badge>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {initialConnection?.lastError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              Last provider error: {initialConnection.lastError}
            </div>
          )}

          {initialConnection && canManage && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-medium text-foreground">
                  Automatic EOD Report Delivery
                </p>
                <p className="text-muted-foreground">
                  When enabled, completed daily reports emit{" "}
                  <code>report/generated</code> and send via{" "}
                  <code>whatsapp/send.requested</code>.
                </p>
              </div>
              <Button
                type="button"
                variant={autoDeliveryEnabled ? "outline" : "default"}
                size="sm"
                disabled={isPending}
                onClick={() => handleToggleAutoDelivery(!autoDeliveryEnabled)}
              >
                {autoDeliveryEnabled ? "Disable auto-send" : "Enable auto-send"}
              </Button>
            </div>
          )}

          <form onSubmit={handleSaveConnection} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wa-phone-number-id">Phone Number ID *</Label>
                <Input
                  id="wa-phone-number-id"
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                  placeholder="e.g. 104928374650123"
                  disabled={!canManage || isPending}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-waba-id">
                  WhatsApp Business Account ID (optional)
                </Label>
                <Input
                  id="wa-waba-id"
                  value={businessAccountId}
                  onChange={(e) => setBusinessAccountId(e.target.value)}
                  placeholder="e.g. 209384756102938"
                  disabled={!canManage || isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-display-phone">
                  Sender Display Number (optional)
                </Label>
                <Input
                  id="wa-display-phone"
                  value={displayPhoneNumber}
                  onChange={(e) => setDisplayPhoneNumber(e.target.value)}
                  placeholder="+1 555 010 9988"
                  disabled={!canManage || isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-access-token">
                  Cloud API Access Token{" "}
                  {initialConnection?.hasAccessToken
                    ? `(stored ending in ${initialConnection.tokenLast4})`
                    : "*"}
                </Label>
                <Input
                  id="wa-access-token"
                  type="password"
                  autoComplete="new-password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={
                    initialConnection?.hasAccessToken
                      ? "Leave blank to keep stored token"
                      : "EAAG..."
                  }
                  disabled={!canManage || isPending}
                  required={!initialConnection?.hasAccessToken}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wa-verify-token">
                  Webhook Verify Token (optional)
                </Label>
                <Input
                  id="wa-verify-token"
                  type="password"
                  autoComplete="new-password"
                  value={webhookVerifyToken}
                  onChange={(e) => setWebhookVerifyToken(e.target.value)}
                  placeholder={
                    initialConnection?.hasCustomWebhookVerifyToken
                      ? "Stored securely (leave blank to keep)"
                      : "Custom hub.verify_token"
                  }
                  disabled={!canManage || isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Status Webhook Endpoint</Label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 truncate rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground">
                    {webhookUrl}
                  </div>
                  <CopyValueButton value={webhookUrl} label="Copy" />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                  disabled={!canManage || isPending}
                />
                <span>Enable WhatsApp integration</span>
              </label>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoDeliveryEnabled}
                  onChange={(e) => setAutoDeliveryEnabled(e.target.checked)}
                  disabled={!canManage || isPending}
                />
                <span>Automatically deliver generated EOD reports</span>
              </label>
            </div>

            {canManage ? (
              <div className="flex items-center justify-between gap-3">
                {initialConnection?.lastVerifiedAt ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-3.5 text-emerald-500" />
                    Last verified{" "}
                    {new Date(
                      initialConnection.lastVerifiedAt
                    ).toLocaleString()}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Requires OWNER or ADMIN role to update credentials.
                  </span>
                )}
                <Button type="submit" disabled={isPending}>
                  {isPending ? "Saving..." : "Save Connection"}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                You have read-only access to WhatsApp settings.
              </p>
            )}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="size-4" />
            Delivery Destinations ({initialDestinations.length})
          </CardTitle>
          <CardDescription>
            Destinations stay abstract across Meta-supported recipient types.
            Direct individual WhatsApp phone numbers (E.164) are supported by
            all Cloud API accounts; group or channel identifiers require an
            explicitly provisioned Meta account capability.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {initialDestinations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No destinations added yet. Add a phone number or Cloud API
              recipient below.
            </p>
          ) : (
            <div className="space-y-2">
              {initialDestinations.map((dest) => (
                <div
                  key={dest.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{dest.label}</span>
                      <Badge variant="outline" className="font-mono text-xs">
                        {DESTINATION_TYPE_LABELS[dest.destinationType]}
                      </Badge>
                      <Badge
                        variant={dest.isActive ? "default" : "secondary"}
                      >
                        {dest.isActive ? "Active" : "Paused"}
                      </Badge>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      {dest.recipientValue}
                    </p>
                    {dest.capabilityNotes && (
                      <p className="text-xs text-muted-foreground">
                        {dest.capabilityNotes}
                      </p>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isPending}
                        onClick={() =>
                          handleToggleDestination(dest.id, !dest.isActive)
                        }
                      >
                        {dest.isActive ? "Pause" : "Activate"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleDeleteDestination(dest.id)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {canManage && (
            <form
              onSubmit={handleAddDestination}
              className="space-y-3 rounded-lg border bg-muted/20 p-4"
            >
              <p className="text-sm font-medium">Add Destination</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dest-label">Label *</Label>
                  <Input
                    id="dest-label"
                    value={destLabel}
                    onChange={(e) => setDestLabel(e.target.value)}
                    placeholder="e.g. Engineering Lead"
                    disabled={isPending}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dest-type">Destination Type</Label>
                  <select
                    id="dest-type"
                    value={destType}
                    onChange={(e) =>
                      setDestType(e.target.value as WhatsAppDestinationType)
                    }
                    disabled={isPending}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                  >
                    <option value="PHONE_NUMBER">
                      Individual Phone (E.164)
                    </option>
                    <option value="CLOUD_RECIPIENT">
                      Cloud API Recipient ID
                    </option>
                    <option value="CHANNEL_OR_GROUP">
                      Channel / Group ID (if supported)
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dest-value">Recipient Identifier *</Label>
                  <Input
                    id="dest-value"
                    value={destValue}
                    onChange={(e) => setDestValue(e.target.value)}
                    placeholder={
                      destType === "PHONE_NUMBER"
                        ? "+15551234567"
                        : "Recipient or group ID"
                    }
                    disabled={isPending}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dest-notes">Notes (optional)</Label>
                <Input
                  id="dest-notes"
                  value={destNotes}
                  onChange={(e) => setDestNotes(e.target.value)}
                  placeholder="Optional note on Meta template/session window or account capability"
                  disabled={isPending}
                />
              </div>

              <Button type="submit" size="sm" disabled={isPending}>
                <Plus className="size-4" />
                Add Destination
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Send className="size-4" />
              Test &amp; Verify Connection
            </CardTitle>
            <CardDescription>
              Send an immediate verification message using the encrypted
              workspace token and record the provider message ID.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {activeDestinations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add and activate at least one destination above to run a live
                verification send.
              </p>
            ) : (
              <form onSubmit={handleSendTest} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="test-destination">Target Destination</Label>
                    <select
                      id="test-destination"
                      value={testDestinationId}
                      onChange={(e) => setTestDestinationId(e.target.value)}
                      disabled={isPending}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      {activeDestinations.map((dest) => (
                        <option key={dest.id} value={dest.id}>
                          {dest.label} ({dest.recipientValue})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="test-custom-msg">
                      Custom Verification Note (optional)
                    </Label>
                    <Input
                      id="test-custom-msg"
                      value={testMessage}
                      onChange={(e) => setTestMessage(e.target.value)}
                      placeholder="Hello from Upnotify!"
                      disabled={isPending}
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="outline"
                  disabled={
                    isPending || !initialConnection || !testDestinationId
                  }
                >
                  <Send className="size-4" />
                  {isPending ? "Sending..." : "Send Test Message"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="text-base">
              Recent WhatsApp Delivery Logs
            </CardTitle>
            <CardDescription>
              Tracks queued, sent, delivered, read, skipped, and failed
              dispatches including Inngest retries and Meta status webhooks.
            </CardDescription>
          </div>
          <select
            aria-label="Filter WhatsApp delivery status"
            value={deliveryStatusFilter}
            onChange={(e) => {
              setDeliveryStatusFilter(
                e.target.value as ReportDeliveryStatus | "ALL"
              );
              setDeliveryPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="ALL">All statuses</option>
            <option value="SENT">SENT</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="READ">READ</option>
            <option value="FAILED">FAILED</option>
            <option value="SKIPPED">SKIPPED</option>
            <option value="QUEUED">QUEUED</option>
          </select>
        </CardHeader>
        <CardContent className="space-y-3">
          {(() => {
            const filteredDeliveries = initialDeliveries.filter((d) =>
              deliveryStatusFilter === "ALL"
                ? true
                : d.status === deliveryStatusFilter
            );
            const pageSize = 6;
            const totalDeliveryPages = Math.max(
              1,
              Math.ceil(filteredDeliveries.length / pageSize)
            );
            const safePage = Math.min(deliveryPage, totalDeliveryPages);
            const pagedDeliveries = filteredDeliveries.slice(
              (safePage - 1) * pageSize,
              safePage * pageSize
            );

            if (filteredDeliveries.length === 0) {
              return (
                <p className="text-sm text-muted-foreground">
                  No WhatsApp deliveries match this filter.
                </p>
              );
            }

            return (
              <>
                <div className="space-y-2">
                  {pagedDeliveries.map((delivery) => (
                    <div
                      key={delivery.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={getDeliveryBadgeVariant(delivery.status)}
                          >
                            {delivery.status}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {delivery.kind}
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
                  ))}
                </div>

                {totalDeliveryPages > 1 && (
                  <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <span>
                      Page {safePage} of {totalDeliveryPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setDeliveryPage(safePage - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalDeliveryPages}
                        onClick={() => setDeliveryPage(safePage + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </CardContent>
      </Card>
    </div>
  );
}

import type { WhatsAppDestinationType } from "@/lib/generated/prisma/enums";
import {
  WhatsAppProviderError,
  type WhatsAppProvider,
  type WhatsAppSendResult,
  type WhatsAppSendTextInput,
} from "@/lib/whatsapp/provider";

export interface MetaCloudProviderOptions {
  baseUrl?: string;
  apiVersion?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

interface MetaMessagesResponse {
  messaging_product?: string;
  contacts?: Array<{ input?: string; wa_id?: string }>;
  messages?: Array<{ id?: string; message_status?: string }>;
}

export function normalizeRecipientForMeta(
  destinationType: WhatsAppDestinationType,
  recipientValue: string
): { to: string; recipientType?: "individual" | "group" } {
  const trimmed = recipientValue.trim();

  if (destinationType === "PHONE_NUMBER") {
    const normalizedDigits = trimmed.replace(/[\s\-()+]/g, "");
    if (!/^\d{7,15}$/.test(normalizedDigits)) {
      throw new WhatsAppProviderError(
        "Phone number destination must contain 7 to 15 digits in E.164 format.",
        {
          code: "INVALID_PHONE_NUMBER",
          httpStatus: 400,
          retriable: false,
        }
      );
    }
    return { to: normalizedDigits, recipientType: "individual" };
  }

  if (trimmed.length < 4) {
    throw new WhatsAppProviderError(
      "Destination identifier is too short for Cloud API dispatch.",
      {
        code: "INVALID_RECIPIENT",
        httpStatus: 400,
        retriable: false,
      }
    );
  }

  if (destinationType === "CHANNEL_OR_GROUP") {
    // Keep destination dispatch abstract; only pass group/channel recipient IDs when explicitly configured.
    return { to: trimmed };
  }

  return { to: trimmed, recipientType: "individual" };
}

export class MetaWhatsAppCloudProvider implements WhatsAppProvider {
  readonly id = "meta_cloud";
  private readonly baseUrl: string;
  private readonly apiVersion: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: MetaCloudProviderOptions = {}) {
    this.baseUrl = (
      options.baseUrl ||
      process.env.WHATSAPP_API_BASE_URL ||
      "https://graph.facebook.com"
    ).replace(/\/+$/, "");
    this.apiVersion = (
      options.apiVersion ||
      process.env.WHATSAPP_API_VERSION ||
      "v22.0"
    ).replace(/^\/+|\/+$/g, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async sendTextMessage(
    input: WhatsAppSendTextInput
  ): Promise<WhatsAppSendResult> {
    const normalized = normalizeRecipientForMeta(
      input.destinationType,
      input.recipientValue
    );

    const endpoint = `${this.baseUrl}/${this.apiVersion}/${encodeURIComponent(
      input.phoneNumberId
    )}/messages`;

    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      ...(normalized.recipientType
        ? { recipient_type: normalized.recipientType }
        : {}),
      to: normalized.to,
      type: "text",
      text: {
        preview_url: false,
        body: input.body,
      },
    };

    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/json",
          ...(input.idempotencyKey
            ? { "Idempotency-Key": input.idempotencyKey }
            : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new WhatsAppProviderError(
        error instanceof Error
          ? `WhatsApp Cloud API request failed: ${error.message}`
          : "WhatsApp Cloud API network failure",
        {
          code: "WHATSAPP_NETWORK_ERROR",
          httpStatus: 503,
          retriable: true,
          cause: error,
        }
      );
    }

    const rawText = await response.text();
    let parsed: (MetaMessagesResponse & MetaGraphErrorPayload) | null = null;
    try {
      parsed = rawText
        ? (JSON.parse(rawText) as MetaMessagesResponse & MetaGraphErrorPayload)
        : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const apiError = parsed?.error;
      const code = apiError?.code
        ? `META_${apiError.code}`
        : `HTTP_${response.status}`;
      const message =
        apiError?.message ||
        `WhatsApp Cloud API returned HTTP ${response.status}`;
      const retriable = response.status === 429 || response.status >= 500;

      throw new WhatsAppProviderError(message, {
        code,
        httpStatus: response.status,
        retriable,
      });
    }

    const messageId = parsed?.messages?.[0]?.id;
    if (!messageId) {
      throw new WhatsAppProviderError(
        "WhatsApp Cloud API response did not include a message ID.",
        {
          code: "INVALID_PROVIDER_RESPONSE",
          httpStatus: 502,
          retriable: false,
        }
      );
    }

    const messageStatus = parsed?.messages?.[0]?.message_status;
    return {
      providerMessageId: messageId,
      status: messageStatus === "accepted" ? "QUEUED" : "SENT",
      rawResponse: {
        messagingProduct: parsed?.messaging_product ?? "whatsapp",
        messageId,
        messageStatus: messageStatus ?? "sent",
        contactsCount: Array.isArray(parsed?.contacts)
          ? parsed.contacts.length
          : 0,
      },
    };
  }
}

export const defaultWhatsAppProvider = new MetaWhatsAppCloudProvider();

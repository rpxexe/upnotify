import type { WhatsAppDestinationType } from "@/lib/generated/prisma/enums";

export interface WhatsAppSendTextInput {
  phoneNumberId: string;
  accessToken: string;
  recipientValue: string;
  destinationType: WhatsAppDestinationType;
  body: string;
  idempotencyKey?: string;
}

export interface WhatsAppSendResult {
  providerMessageId: string;
  status: "SENT" | "QUEUED";
  rawResponse: Record<string, unknown>;
}

export class WhatsAppProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly retriable: boolean;

  constructor(
    message: string,
    options: {
      code: string;
      httpStatus: number;
      retriable: boolean;
      cause?: unknown;
    }
  ) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = "WhatsAppProviderError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.retriable = options.retriable;
  }
}

export interface WhatsAppProvider {
  readonly id: string;
  sendTextMessage(input: WhatsAppSendTextInput): Promise<WhatsAppSendResult>;
}

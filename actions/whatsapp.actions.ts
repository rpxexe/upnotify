"use server";

import { revalidatePath } from "next/cache";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import { ValidationError } from "@/lib/errors";
import { captureException } from "@/lib/observability";
import {
  createWhatsAppDestinationSchema,
  deleteWhatsAppDestinationSchema,
  sendReportWhatsAppSchema,
  sendTestWhatsAppMessageSchema,
  toggleWhatsAppAutoDeliverySchema,
  toggleWhatsAppDestinationSchema,
  upsertWhatsAppConnectionSchema,
} from "@/schemas/whatsapp.schema";
import {
  whatsappService,
  type PublicReportDeliveryDTO,
  type PublicWhatsAppConnectionDTO,
  type PublicWhatsAppDestinationDTO,
} from "@/services/whatsapp.service";

export async function upsertWhatsAppConnectionAction(
  input: unknown
): Promise<ActionResult<{ connection: PublicWhatsAppConnectionDTO }>> {
  try {
    const parsed = upsertWhatsAppConnectionSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid WhatsApp connection details"
      );
    }

    const connection = await whatsappService.upsertConnection(parsed.data);
    revalidatePath("/settings");
    revalidatePath("/reports");
    return actionSuccess({ connection });
  } catch (error) {
    captureException(error, { action: "upsertWhatsAppConnectionAction" });
    return actionFailureFromError(error);
  }
}

export async function toggleWhatsAppAutoDeliveryAction(
  input: unknown
): Promise<ActionResult<{ connection: PublicWhatsAppConnectionDTO }>> {
  try {
    const parsed = toggleWhatsAppAutoDeliverySchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid auto-delivery payload"
      );
    }

    const connection = await whatsappService.toggleAutoDelivery(parsed.data);
    revalidatePath("/settings");
    revalidatePath("/reports");
    return actionSuccess({ connection });
  } catch (error) {
    captureException(error, { action: "toggleWhatsAppAutoDeliveryAction" });
    return actionFailureFromError(error);
  }
}

export async function createWhatsAppDestinationAction(
  input: unknown
): Promise<ActionResult<{ destination: PublicWhatsAppDestinationDTO }>> {
  try {
    const parsed = createWhatsAppDestinationSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid WhatsApp destination"
      );
    }

    const destination = await whatsappService.createDestination(parsed.data);
    revalidatePath("/settings");
    return actionSuccess({ destination });
  } catch (error) {
    captureException(error, { action: "createWhatsAppDestinationAction" });
    return actionFailureFromError(error);
  }
}

export async function toggleWhatsAppDestinationAction(
  input: unknown
): Promise<ActionResult<{ destination: PublicWhatsAppDestinationDTO }>> {
  try {
    const parsed = toggleWhatsAppDestinationSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid destination update"
      );
    }

    const destination = await whatsappService.toggleDestination(parsed.data);
    revalidatePath("/settings");
    return actionSuccess({ destination });
  } catch (error) {
    captureException(error, { action: "toggleWhatsAppDestinationAction" });
    return actionFailureFromError(error);
  }
}

export async function deleteWhatsAppDestinationAction(
  input: unknown
): Promise<ActionResult<{ deleted: true }>> {
  try {
    const parsed = deleteWhatsAppDestinationSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid destination deletion request"
      );
    }

    await whatsappService.deleteDestination(parsed.data);
    revalidatePath("/settings");
    return actionSuccess({ deleted: true });
  } catch (error) {
    captureException(error, { action: "deleteWhatsAppDestinationAction" });
    return actionFailureFromError(error);
  }
}

export async function sendTestWhatsAppMessageAction(
  input: unknown
): Promise<ActionResult<{ delivery: PublicReportDeliveryDTO }>> {
  try {
    const parsed = sendTestWhatsAppMessageSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid test message request"
      );
    }

    const delivery = await whatsappService.sendTestMessage(parsed.data);
    revalidatePath("/settings");
    return actionSuccess({ delivery });
  } catch (error) {
    captureException(error, { action: "sendTestWhatsAppMessageAction" });
    return actionFailureFromError(error);
  }
}

export async function sendReportWhatsAppAction(
  input: unknown
): Promise<
  ActionResult<{
    queuedCount: number;
    deliveries: PublicReportDeliveryDTO[];
  }>
> {
  try {
    const parsed = sendReportWhatsAppSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid report send request"
      );
    }

    const result = await whatsappService.requestManualReportDelivery(
      parsed.data
    );
    revalidatePath("/reports");
    revalidatePath(`/reports/${parsed.data.reportId}`);
    revalidatePath("/settings");
    return actionSuccess(result);
  } catch (error) {
    captureException(error, { action: "sendReportWhatsAppAction" });
    return actionFailureFromError(error);
  }
}

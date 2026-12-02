import "server-only";

import { inngest } from "@/inngest/client";
import { requireSession } from "@/lib/auth/session";
import { defaultWhatsAppProvider } from "@/lib/whatsapp/meta-cloud-provider";
import { dailyReportRepository } from "@/repositories/daily-report.repository";
import { reportDeliveryRepository } from "@/repositories/report-delivery.repository";
import { whatsappConnectionRepository } from "@/repositories/whatsapp-connection.repository";
import { workspaceRepository } from "@/repositories/workspace.repository";
import { createWhatsAppService } from "@/services/whatsapp.core";
import { workspaceService } from "@/services/workspace.service";

export type {
  PublicReportDeliveryDTO,
  PublicWhatsAppConnectionDTO,
  PublicWhatsAppDestinationDTO,
} from "@/services/whatsapp.core";

export const whatsappService = createWhatsAppService({
  requireActiveSession: requireSession,
  requireWorkspaceAccess: workspaceService.requireWorkspaceAccess,
  workspaceRepo: workspaceRepository,
  connectionRepo: whatsappConnectionRepository,
  reportRepo: dailyReportRepository,
  deliveryRepo: reportDeliveryRepository,
  provider: defaultWhatsAppProvider,
  sendEvent: (name, data) => inngest.send({ name, data } as never),
});

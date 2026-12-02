import { inngest } from "@/inngest/client";
import {
  sendEmailVerificationFunction,
  sendPasswordResetFunction,
} from "@/inngest/functions/auth-emails";
import {
  generateDailyReportFunction,
  scheduleDailyReportsFunction,
} from "@/inngest/functions/daily-reports";
import { healthPingFunction } from "@/inngest/functions/health-ping";
import { processGitHubPushFunction } from "@/inngest/functions/process-github-push";
import {
  handleReportGeneratedWhatsAppFunction,
  sendWhatsAppReportFunction,
} from "@/inngest/functions/whatsapp-delivery";
import { workspaceCreatedFunction } from "@/inngest/functions/workspace-created";

export const inngestFunctions = [
  healthPingFunction,
  workspaceCreatedFunction,
  sendEmailVerificationFunction,
  sendPasswordResetFunction,
  processGitHubPushFunction,
  scheduleDailyReportsFunction,
  generateDailyReportFunction,
  handleReportGeneratedWhatsAppFunction,
  sendWhatsAppReportFunction,
];

export { inngest };

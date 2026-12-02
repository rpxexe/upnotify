import { isSentryConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    logger.info("Upnotify server instrumentation initialized", {
      runtime: "nodejs",
      sentryConfigured: isSentryConfigured(),
    });
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    logger.info("Upnotify edge instrumentation initialized", {
      runtime: "edge",
      sentryConfigured: isSentryConfigured(),
    });
  }
}

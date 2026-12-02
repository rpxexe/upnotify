import { Inngest } from "inngest";
import { logger } from "@/lib/logger";

function resolveInngestDevMode(): boolean {
  const explicit = process.env.INNGEST_DEV?.trim().toLowerCase();
  if (explicit === "1" || explicit === "true") {
    return true;
  }
  if (explicit === "0" || explicit === "false") {
    return false;
  }
  return (
    process.env.NODE_ENV !== "production" &&
    !process.env.INNGEST_SIGNING_KEY?.trim()
  );
}

export const inngest = new Inngest({
  id: "upnotify",
  name: "Upnotify",
  isDev: resolveInngestDevMode(),
  logger: {
    info: (...args: unknown[]) =>
      logger.info("Inngest info", { args }),
    warn: (...args: unknown[]) =>
      logger.warn("Inngest warn", { args }),
    error: (...args: unknown[]) =>
      logger.error("Inngest error", { args }),
    debug: (...args: unknown[]) =>
      logger.debug("Inngest debug", { args }),
  },
});

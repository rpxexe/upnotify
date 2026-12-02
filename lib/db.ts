import "server-only";

import { PrismaNeon } from "@prisma/adapter-neon";
import { getServerEnv, isDatabaseConfigured } from "@/lib/env";
import { ConfigurationError } from "@/lib/errors";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { logger } from "@/lib/logger";

type GlobalWithPrisma = typeof globalThis & {
  __upnotifyPrisma?: PrismaClient;
};

const globalForPrisma = globalThis as GlobalWithPrisma;

function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaNeon(
    { connectionString },
    {
      onPoolError: (err) => {
        logger.error("Neon connection pool error", { err });
      },
      onConnectionError: (err) => {
        logger.error("Neon connection error", { err });
      },
    }
  );

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === "development"
        ? ["warn", "error"]
        : ["error"],
  });
}

export function getDb(): PrismaClient {
  if (!isDatabaseConfigured()) {
    throw new ConfigurationError(
      "DATABASE_URL is not configured. Add your Neon PostgreSQL connection string to .env."
    );
  }

  if (!globalForPrisma.__upnotifyPrisma) {
    const env = getServerEnv();
    globalForPrisma.__upnotifyPrisma = createPrismaClient(env.DATABASE_URL!);
  }

  return globalForPrisma.__upnotifyPrisma;
}

export async function disconnectDb(): Promise<void> {
  if (globalForPrisma.__upnotifyPrisma) {
    await globalForPrisma.__upnotifyPrisma.$disconnect();
    globalForPrisma.__upnotifyPrisma = undefined;
  }
}

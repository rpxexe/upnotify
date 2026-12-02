-- AlterTable
ALTER TABLE "workspaces"
ADD COLUMN "llmEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "llmProvider" TEXT,
ADD COLUMN "llmModel" TEXT,
ADD COLUMN "encryptedLlmApiKey" TEXT,
ADD COLUMN "llmKeyLast4" TEXT;

-- AlterTable
ALTER TABLE "daily_reports"
ADD COLUMN "generationMetadata" JSONB;

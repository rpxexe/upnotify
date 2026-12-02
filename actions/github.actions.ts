"use server";

import { revalidatePath } from "next/cache";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import {
  connectRepositorySchema,
  disconnectRepositorySchema,
  testRepositoryWebhookSchema,
} from "@/schemas/github.schema";
import {
  repositoryConnectionService,
  type TestRepositoryWebhookResult,
} from "@/services/repository-connection.service";

export async function connectRepositoryAction(
  input: unknown
): Promise<ActionResult<{ id: string; fullName: string }>> {
  try {
    const parsed = connectRepositorySchema.parse(input);
    const repo = await repositoryConnectionService.connectRepository(parsed);
    revalidatePath("/activity");
    revalidatePath("/integrations");
    return actionSuccess({
      id: repo.id,
      fullName: repo.fullName,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "connectRepositoryAction" });
  }
}

export async function disconnectRepositoryAction(
  input: unknown
): Promise<ActionResult<{ disconnected: boolean }>> {
  try {
    const parsed = disconnectRepositorySchema.parse(input);
    const result = await repositoryConnectionService.disconnectRepository(
      parsed.workspaceId,
      parsed.repositoryId
    );
    revalidatePath("/activity");
    revalidatePath("/integrations");
    return actionSuccess(result);
  } catch (error) {
    return actionFailureFromError(error, {
      action: "disconnectRepositoryAction",
    });
  }
}

export async function testRepositoryWebhookAction(
  input: unknown
): Promise<ActionResult<TestRepositoryWebhookResult>> {
  try {
    const parsed = testRepositoryWebhookSchema.parse(input);
    const result =
      await repositoryConnectionService.testRepositoryWebhook(parsed);
    revalidatePath("/activity");
    revalidatePath("/integrations");
    return actionSuccess(result);
  } catch (error) {
    return actionFailureFromError(error, {
      action: "testRepositoryWebhookAction",
    });
  }
}

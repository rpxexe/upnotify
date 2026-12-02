"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import {
  requestPasswordResetSchema,
  resetPasswordSchema,
  revokeSessionSchema,
  signInSchema,
  signUpSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from "@/schemas/auth.schema";
import { authService } from "@/services/auth.service";

export async function signUpAction(
  input: unknown
): Promise<
  ActionResult<{
    workspaceId: string;
    workspaceSlug: string;
    verificationPreviewPath?: string;
  }>
> {
  try {
    const parsed = signUpSchema.parse(input);
    const result = await authService.signUp(parsed);
    revalidatePath("/", "layout");
    return actionSuccess({
      workspaceId: result.workspace.id,
      workspaceSlug: result.workspace.slug,
      verificationPreviewPath: result.verificationPreviewPath,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "signUpAction" });
  }
}

export async function signInAction(
  input: unknown
): Promise<ActionResult<{ activeWorkspaceId: string | null }>> {
  try {
    const parsed = signInSchema.parse(input);
    const result = await authService.signIn(parsed);
    revalidatePath("/", "layout");
    return actionSuccess({
      activeWorkspaceId: result.activeWorkspaceId,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "signInAction" });
  }
}

export async function signOutAction(): Promise<void> {
  await authService.signOut();
  revalidatePath("/", "layout");
  redirect("/sign-in");
}

export async function resendVerificationEmailAction(): Promise<
  ActionResult<{
    alreadyVerified: boolean;
    devPreviewPath?: string;
  }>
> {
  try {
    const result = await authService.requestEmailVerificationForCurrentUser();
    revalidatePath("/", "layout");
    return actionSuccess({
      alreadyVerified: result.alreadyVerified,
      devPreviewPath: result.devPreviewPath,
    });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "resendVerificationEmailAction",
    });
  }
}

export async function verifyEmailAction(
  input: unknown
): Promise<ActionResult<{ email: string }>> {
  try {
    const parsed = verifyEmailSchema.parse(input);
    const user = await authService.verifyEmail(parsed.token);
    revalidatePath("/", "layout");
    return actionSuccess({ email: user.email });
  } catch (error) {
    return actionFailureFromError(error, { action: "verifyEmailAction" });
  }
}

export async function requestPasswordResetAction(
  input: unknown
): Promise<ActionResult<{ submitted: boolean; devPreviewPath?: string }>> {
  try {
    const parsed = requestPasswordResetSchema.parse(input);
    const result = await authService.requestPasswordReset(parsed.email);
    return actionSuccess(result);
  } catch (error) {
    return actionFailureFromError(error, {
      action: "requestPasswordResetAction",
    });
  }
}

export async function resetPasswordAction(
  input: unknown
): Promise<ActionResult<{ reset: boolean }>> {
  try {
    const parsed = resetPasswordSchema.parse(input);
    const result = await authService.resetPassword(
      parsed.token,
      parsed.newPassword
    );
    revalidatePath("/", "layout");
    return actionSuccess({ reset: result.reset });
  } catch (error) {
    return actionFailureFromError(error, { action: "resetPasswordAction" });
  }
}

export async function revokeSessionAction(
  input: unknown
): Promise<ActionResult<{ revokedCurrent: boolean }>> {
  try {
    const parsed = revokeSessionSchema.parse(input);
    const result = await authService.revokeSessionForCurrentUser(
      parsed.sessionId
    );
    revalidatePath("/", "layout");
    return actionSuccess(result);
  } catch (error) {
    return actionFailureFromError(error, { action: "revokeSessionAction" });
  }
}

export async function revokeOtherSessionsAction(): Promise<
  ActionResult<{ revokedCount: number }>
> {
  try {
    const result = await authService.revokeOtherSessionsForCurrentUser();
    revalidatePath("/settings");
    return actionSuccess(result);
  } catch (error) {
    return actionFailureFromError(error, {
      action: "revokeOtherSessionsAction",
    });
  }
}

export async function rotateSessionAction(): Promise<
  ActionResult<{ expiresAt: string }>
> {
  try {
    const result = await authService.rotateCurrentSession();
    revalidatePath("/settings");
    return actionSuccess({ expiresAt: result.expiresAt.toISOString() });
  } catch (error) {
    return actionFailureFromError(error, { action: "rotateSessionAction" });
  }
}

export async function updateProfileAction(
  input: unknown
): Promise<ActionResult<{ id: string; name: string; email: string }>> {
  try {
    const parsed = updateProfileSchema.parse(input);
    const updated = await authService.updateProfileForCurrentUser({
      name: parsed.name,
    });
    revalidatePath("/", "layout");
    revalidatePath("/settings");
    return actionSuccess(updated);
  } catch (error) {
    return actionFailureFromError(error, { action: "updateProfileAction" });
  }
}

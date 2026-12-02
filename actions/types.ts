import { ZodError } from "zod";
import { toAppError } from "@/lib/errors";
import { captureException } from "@/lib/observability";

export type ActionFailure = {
  ok: false;
  error: {
    code: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
};

export type ActionSuccess<T> = {
  ok: true;
  data: T;
};

export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export function actionSuccess<T>(data: T): ActionSuccess<T> {
  return { ok: true, data };
}

export function actionFailureFromError(
  error: unknown,
  context?: { action?: string }
): ActionFailure {
  if (error instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "_form";
      fieldErrors[key] = fieldErrors[key] ?? [];
      fieldErrors[key].push(issue.message);
    }

    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: error.issues[0]?.message ?? "Please check your input.",
        fieldErrors,
      },
    };
  }

  const appError = toAppError(error);
  if (!appError.isOperational || appError.statusCode >= 500) {
    captureException(error, { action: context?.action });
  }

  return {
    ok: false,
    error: {
      code: appError.code,
      message: appError.message,
    },
  };
}

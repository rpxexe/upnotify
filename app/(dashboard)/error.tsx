"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function DashboardErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard route error boundary caught:", error);
  }, [error]);

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base text-destructive">
          <AlertTriangle className="size-4" />
          Unable to load this workspace view
        </CardTitle>
        <CardDescription>
          An unexpected error occurred while rendering this page. Your tenant
          data remains intact.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="rounded-md bg-destructive/10 p-3 font-mono text-xs text-destructive">
          {error.message || "Unexpected application error"}
          {error.digest ? ` (digest: ${error.digest})` : ""}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={reset}>
            <RefreshCw className="size-4" />
            Try again
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/" />}
          >
            Back to overview
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { verifyEmailAction } from "@/actions/auth.actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function VerifyEmailCard() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [isPending, startTransition] = useTransition();
  const [token, setToken] = useState(initialToken);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleVerify() {
    setError(null);
    startTransition(async () => {
      const result = await verifyEmailAction({ token });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setVerifiedEmail(result.data.email);
    });
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">Verify your email</CardTitle>
        <CardDescription>
          Confirm your email address to activate full account security.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {verifiedEmail ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
            Email <span className="font-medium">{verifiedEmail}</span> is now
            verified.
          </div>
        ) : (
          <>
            {!initialToken && (
              <div className="space-y-1.5">
                <Label htmlFor="verify-token">Verification token</Label>
                <Input
                  id="verify-token"
                  placeholder="Paste verification token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  disabled={isPending}
                />
              </div>
            )}
            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </>
        )}
      </CardContent>
      <CardFooter className="flex flex-col gap-2">
        {!verifiedEmail ? (
          <Button
            className="w-full"
            onClick={handleVerify}
            disabled={isPending || !token.trim()}
          >
            {isPending ? "Verifying..." : "Confirm email address"}
          </Button>
        ) : (
          <Button
            className="w-full"
            nativeButton={false}
            render={<Link href="/" />}
          >
            Go to dashboard
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

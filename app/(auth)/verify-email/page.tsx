import { Suspense } from "react";
import { VerifyEmailCard } from "@/components/auth/verify-email-card";
import { Skeleton } from "@/components/ui/skeleton";

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full max-w-md rounded-xl" />}>
      <VerifyEmailCard />
    </Suspense>
  );
}

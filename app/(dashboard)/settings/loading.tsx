import { Skeleton } from "@/components/ui/skeleton";

export default function SettingsLoading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

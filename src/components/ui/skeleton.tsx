import { cn } from "@/lib/utils";

/** Editorial loading skeleton with stable block dimensions. */
export function Skeleton({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-lg bg-surface-hover motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

/** Shared loading panel preserving layout while content resolves. */
export function LoadingPanel({
  label,
  className,
  rows = 3,
}: {
  label: string;
  className?: string;
  rows?: number;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      data-slot="loading-panel"
      className={cn("surface-card rounded-2xl p-5 sm:p-6", className)}
    >
      <span className="sr-only">{label}</span>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-6 w-52 max-w-[70%]" />
      <div className="mt-5 grid gap-2.5">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton
            key={index}
            className={cn("h-4", index % 3 === 2 ? "w-2/3" : "w-full")}
          />
        ))}
      </div>
    </div>
  );
}

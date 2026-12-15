import { type LucideIcon } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; to: string };
  className?: string;
};

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("reference-empty-state flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon size={38} strokeWidth={1.8} />
      </div>
      <h3 className="text-lg font-medium text-foreground">{title}</h3>
      {description && (
        <p className="mt-3 max-w-sm text-base text-muted-foreground">{description}</p>
      )}
      {action && (
        <Link
          to={action.to}
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-base font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90 active:scale-[0.98]"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}

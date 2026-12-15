import { ArrowLeft } from "lucide-react";
import { useRouter } from "@tanstack/react-router";

export function PageHeader({ title }: { title: string }) {
  const router = useRouter();
  return (
    <div className="reference-page-header border-b border-border bg-card">
      <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
        <button
          onClick={() => {if(router.history.canGoBack())router.history.back();else void router.navigate({to:"/account"});}}
          aria-label="Back"
          type="button"
          className="grid h-10 w-8 shrink-0 place-items-center text-foreground transition active:bg-muted"
        >
          <ArrowLeft size={19} strokeWidth={2.5} />
        </button>
        <h1 className="text-xl font-bold text-foreground">{title}</h1>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";

export function InfoPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <main className="reference-info-page max-w-3xl mx-auto px-5 py-8">
      <h1 className="text-2xl font-bold text-foreground">{title}</h1>
      {intro && <p className="mt-3 text-muted-foreground">{intro}</p>}
      <div className="mt-5 space-y-3">{children}</div>
    </main>
  );
}

export function InfoSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="reference-info-section rounded-md border border-border bg-card p-4">
      <h2 className="text-lg font-medium text-foreground">{heading}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

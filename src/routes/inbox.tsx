import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Mail, MailOpen, CheckCheck } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReferenceAccountEmpty } from "@/components/ReferenceAccountEmpty";
import { useAuth } from "@/hooks/use-auth";
import { ScrollArea } from "@/components/ui/scroll-area";

type InboxMessage = {
  id: string;
  title: string;
  body: string;
  product_name: string | null;
  product_image: string | null;
  read: boolean;
  created_at: string;
};

export const Route = createFileRoute("/inbox")({
  component: Inbox,
  head: () => ({ meta: [{ title: "Inbox – Kivora Ghana" }] }),
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/login" });
  },
});

function Inbox() {
  const qc = useQueryClient();
  const {user,loading:authLoading}=useAuth();
  const [selected, setSelected] = useState<InboxMessage | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["inbox",user?.id],
    enabled:!!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inbox_messages")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const unread = (data ?? []).filter((m) => !m.read).length;

  const markRead = async (id: string) => {
    await supabase.from("inbox_messages").update({ read: true }).eq("id", id);
    qc.invalidateQueries({ queryKey: ["inbox"] });
  };

  const markAllRead = async () => {
    await supabase.from("inbox_messages").update({ read: true }).eq("read", false);
    qc.invalidateQueries({ queryKey: ["inbox"] });
  };

  return (
    <div className="reference-account-screen mx-auto max-w-3xl">
      <div className="reference-account-screen-title flex items-center justify-between bg-card px-4 py-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Inbox</h1>
          {unread>0&&<p className="text-xs text-muted-foreground">{unread} unread</p>}
        </div>
        {unread > 0 && (
          <button
            onClick={markAllRead}
            className="flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <CheckCheck size={16} /> Mark all read
          </button>
        )}
      </div>

      {authLoading || isLoading ? (
        <div className="p-4 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-lg bg-foreground/10 animate-pulse" />
          ))}
        </div>
      ) : isError ? <div className="p-6 text-center"><p>Unable to load messages.</p><button type="button" className="min-h-11 text-primary" onClick={()=>void refetch()}>Try again</button></div> : (data?.length ?? 0) === 0 ? (
        <ReferenceAccountEmpty kind="inbox" title="You don't have any messages" description="Here you will be able to see all the messages that we send you. Stay tuned"/>
      ) : (
        data!.map((m) => {
          const isWarning = /cancel/i.test(m.title);
          return (
            <button
              key={m.id}
              onClick={() => {
                if (!m.read) markRead(m.id);
                setSelected(m as InboxMessage);
              }}
              className={`w-full text-left border-b border-border p-4 transition ${
                m.read ? "bg-background" : "bg-primary/5"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    m.read ? "bg-muted text-muted-foreground" : "bg-primary/15 text-primary"
                  }`}
                >
                  {m.read ? <MailOpen size={18} /> : <Mail size={18} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-muted-foreground">
                      {new Date(m.created_at).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "long",
                      })}
                    </p>
                    {!m.read && (
                      <span className="text-[10px] font-bold text-primary uppercase tracking-wide">
                        ● New
                      </span>
                    )}
                  </div>
                  <div className="flex items-start gap-2 mt-0.5">
                    <h3 className={`flex-1 ${m.read ? "font-semibold" : "font-bold"} text-foreground`}>
                      {m.title}{" "}
                      {isWarning && <AlertTriangle size={16} className="inline text-destructive" />}
                    </h3>
                    <ChevronRight size={20} className="text-muted-foreground shrink-0" />
                  </div>
                  <p className="text-sm text-foreground/80 mt-1 line-clamp-3">{m.body}</p>
                  {m.product_name && (
                    <div className="mt-3 border border-border rounded-lg p-2 flex gap-2 items-center bg-card">
                      {m.product_image && (
                        <img src={m.product_image} alt="" className="w-10 h-10 object-contain" />
                      )}
                      <p className="text-sm text-foreground">{m.product_name}</p>
                    </div>
                  )}
                </div>
              </div>
            </button>
          );
        })
      )}
      <div className="h-6" />

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          {selected && (
            <>
              <DialogHeader className="p-5 pb-3 border-b border-border">
                <p className="text-xs text-muted-foreground">
                  {new Date(selected.created_at).toLocaleDateString("en-GB", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}{" "}
                  ·{" "}
                  {new Date(selected.created_at).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
                <DialogTitle className="text-lg font-bold text-foreground leading-snug flex items-center gap-2">
                  {/cancel/i.test(selected.title) && (
                    <AlertTriangle size={18} className="text-destructive shrink-0" />
                  )}
                  {selected.title}
                </DialogTitle>
              </DialogHeader>
              <ScrollArea className="max-h-[60vh]">
                <div className="p-5 space-y-4">
                  <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                    {selected.body}
                  </p>
                  {selected.product_name && (
                    <div className="border border-border rounded-xl p-3 flex gap-3 items-center bg-card shadow-soft">
                      {selected.product_image && (
                        <img
                          src={selected.product_image}
                          alt={selected.product_name}
                          className="w-14 h-14 object-contain rounded-lg bg-muted"
                        />
                      )}
                      <p className="text-sm font-semibold text-foreground">
                        {selected.product_name}
                      </p>
                    </div>
                  )}
                </div>
              </ScrollArea>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

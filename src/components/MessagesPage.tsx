import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, MessageCircle, Search, X, RefreshCw, ChevronRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useConversations, type Conversation } from "@/lib/messages";
import { ChatThread, ChatAvatar } from "@/components/ChatThread";
import { EmptyState } from "@/components/EmptyState";
import { cn } from "@/lib/utils";

export function MessagesPage({
  userId,
  initialConversationId,
  sellerWorkspace=false,
}: {
  userId: string;
  initialConversationId?: string;
  sellerWorkspace?:boolean;
}) {
  const { data: conversations, isLoading,isError,isFetching,refetch } = useConversations(userId);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [q, setQ] = useState("");
  const [unreadOnly,setUnreadOnly]=useState(false);

  useEffect(() => {
    if (initialConversationId) setActiveId(initialConversationId);
  }, [initialConversationId]);

  const active = useMemo(
    () => (conversations ?? []).find((c) => c.id === activeId) ?? null,
    [conversations, activeId],
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const rows=(conversations??[]).filter(c=>!unreadOnly||(c.unread??0)>0);
    if (!term) return rows;
    return rows.filter(
      (c) =>
        (c.other_name ?? "").toLowerCase().includes(term) ||
        (c.other_shop ?? "").toLowerCase().includes(term) ||
        (c.last_body ?? "").toLowerCase().includes(term),
    );
  }, [conversations, q,unreadOnly]);

  const isSellerView = sellerWorkspace || (conversations ?? []).some((c) => c.seller_id === userId);
  const unreadCount=(conversations??[]).filter(c=>(c.unread??0)>0).length;

  return (
    <div className={cn("reference-messages w-full max-w-full overflow-x-hidden bg-background",sellerWorkspace?"min-h-0":"reference-customer-messages min-h-dvh")}>
      <div className={cn("mx-auto md:px-4 md:py-4",sellerWorkspace?"max-w-7xl":"max-w-5xl")}>
        <div className="reference-messages-layout grid grid-cols-1 md:grid-cols-[340px_minmax(0,1fr)] md:gap-3 md:h-[calc(100dvh-9rem)]">
          {/* Conversation list */}
          <div
            className={cn(
              "flex min-w-0 flex-col md:overflow-hidden md:rounded-2xl md:border md:border-border md:bg-card",
              active ? "hidden md:flex" : "flex",
            )}
          >
            <div className="reference-message-list-header sticky top-0 z-10 border-b border-border bg-card px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] md:rounded-t-xl md:pt-4">
              <div className="flex items-center gap-2">{!sellerWorkspace&&<Link to="/account" aria-label="Back to account" className="grid h-10 w-8 shrink-0 place-items-center md:hidden"><ArrowLeft size={23}/></Link>}<div className="min-w-0 flex-1"><h1 className="text-2xl font-bold leading-tight">{sellerWorkspace?"Customer messages":"Messages"}</h1><p className="mt-1 text-xs text-muted-foreground">Chat with your {isSellerView?"customers and sellers":"sellers"}</p></div><button type="button" aria-label="Refresh conversations" disabled={isFetching} onClick={()=>void refetch()} className="grid h-10 w-10 place-items-center rounded-full text-muted-foreground"><RefreshCw size={19} className={isFetching?"animate-spin":""}/></button></div>
              <div className="relative mt-3">
                <Search
                  size={20}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  aria-label="Search conversations" value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search chats"
                  className="min-h-12 w-full rounded-full border border-transparent bg-muted py-2 pl-10 pr-11 text-base text-foreground outline-none focus:border-primary"
                />
                {q&&<button type="button" aria-label="Clear chat search" onClick={()=>setQ("")} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center text-muted-foreground"><X size={17}/></button>}
              </div>
              {<div className="mt-3 flex gap-2">{[false,true].map(v=><button key={String(v)} type="button" aria-pressed={unreadOnly===v} onClick={()=>setUnreadOnly(v)} className={cn("min-h-10 flex-1 rounded-full px-2 text-sm font-medium",unreadOnly===v?"bg-primary/10 text-primary":"bg-muted text-muted-foreground")}>{v?"Unread ("+unreadCount+")":"All chats"}</button>)}</div>}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto bg-card">
              {isLoading ? (
                <div className="space-y-1 p-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 px-3 py-3">
                      <div className="h-12 w-12 animate-pulse rounded-full bg-foreground/10" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-1/2 animate-pulse rounded bg-foreground/10" />
                        <div className="h-2.5 w-3/4 animate-pulse rounded bg-foreground/10" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : isError ? <div role="alert" className="p-4 text-sm">Unable to load chats. <button type="button" onClick={()=>refetch()} className="min-h-11 font-semibold text-primary">Retry</button></div> : filtered.length === 0 ? (
                <EmptyState
                  icon={MessageCircle}
                  title={q||unreadOnly ? "No matching chats" : "No conversations yet"}
                  description={
                    q
                      ? "Try a different name or message."
                      : unreadOnly?"No unread conversations.":sellerWorkspace?"Customer conversations will appear here.":"Message a seller from their store or a product page and the chat will appear here."
                  }
                />
              ) : (
                <div className="reference-conversation-list divide-y divide-border/60">
                  {filtered.map((c) => (
                    <ConversationRow
                      key={c.id}
                      c={c}
                      active={c.id === activeId}
                      onClick={() => setActiveId(c.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Active thread */}
          <div
            className={cn(
              "min-w-0 md:overflow-hidden md:rounded-2xl md:border md:border-border md:bg-card",
              active ? "block" : "hidden md:block",
            )}
          >
            {active ? (
              <ChatThread
                key={userId+":"+active.id}
                conversation={active}
                userId={userId}
                onBack={() => setActiveId(null)}
              />
            ) : (
              <div className="hidden h-full min-h-[50vh] place-items-center md:grid">
                <div className="text-center">
                  <MessageCircle size={40} className="mx-auto mb-2 text-muted-foreground/60" />
                  <p className="text-sm font-semibold text-foreground">Pick a conversation</p>
                  <p className="text-xs text-muted-foreground">Your chats appear on the left.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function formatListTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return "Yesterday";
  }
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function ConversationRow({
  c,
  active,
  onClick,
}: {
  c: Conversation;
  active: boolean;
  onClick: () => void;
}) {
  const name = c.other_name || c.other_shop || "Kivora user";
  const unread = c.unread ?? 0;

  return (
    <button
      type="button"
      onClick={onClick} aria-pressed={active}
      className={cn(
        "reference-conversation-row flex w-full items-center gap-3 px-4 py-3.5 text-left transition",
        active ? "bg-primary/8" : "hover:bg-muted/50 active:bg-muted",
      )}
    >
      <ChatAvatar name={name} className="h-14 w-14 text-lg" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p
            className={cn(
              "truncate text-base text-foreground",
              unread > 0 ? "font-extrabold" : "font-semibold",
            )}
          >
            {name}
          </p>
          <span
            className={cn(
              "shrink-0 text-[11px]",
              unread > 0 ? "font-semibold text-primary" : "text-muted-foreground",
            )}
          >
            {formatListTime(c.last_message_at)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            className={cn(
              "truncate text-sm",
              unread > 0 ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {c.last_status && (
              <span className={cn("mr-1 font-bold", c.last_status === "read" ? "text-sky-500" : "text-muted-foreground")} aria-label={c.last_status}>
                {c.last_status === "sent" ? "✓" : "✓✓"}
              </span>
            )}
            {c.last_body ?? "No messages yet"}
          </p>
          {unread > 0 && (
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </div>
      </div>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground/60"/>
    </button>
  );
}

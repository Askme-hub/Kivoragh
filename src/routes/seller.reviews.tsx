import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MessageSquareText, Star } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useSellerReviews, useSellerReply } from "@/lib/reviews";
import { StarRating } from "@/components/StarRating";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/seller/reviews")({
  component: SellerReviews,
  head: () => ({
    meta: [
      { title: "Reviews — Kivora Seller" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function SellerReviews() {
  const { user, loading } = useAuth();
  const { data: reviews, isLoading,isError,refetch } = useSellerReviews(user?.id);
  const reply = useSellerReply();
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [rating,setRating]=useState("all"),[replyFilter,setReplyFilter]=useState("all"),[page,setPage]=useState(0);

  if (loading || !user) return null;

  const list = reviews ?? [];
  const avg =
    list.length > 0
      ? Math.round((list.reduce((a, r) => a + r.rating, 0) / list.length) * 10) / 10
      : null;

  const visible=list.filter(r=>(rating==="all"||r.rating===Number(rating))&&(replyFilter==="all"||(replyFilter==="unanswered"?!r.seller_reply:!!r.seller_reply)));
  const current=Math.min(page,Math.max(0,Math.ceil(visible.length/12)-1));
  return (
    <main className="dashboard-canvas mx-auto w-full min-w-0 max-w-7xl space-y-4 px-3 py-4 sm:px-5 lg:px-6"><header><p className="text-xs text-muted-foreground">Customers / Reviews</p><h1 className="text-2xl font-bold">Customer feedback</h1><p className="text-sm text-muted-foreground">Monitor ratings and reply publicly to reviews.</p></header>
      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Your shop rating</p>
        {isLoading?<p className="text-sm">Loading rating…</p>:isError?<p className="text-sm">Rating unavailable.</p>:avg !== null ? (
          <div className="mt-2 flex items-center gap-3">
            <span className="font-display text-3xl font-extrabold text-foreground">{avg}</span>
            <div>
              <StarRating value={avg} size={16} />
              <p className="text-xs text-muted-foreground">
                {list.length} review{list.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No reviews yet — they'll appear here as customers rate your products.</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2"><div className="rounded-xl border border-border bg-card p-3"><p className="text-xl font-bold">{isLoading||isError?"—":list.length}</p><p className="text-xs text-muted-foreground">Loaded reviews</p></div><div className="rounded-xl border border-border bg-card p-3"><p className="text-xl font-bold">{isLoading||isError?"—":list.filter(r=>!r.seller_reply).length}</p><p className="text-xs text-muted-foreground">Awaiting reply</p></div></div><div className="flex flex-wrap gap-2"><select aria-label="Rating filter" value={rating} onChange={e=>{setRating(e.target.value);setPage(0);}} className="min-h-11 flex-1 rounded-lg border border-border bg-card px-3 text-sm"><option value="all">All ratings</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} stars</option>)}</select><select aria-label="Reply filter" value={replyFilter} onChange={e=>{setReplyFilter(e.target.value);setPage(0);}} className="min-h-11 flex-1 rounded-lg border border-border bg-card px-3 text-sm"><option value="all">All reviews</option><option value="unanswered">Awaiting reply</option><option value="answered">Replied</option></select></div>
      {isError?<div role="alert" className="p-4 text-sm">Unable to load reviews. <Button variant="outline" onClick={()=>refetch()}>Retry</Button></div>:isLoading ? (
        <p className="text-sm text-muted-foreground">Loading reviews…</p>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Star}
          title={list.length?"No matching reviews":"No reviews yet"}
          description="When customers review your products, you can read and reply to them here."
        />
      ) : (
        <div className="space-y-3">
          {visible.slice(current*12,(current+1)*12).map((r: any) => (
            <article key={r.id} className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="flex items-start gap-3">
                {r.products?.image_url && (
                  <img src={r.products.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{r.products?.name ?? "Product"}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <StarRating value={r.rating} size={12} />
                    <span>{r.reviewer_name ?? "Kivora customer"}</span>
                    <span>{new Date(r.created_at).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                </div>
              </div>
              {r.body && <p className="mt-2 text-sm leading-5 text-foreground/80">{r.body}</p>}

              {r.seller_reply && replyingTo !== r.id && (
                <div className="mt-2 rounded-xl bg-muted/60 p-3">
                  <p className="text-[11px] font-bold text-primary">Your reply</p>
                  <p className="mt-1 text-sm text-foreground/80">{r.seller_reply}</p>
                </div>
              )}

              {replyingTo === r.id ? (
                <form
                  className="mt-3 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if(reply.isPending||!draft.trim())return;
                    reply.mutate(
                      { review_id: r.id, reply: draft },
                      { onSuccess: () => { setReplyingTo(null); setDraft(""); } },
                    );
                  }}
                >
                  <Textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Write a public reply to this review"
                    rows={3}
                    maxLength={500}
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={reply.isPending || !draft.trim()} className="rounded-xl">
                      {reply.isPending ? "Saving…" : "Save reply"}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setReplyingTo(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 rounded-xl"
                  disabled={reply.isPending} onClick={() => { setReplyingTo(r.id); setDraft(r.seller_reply ?? ""); }}
                >
                  <MessageSquareText size={14} /> {r.seller_reply ? "Edit reply" : "Reply"}
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
      {visible.length>12&&<div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Page {current+1} of {Math.ceil(visible.length/12)}</p><div className="flex gap-2"><Button variant="outline" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</Button><Button variant="outline" disabled={(current+1)*12>=visible.length} onClick={()=>setPage(current+1)}>Next</Button></div></div>}
    </main>
  );
}

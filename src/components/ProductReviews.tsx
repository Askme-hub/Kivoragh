import { useState } from "react";
import { BadgeCheck, MessageSquareText, Store } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  useProductReviewPages,
  useProductRating,
  useReviewableItems,
  useSubmitReview,
} from "@/lib/reviews";
import { StarRating, StarPicker } from "@/components/StarRating";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@tanstack/react-router";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).replace(/\//g,"-");
}

export function ProductReviews({ productId }: { productId: string }) {
  const { user } = useAuth();
  const {data:reviews,isLoading,isError,refetch,hasNextPage,fetchNextPage,isFetchingNextPage,isFetchNextPageError}=useProductReviewPages(productId);
  const {data:summary,isError:summaryError,refetch:retrySummary}=useProductRating(productId);
  const { data: reviewable } = useReviewableItems(user?.id);
  const submit = useSubmitReview();
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [open, setOpen] = useState(false);
  const list=[...new Map((reviews?.pages.flatMap(p=>p.items)??[]).map(r=>[r.id,r])).values()];
  const avg=summary?.avg??null;
  const count=summary?.count??0;

  const canReview = reviewable?.find((r) => r.product_id === productId);

  return (
    <section className="reference-product-reviews bg-card p-4 lg:rounded-lg lg:border lg:border-border">
      <div className="reference-review-heading flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-foreground">Product Rating &amp; Reviews</h2>
        {avg !== null && (
          <span className="inline-flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">
            <span className="reference-review-score">{avg.toFixed(1)}/5</span> ({count} rating{count === 1 ? "" : "s"})
          </span>
        )}
      </div>

      {summaryError&&<button type="button" onClick={()=>void retrySummary()} className="min-h-11 text-xs font-semibold text-primary">Rating unavailable. Retry</button>}
      {canReview && !open && (
        <Button
          variant="outline"
          className="mt-3 w-full rounded-xl"
          onClick={() => setOpen(true)}
        >
          <MessageSquareText size={16} /> Write a review
        </Button>
      )}

      {canReview && open && (
        <form
          className="mt-3 space-y-3 rounded-2xl border border-border bg-muted/40 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate(
              {
                product_id: productId,
                order_item_id: canReview.order_item_id,
                rating,
                body,
              },
              { onSuccess: () => { setOpen(false); setBody(""); setRating(5); } },
            );
          }}
        >
          <StarPicker value={rating} onChange={setRating} />
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share your experience with this product (optional)"
            rows={3}
            maxLength={1000}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={submit.isPending} className="rounded-xl">
              {submit.isPending ? "Posting…" : "Post review"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {!user && (
        <p className="mt-3 text-xs text-muted-foreground">
          <Link to="/login" className="font-semibold text-primary">Sign in</Link> to review products you've purchased.
      </p>
      )}

      <div className="mt-4 space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading reviews…</p>
        ) : isError && !reviews ? (
          <button type="button" onClick={()=>void refetch()} className="min-h-11 text-sm font-semibold text-primary">Could not load reviews. Try again</button>
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No reviews yet. Be the first to share your experience.
          </p>
        ) : (
          list.map((r) => (
            <article key={r.id} className="border-t border-border py-4 first:border-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StarRating value={r.rating} size={16} />

                </div>
                <span className="text-xs text-muted-foreground">{formatDate(r.created_at)}</span>
              </div>
              {r.body && <p className="mt-3 text-base leading-relaxed text-foreground">{r.body}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>by {r.reviewer_name ?? "Kivora customer"}</span>{r.verified_purchase&&<span className="inline-flex items-center gap-1 text-success"><BadgeCheck size={16}/> Verified Purchase</span>}</div>
              {r.seller_reply && (
                <div className="mt-2 rounded-xl bg-muted/60 p-3">
                  <p className="inline-flex items-center gap-1 text-[11px] font-bold text-primary">
                    <Store size={12} /> Seller response
                  </p>
                  <p className="mt-1 text-sm leading-5 text-foreground/80">{r.seller_reply}</p>
                </div>
              )}
            </article>
          ))
        )}
      </div>
      {(hasNextPage||isFetchNextPageError)&&<button type="button" disabled={isFetchingNextPage} onClick={()=>void fetchNextPage()} className="mt-3 min-h-11 w-full rounded border border-border text-sm font-semibold text-primary disabled:opacity-50">{isFetchingNextPage?"Loading…":isFetchNextPageError?"Retry loading reviews":"Show more reviews"}</button>}
    </section>
  );
}

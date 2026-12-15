import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Star, Package } from "lucide-react";
import { useProfile } from "@/lib/profile";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

import { StarRating } from "@/components/StarRating";
import { useReviewableItems, useSubmitReview } from "@/lib/reviews";

export const Route = createFileRoute("/my-reviews")({
  component: MyReviews,
  head: () => ({
    meta: [
      { title: "My Ratings & Reviews – Kivora Ghana" },
      { name: "description", content: "Rate products you bought and see the reviews you've written on Kivora Ghana." },
      { property: "og:title", content: "My Ratings & Reviews – Kivora Ghana" },
      { property: "og:description", content: "Rate products you bought and see the reviews you've written on Kivora Ghana." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function MyReviews() {
  const { user,loading } = useAuth();
  const [selected,setSelected]=useState<string|null>(null);
  const {data:profile}=useProfile(user?.id);
  const reviewable=useReviewableItems(user?.id);
  const toReview=reviewable.data??[];
  const { data: mine = [],isError,isLoading,refetch } = useQuery({
    queryKey: ["reviews", "mine", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reviews").select("*, products(name, image_url)")
        .eq("user_id", user!.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const item=toReview.find(i=>i.product_id===selected);
  const title=<h1 className="reference-account-screen-title bg-card px-4 py-3 text-2xl font-bold">Ratings &amp; Reviews</h1>;
  if(loading)return <main className="reference-account-screen">{title}<div className="p-4" role="status">Loading…</div></main>;
  if(!user)return <main className="reference-account-screen">{title}<div className="p-8 text-center"><p>Sign in to rate products you've bought.</p><Link to="/login" className="mt-4 inline-flex min-h-12 items-center rounded bg-primary px-5 font-bold text-primary-foreground">Log in / Sign up</Link></div></main>;
  if(item)return <main className="reference-account-screen reference-review-page mx-auto max-w-2xl">{title}<ReviewForm key={user.id+":"+item.product_id} item={item} name={profile?.display_name||user.user_metadata?.display_name||"Kivora customer"} onDone={()=>setSelected(null)}/></main>;
  return <main className="reference-account-screen mx-auto max-w-2xl pb-10">{title}
    <section className="p-4"><h2 className="mb-3 font-medium text-muted-foreground">Waiting for your review ({toReview.length})</h2>
      {reviewable.isPending?<div className="h-24 animate-pulse rounded bg-muted"/>:reviewable.isError?<button type="button" onClick={()=>void reviewable.refetch()} className="min-h-11 text-primary">Unable to load products. Try again</button>:!toReview.length?<p className="text-sm text-muted-foreground">Nothing to review right now.</p>:toReview.map(i=><button key={i.product_id} type="button" onClick={()=>setSelected(i.product_id)} className="mb-2 flex w-full items-center gap-3 rounded bg-card p-3 text-left"><div className="grid h-20 w-20 shrink-0 place-items-center">{i.image_url?<img src={i.image_url} alt="" className="h-full w-full object-contain"/>:<Package size={28}/>}</div><span className="min-w-0 flex-1 text-sm">{i.name}</span><span className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">Rate</span></button>)}
    </section>
    <section className="px-4"><h2 className="mb-3 font-medium text-muted-foreground">Your reviews ({mine.length})</h2>
      {isLoading?<div className="h-24 animate-pulse rounded bg-muted"/>:isError?<button type="button" onClick={()=>void refetch()} className="min-h-11 text-primary">Unable to load reviews. Try again</button>:!mine.length?<p className="text-sm text-muted-foreground">You haven't written any reviews yet.</p>:mine.map((r:any)=><Link key={r.id} to="/products/$id" params={{id:r.product_id}} className="mb-2 block rounded bg-card p-3"><p className="font-medium">{r.products?.name??"Product"}</p><StarRating value={r.rating}/>{r.body&&<p className="mt-1 whitespace-pre-wrap text-sm">{r.body}</p>}{r.seller_reply&&<p className="mt-2 bg-muted p-2 text-xs"><b>Seller reply:</b> {r.seller_reply}</p>}</Link>)}
    </section>
  </main>;
}
function ReviewForm({item,name,onDone}:{item:{product_id:string;order_item_id:string;name:string;image_url:string|null};name:string;onDone:()=>void}){
  const [rating,setRating]=useState(0);
  const [title,setTitle]=useState("");
  const [body,setBody]=useState("");
  const submit=useSubmitReview();
  const negative=rating>0&&rating<3;
  return <form className="reference-review-form flex flex-col bg-card px-4 pb-4" onSubmit={e=>{e.preventDefault();if(rating<1||submit.isPending)return;submit.mutate({product_id:item.product_id,order_item_id:item.order_item_id,rating,body:[title.trim(),body.trim()].filter(Boolean).join("\n\n")},{onSuccess:onDone});}}>
    <div className="flex items-start gap-4 border-b border-border pb-3"><div className="grid h-20 w-16 shrink-0 place-items-center">{item.image_url?<img src={item.image_url} alt="" className="h-full w-full object-contain"/>:<Package size={32}/>}</div><p className="min-w-0 flex-1 text-base leading-tight">{item.name}</p></div>
    <div className="py-4 text-center"><p className="text-base text-muted-foreground">Tap the stars to choose</p><div role="group" aria-label="Rating" className="mx-auto mt-3 flex max-w-64 justify-between">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-label={n+" stars"} aria-pressed={rating===n} onClick={()=>setRating(n)} className="grid h-11 w-11 place-items-center"><Star size={27} fill="currentColor" className={n<=rating?"text-[#f5b324]":"text-[#c9c9cc]"}/></button>)}</div><h2 className="mt-3 text-lg font-bold">{negative?"What did you dislike about this product?":rating?"What did you like about this product?":"How was your experience?"}</h2></div>
    <p className="mt-2 text-sm font-medium uppercase text-muted-foreground">{negative?"How can we improve it?":"Tell us about your experience"}</p>
    <div className="mt-7 space-y-5"><label className="block"><span className="sr-only">Review Title</span><input value={title} onChange={e=>setTitle(e.target.value)} maxLength={100} placeholder="Review Title" className="reference-review-input w-full border-b border-border bg-card px-2 py-3 text-base"/></label><label className="block text-sm text-muted-foreground">Write a Review<textarea value={body} onChange={e=>setBody(e.target.value)} maxLength={898} rows={3} placeholder={negative?"How can we improve it?":"Share your experience"} className="mt-1 w-full resize-y border border-border bg-card p-2 text-base text-foreground"/></label><label className="block text-sm text-muted-foreground">Your Name<input readOnly value={name} className="reference-review-input w-full border-b border-border bg-card px-2 py-3 text-base text-foreground"/><span className="sr-only">Name from your profile</span></label></div>
    <div className="mt-auto pt-8"><button type="submit" disabled={!rating||submit.isPending} className="reference-account-primary min-h-12 w-full rounded bg-primary text-base font-medium text-primary-foreground disabled:opacity-50">{submit.isPending?"Submitting…":"Submit Review"}</button><button type="button" disabled={submit.isPending} onClick={onDone} className="mt-2 min-h-10 w-full text-sm text-muted-foreground">Cancel</button></div>
  </form>;
}

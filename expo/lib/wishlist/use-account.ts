import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isId, listWishlist, setWishlist, type Credentials } from "./api";

type ProductId = { id: string };
export function useAccountWishlist<P extends ProductId>(owner: string | null, credentials: (id: string) => Promise<Credentials>, hydrate: (ids: string[], signal: AbortSignal) => Promise<P[]>) {
  const qc = useQueryClient();
  const key = ["private", "wishlist", owner] as const;
  const [busyOwner, setBusyOwner] = useState<string|null>(null);
  const [failure, setFailure] = useState<{owner:string;message:string}|null>(null);
  const lock = useRef<{owner:string;controller:AbortController}|null>(null);
  useEffect(() => {
    setBusyOwner(null);
    return () => {
      if (lock.current?.owner === owner) { lock.current.controller.abort(); lock.current = null; }
    };
  }, [owner]);
  const query = useQuery({
    queryKey: key, enabled: !!owner,
    staleTime: 10_000, refetchInterval: 15_000, refetchOnWindowFocus: true, refetchOnMount: "always",
    queryFn: async ({signal}) => {
      if (!owner) throw Error("Sign in again");
      const c = await credentials(owner);
      const ids = await listWishlist(c, signal);
      return hydrate(ids, signal);
    },
  });
  const change = useCallback(async (items: P[], save: boolean): Promise<string[]> => {
    if (!owner || !query.isSuccess || query.isError || lock.current?.owner === owner) return [];
    const job = {owner,controller:new AbortController()};
    lock.current=job;
    setBusyOwner(owner);setFailure(null);
    const confirmed:string[]=[];
    const currentKey=["private","wishlist",owner] as const;
    try {
      await qc.cancelQueries({queryKey:currentKey,exact:true});
      // Check session again for every operation; never reuse a later user's token.
      for (const p of items) {
        if(job.controller.signal.aborted || !isId(p.id)) continue;
        try {
          const c=await credentials(owner);
          if(job.controller.signal.aborted)break;
          await setWishlist(c,p.id,save,job.controller.signal);
          confirmed.push(p.id);
        } catch {
          if (job.controller.signal.aborted) break;
          setFailure({owner,message:"Some changes could not be confirmed. Please refresh and try again."});
        }
      }
      if(!job.controller.signal.aborted && lock.current===job){
        await qc.cancelQueries({queryKey:currentKey,exact:true});
        // Acknowledged writes only. No optimistic change, no local account persistence.
        qc.setQueryData<P[]>(currentKey,old=>{
          const acknowledged=new Set(confirmed);
          if(save){const result=[...(old??[])];for(const p of items)if(acknowledged.has(p.id)&&!result.some(x=>x.id===p.id))result.unshift(p);return result;}
          return (old??[]).filter(p=>!acknowledged.has(p.id));
        });
        void qc.invalidateQueries({queryKey:currentKey,exact:true});
        return confirmed;
      }
      return [];
    } catch {
      if (!job.controller.signal.aborted) setFailure({owner,message:"Wishlist changes could not be confirmed. Please refresh."});
      return [];
    } finally {
      if(lock.current===job){lock.current=null;setBusyOwner(null);}
    }
  },[owner,query.isSuccess,query.isError,qc,credentials]);
  const refresh=async()=>{if(!owner)return;setFailure(null);await query.refetch();};
  return {
    items: owner ? query.data??[] : [],
    ready: !!owner && query.isSuccess && !query.isError,
    loading: !!owner && query.isPending,
    busy: !!owner && busyOwner===owner,
    error: !!owner && (query.isError || failure?.owner===owner),
    message: failure?.owner===owner ? failure.message : "Could not load your account wishlist.",
    refreshing: query.isRefetching,
    refresh, change,
  };
}

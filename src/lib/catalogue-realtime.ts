import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type Table = "categories" | "banners";
type Entry = {channel:RealtimeChannel; users:number; timer?:ReturnType<typeof setTimeout>};
const subscriptions = new WeakMap<QueryClient,Map<Table,Entry>>();

/** Share one live subscription for each table across mounted query consumers. */
export function useCatalogueRealtime(table:Table) {
  const qc=useQueryClient();
  useEffect(()=>{
    let entries=subscriptions.get(qc);
    if(!entries){entries=new Map();subscriptions.set(qc,entries);}
    let entry=entries.get(table);
    if(!entry){
      const channel=supabase.channel(`catalogue-${table}-${Math.random().toString(36).slice(2)}`);
      entry={channel,users:0};
      const shared=entry;
      channel.on("postgres_changes",{event:"*",schema:"public",table},()=>{
        if(shared.timer)return;
        shared.timer=setTimeout(()=>{shared.timer=undefined;void qc.invalidateQueries({queryKey:[table]});},250);
      }).subscribe();
      entries.set(table,entry);
    }
    entry.users++;
    const current=entry;
    return()=>{
      current.users--;
      if(current.users===0){
        clearTimeout(current.timer);
        entries.delete(table);
        void supabase.removeChannel(current.channel);
      }
    };
  },[qc,table]);
}

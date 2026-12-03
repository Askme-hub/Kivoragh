export type ProductRating={avg:number;count:number};
export type RatingRow={product_id:string;average_rating:number;review_count:number};

/** Combine simultaneous card requests, without sharing results across query clients. */
export function createRatingBatcher(fetchRows:(ids:string[])=>Promise<RatingRow[]>){
  type Waiter={resolve:(rating:ProductRating|null)=>void;reject:(error:unknown)=>void};
  let pending=new Map<string,Waiter[]>();
  let scheduled=false;
  async function flush(){
    scheduled=false;
    const batch=pending;
    pending=new Map();
    const ids=[...batch.keys()];
    for(let i=0;i<ids.length;i+=100){
      const chunk=ids.slice(i,i+100);
      try{
        const rows=await fetchRows(chunk);
        const values=new Map<string,ProductRating>();
        for(const row of rows){
          const avg=Number(row.average_rating),count=Number(row.review_count);
          if(!chunk.includes(row.product_id)||values.has(row.product_id)||!Number.isFinite(avg)||avg<1||avg>5||!Number.isSafeInteger(count)||count<1)throw Error("Invalid product rating response");
          values.set(row.product_id,{avg,count});
        }
        for(const id of chunk)for(const w of batch.get(id)??[])w.resolve(values.get(id)??null);
      }catch(error){
        for(const id of chunk)for(const w of batch.get(id)??[])w.reject(error);
      }
    }
  }
  return (id:string):Promise<ProductRating|null>=>new Promise((resolve,reject)=>{
    const waiters=pending.get(id)??[];
    waiters.push({resolve,reject});
    pending.set(id,waiters);
    if(!scheduled){scheduled=true;queueMicrotask(()=>void flush());}
  });
}

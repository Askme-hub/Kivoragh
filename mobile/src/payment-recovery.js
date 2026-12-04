import {accountClient} from "./catalogue";
export async function verifyPayment(user,id,signal){
 const {data,error}=await accountClient.auth.getSession();
 if(error||data.session?.user.id!==user)throw Error("Sign in again.");
 const r=await fetch("https://kivoragh.shop/api/public/mobile-payment-status",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify({order_id:id}),credentials:"omit",cache:"no-store",signal});
 const body=await r.json().catch(()=>null);
 if(!r.ok||!["paid","failed","pending","review"].includes(body?.status)||typeof body?.message!=="string")throw Error(typeof body?.error==="string"?body.error:"Payment verification is unavailable. Check your existing order before paying again.");
 return body;
}

import {accountClient} from "./catalogue";
import {normalizePhone} from "./auth";
function client(){if(!accountClient)throw Error("Account unavailable.");return accountClient}
async function verified(id){const c=client();const {data,error}=await c.auth.getUser();if(error||data.user?.id!==id)throw Error("Sign in again to continue.");return c}
export async function loadOrders(id,signal){
 const c=client();
 const {data,error}=await c.from("orders").select("id,order_number,status,payment_status,payment_method,total,item_count,created_at,order_items(name,image_url)").eq("user_id",id).order("created_at",{ascending:false}).limit(100).abortSignal(signal);
 if(error)throw error;
 const orders=data??[];if(!orders.length)return [];
 const food=await c.from("food_order_details").select("order_id,status").in("order_id",orders.map(o=>o.id)).abortSignal(signal);
 if(food.error)throw food.error;
 const statuses=new Map((food.data??[]).map(x=>[x.order_id,x.status]));
 return orders.map(o=>({...o,display_status:["cancelled","pending_payment"].includes(o.status)?o.status:statuses.get(o.id)??o.status}));
}
export async function loadAddresses(id,signal){
 const {data,error}=await client().from("addresses").select("id,label,full_name,phone,region,city,address,notes,delivery_type,pickup_station,is_default").eq("user_id",id).order("is_default",{ascending:false}).order("created_at",{ascending:false}).abortSignal(signal);
 if(error)throw error;return data??[];
}
export async function addAddress(id,input){
 const c=await verified(id);
 const fields={label:input.label.trim(),full_name:input.full_name.trim(),phone:normalizePhone(input.phone),region:input.region,city:input.city.trim(),address:input.address.trim(),notes:input.notes.trim()||null};
 if(fields.full_name.length<2||fields.city.length<2||fields.address.length<5||!fields.phone||!fields.region)throw Error("Complete all required address fields with a valid phone number.");
 const {error}=await c.from("addresses").insert({...fields,user_id:id,is_default:false,delivery_type:"door",pickup_station:null});
 if(error)throw Error("Could not save your address. Check your addresses before trying again.");
}
export async function deleteAddress(id,addressId){
 const c=await verified(id);
 const {error}=await c.from("addresses").delete().eq("user_id",id).eq("id",addressId);
 if(error)throw Error("Could not remove address.");
}
export async function saveName(id,name){
 const c=await verified(id);const value=name.trim();if(value.length<2||value.length>80)throw Error("Enter a valid full name.");
 const {data,error}=await c.from("profiles").update({display_name:value}).eq("id",id).select("id").maybeSingle();
 if(error||!data)throw Error("Could not update your profile.");
}

export async function loadNotifications(id,signal){
 const {data,error}=await client().from("notifications").select("id,title,body,read,created_at").eq("user_id",id).order("created_at",{ascending:false}).limit(30).abortSignal(signal);if(error)throw error;return data??[];
}
export async function markNotificationRead(id,n){
 const c=await verified(id);const {data,error}=await c.from("notifications").update({read:true}).eq("user_id",id).eq("id",n).select("id").maybeSingle();if(error||!data)throw Error("Could not mark notification read.");
}

export async function loadOrderDetail(user,id,signal){
 const c=client();
 const {data:order,error}=await c.from("orders").select("id,order_number,status,payment_status,payment_method,total,amount_paid,store_credit_applied,shipping_fee,discount,refund_status,created_at,delivery_type,delivery_address,delivery_city,delivery_region,pickup_station,order_items(id,name,price,qty,fulfillment_status,rider_name,rider_phone,tracking_note),order_status_history(status,created_at)").eq("id",id).eq("user_id",user).maybeSingle().abortSignal(signal);
 if(error||!order)throw Error("Order unavailable.");
 const {data:food,error:foodError}=await c.from("food_order_details").select("status,requested_for,accepted_at,preparing_at,ready_at,dispatched_at,completed_at").eq("order_id",id).maybeSingle().abortSignal(signal);
 if(foodError)throw foodError;
 const timeline=[...(order.order_status_history??[])];
 if(food)for(const [status,field] of [["accepted","accepted_at"],["preparing","preparing_at"],["ready","ready_at"],["out_for_delivery","dispatched_at"],["completed","completed_at"]])if(food[field])timeline.push({status,created_at:food[field]});
 timeline.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 return {order,food,timeline};
}

import {useAuth} from "@/hooks/use-auth";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ArrowLeft, Printer } from "lucide-react";
import { getSellerOrder } from "@/lib/seller-orders.functions";
import { code128Svg } from "@/lib/barcode128";
import { formatGHC } from "@/lib/store";

export const Route = createFileRoute("/seller/orders/$id_/slip")({
  head: () => ({ meta: [{ title: "Parcel slip — Kivora Seller Hub" }, { name: "robots", content: "noindex" }] }),
  component: ParcelSlip,
});

function ParcelSlip() {
  const { id } = Route.useParams();
  const fetchOrder = useServerFn(getSellerOrder);
  const {user}=useAuth();
  const { data: o, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-order",user?.id,id], enabled:!!user, queryFn: () => fetchOrder({ data: { orderId: id } }) });
  const [qr, setQr] = useState("");

  useEffect(() => {
    if (!o || o.partner_pickup) { setQr(""); return; }
    let live=true;setQr("");QRCode.toDataURL(`https://kivoragh.shop/orders/${o.id}`, { margin: 2, width: 240 }).then(v=>{if(live)setQr(v);}).catch(()=>{if(live)setQr("");});return()=>{live=false;};
  }, [o]);

  if (!user||isLoading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (isError) return <p className="p-6 text-sm">Unable to verify order and parcel details. <button onClick={()=>refetch()}>Retry</button></p>;
  if (!o) return <p className="p-6 text-sm">Order not found.</p>;

  if(o.pickup_verification_unavailable)return <p className="p-6 text-sm">Pickup assignment could not be verified. Printing is blocked for privacy. <button onClick={()=>refetch()} className="font-semibold text-primary">Retry</button></p>;
  if(o.status==="cancelled"||(o.payment_method!=="cod"&&o.payment_status!=="paid"))return <div className="p-6 text-sm">Printing blocked: cancelled or unconfirmed payment. <Link className="font-semibold text-primary" to="/seller/orders/$id" params={{id}}>Back to order</Link></div>;
  const partner=o.partner_pickup;
  if(partner&&(!partner.barcode||!/^KVP-[a-f0-9]{32}$/.test(partner.barcode)||o.payment_status!=="paid"||o.status==="cancelled"))return <p className="p-6 text-sm">Pickup slip unavailable until the eligible parcel is prepared and payment verified. <Link to="/seller/orders/$id" params={{id}}>Back to order</Link></p>;
  const cod = o.payment_method === "cod";
  const collect = o.sole_seller ? o.order_total : o.subtotal;
  const units = o.items.reduce((a, i) => a + i.qty, 0);

  return (
    <div className="p-4 max-w-2xl mx-auto print:p-0 print:max-w-none">
      <style>{`@media print { @page { size: A5; margin: 8mm; } body * { visibility: hidden; } #slip, #slip * { visibility: visible; } #slip { position: absolute; left: 0; top: 0; width: 100%; } }`}</style>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/seller/orders/$id" params={{ id }} className="flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft size={18} /> Back</Link>
        <button onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-bold"><Printer size={16} /> Print slip</button>
      </div>

      <p className="mb-3 text-xs text-muted-foreground print:hidden">A5 print layout · White paper in both themes. {partner?"Attach outside the sealed parcel. No product details or buyer contact information are printed.":"Check delivery and payment details before printing."}</p>
      {/* Slip is intentionally black-on-white for printing, regardless of theme */}
      <div id="slip" style={{ background: "#fff", color: "#000" }} className="border-2 border-dashed border-current rounded-lg p-4 font-sans text-[13px] leading-snug">
        <div className="flex items-start justify-between border-b-2 border-current pb-2">
          <div>
            <p className="text-2xl font-black tracking-tight">KIVORA<span style={{ color: "#F97316" }}>.</span></p>
            <p className="text-[10px] font-bold uppercase tracking-widest">Parcel slip · Ghana</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase font-bold">From</p>
            <p className="font-bold">{o.shop?.shop_name ?? "Kivora seller"}</p>
            <p className="text-[11px]">{[o.shop?.location, o.shop?.store_region].filter(Boolean).join(", ")}</p>
            {o.shop?.phone && <p className="text-[11px]">{o.shop.phone}</p>}
          </div>
        </div>

        <div className="mt-3 flex gap-3 items-center">
          <div className="flex-1 min-w-0">
            <div dangerouslySetInnerHTML={{ __html: code128Svg(partner?.barcode??o.order_number, 64) }} />
            <p className="mt-1 break-all text-center font-mono text-[11px] font-bold tracking-normal">{partner?.barcode??o.order_number}</p>
          </div>
          {!partner && qr && <img src={qr} alt="Order QR code" className="w-24 h-24 shrink-0" />}
        </div>

        <div className="mt-3 border-2 border-current rounded p-2 text-center" style={cod ? { background: "#000", color: "#fff" } : {}}>
          {cod ? (
            <>
              <p className="text-[11px] font-bold uppercase tracking-widest">Pay on delivery</p>
              <p className="text-2xl font-black">COLLECT {formatGHC(collect)}</p>
            </>
          ) : (
            <>
              <p className="text-lg font-black">PAID ONLINE</p>
              <p className="text-[11px] font-bold uppercase">Do not collect cash</p>
            </>
          )}
        </div>

        {partner?<div className="mt-3 space-y-2 border-2 border-current rounded p-2">
          <p className="text-[10px] uppercase font-bold">Deliver sealed parcel to pickup station</p>
          <p className="text-lg font-black">{partner.station_name} · {partner.station_code}</p><p>{partner.station_address}</p><p>{partner.station_town} · {partner.station_region}</p><p>Parcel size: {partner.parcel_size}</p>
          <p className="border-t border-current pt-2 font-black">SEALED PARCEL — DO NOT OPEN</p><p className="text-[11px]">Inspect exterior only. If damaged or tampered with, keep sealed and contact Kivora support before receipt or handover.</p>
        </div>:<><div className="mt-3 border-2 border-current rounded p-2">
          <p className="text-[10px] uppercase font-bold">Deliver to</p>
          <p className="text-lg font-black">{o.delivery_name ?? o.customer_name}</p>
          <p className="font-bold">{o.delivery_phone}</p>
          {o.delivery_type === "pickup" ? (
            <p className="font-bold">PICKUP: {o.pickup_station}</p>
          ) : (
            <p>{o.delivery_address}</p>
          )}
          <p className="font-bold uppercase">{[o.delivery_city, o.delivery_region].filter(Boolean).join(" · ")}</p>
          {o.delivery_notes && <p className="italic text-[11px] mt-1">Note: {o.delivery_notes}</p>}
        </div>

        <table className="w-full mt-3 text-[12px]">
          <thead><tr className="border-b border-current text-left"><th className="py-1">Item</th><th className="text-center">Qty</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {o.items.map((i) => (
              <tr key={i.id} className="border-b border-dotted border-current"><td className="py-1 pr-2">{i.name}</td><td className="text-center">{i.qty}</td><td className="text-right">{formatGHC(i.price * i.qty)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr className="font-bold"><td className="py-1">{units} unit(s)</td><td /><td className="text-right">{formatGHC(o.subtotal)}</td></tr></tfoot>
        </table></>}

        <div className="mt-4 grid grid-cols-2 gap-4 text-[11px]">
          <div><p>Dispatched by / date</p><div className="border-b border-current h-6" /></div>
          <div><p>Received by (signature)</p><div className="border-b border-current h-6" /></div>
        </div>
        <p className="mt-3 text-center text-[10px]">Ordered {new Date(o.created_at).toLocaleDateString()} · {partner?"Scan parcel barcode at pickup station":"Scan QR to track"} · kivoragh.shop · Help: 0257573471</p>
      </div>
    </div>
  );
}

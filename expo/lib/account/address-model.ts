import type { Address } from "./model";
import { isOrderId } from "./detail-model";

// Mirror the website's allowed Ghana delivery regions; no shipping prices are set here.
export const GHANA_REGIONS = ["Greater Accra","Ashanti","Central","Eastern","Western","Western North","Volta","Oti","Bono","Bono East","Ahafo","Northern","North East","Savannah","Upper East","Upper West"] as const;
export type AddressDraft = { label: string; full_name: string; phone: string; region: string; city: string; address: string; notes: string };
export function addressDraft(original?: Address | null): AddressDraft {
  return { label: original?.label ?? "", full_name: original?.full_name ?? "", phone: original?.phone ?? "", region: original?.region ?? "", city: original?.city ?? "", address: original?.address ?? "", notes: original?.notes ?? "" };
}
export function locationChanged(draft: AddressDraft, original: Address) {
  return draft.region.trim() !== original.region || draft.city.trim() !== original.city || draft.address.trim() !== original.address;
}
export function addressValues(draft: AddressDraft, original?: Address | null) {
  const clean = (value: string, max: number, min = 0) => {
    const s = value.trim();
    if (s.length < min || s.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) throw new Error("Check the address fields and lengths.");
    return s;
  };
  const region = clean(draft.region, 30, 1);
  if (!GHANA_REGIONS.some(r => r === region)) throw new Error("Choose one of Ghana's regions.");
  const phone = clean(draft.phone, 20, 7);
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone) || phone.replace(/\D/g,"").length < 7) throw new Error("Enter a valid contact phone.");
  const fields = { label: clean(draft.label,60) || null, full_name: clean(draft.full_name,100,2), phone, region,
    city: clean(draft.city,100,2), address: clean(draft.address,300,3), notes: clean(draft.notes,500) || null };
  // Match the website: a changed address must not keep an old map pin.
  // If location text is unchanged, omit the coordinate columns to keep the stored pin.
  return !original || locationChanged(draft, original) ? { ...fields, latitude: null, longitude: null } : fields;
}
export function addressWriteQuery(userId: string, original: Address) {
  if (!isOrderId(userId) || !isOrderId(original.id) || original.user_id !== userId || original.delivery_type !== "door") throw new Error("Only your own door-delivery address can be changed.");
  if (!original.updated_at || !Number.isFinite(Date.parse(original.updated_at))) throw new Error("Reload the address before making changes.");
  return "id=eq." + encodeURIComponent(original.id) + "&user_id=eq." + encodeURIComponent(userId) + "&delivery_type=eq.door&updated_at=eq." + encodeURIComponent(original.updated_at) + "&select=id,user_id";
}

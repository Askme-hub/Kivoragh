// Public, non-secret settings only. Keys and privileged work stay on the Kivora server.
export const SITE_URL = "https://kivoragh.shop";
// Lovable Cloud's public address and publishable key: the same pair the website ships to every browser.
// They grant only what the database's access rules allow a signed-out visitor to read.
export const BACKEND_URL = "https://c--dafce493-20b9-4c31-9710-e7ebf68a77d7-prod.lovable.cloud";
export const BACKEND_PUBLIC_KEY = "sb_publishable_6zVbP_OZMESpjV5oYlRPSg_5_z1Vpw7";
export const SUPPORT_PHONE = "025 757 3471";
export const SUPPORT_WHATSAPP = "025 757 3471";
export const SUPPORT_EMAIL = "support@kivoragh.shop";

/** Digits for a tel: link, e.g. "tel:0257573471". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** A WhatsApp chat link with Ghana's country code, e.g. "https://wa.me/233257573471". */
export function whatsappHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const international = digits.startsWith("233") ? digits : digits.startsWith("0") ? `233${digits.slice(1)}` : digits;
  return `https://wa.me/${international}`;
}

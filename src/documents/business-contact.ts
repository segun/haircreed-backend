import { isEmail } from "class-validator";

export const DEFAULT_BUSINESS_EMAIL = "support@haircreed.com";
export const WHATSAPP_NUMBER = "+234 812 432 8001";
export const INSTAGRAM_HANDLE = "@haircreed";

const emailPattern =
  /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi;

export function businessEmailFromAddress(address: string): string | undefined {
  return (address.match(emailPattern) || []).pop();
}

export function configuredBusinessEmail(
  settings?: { businessEmail?: unknown } | null,
): string {
  const email =
    typeof settings?.businessEmail === "string"
      ? settings.businessEmail.trim()
      : "";
  return email && isEmail(email) ? email : DEFAULT_BUSINESS_EMAIL;
}

export function addressWithBusinessEmail(
  address: string,
  fallback = DEFAULT_BUSINESS_EMAIL,
): string {
  const trimmed = address.trim();
  if (!trimmed) return trimmed;
  const lastLine = trimmed.split(/\r?\n/).pop() || "";
  if (businessEmailFromAddress(lastLine)) return trimmed;
  return `${trimmed}\n${businessEmailFromAddress(trimmed) || fallback}`;
}

import { normalizePhone } from "./club.ts";

export type EmergencyContact = {
  name: string;
  relationship: string;
  phone: string;
};
export function normalizeEmergencyContact(
  contact: EmergencyContact,
): EmergencyContact {
  const name = contact.name.trim();
  const relationship = contact.relationship.trim();
  if (name.length < 2 || name.length > 120)
    throw new Error("Enter your emergency contact’s full name.");
  if (relationship.length < 2 || relationship.length > 80)
    throw new Error("Enter your relationship to the emergency contact.");
  let phone = contact.phone.replace(/[\s()\-]/g, "");
  if (/^0[2378][0-9]{8}$/.test(phone)) phone = `+61${phone.slice(1)}`;
  try {
    phone = normalizePhone(phone);
  } catch {
    throw new Error(
      "Enter the emergency contact’s phone number, including the country code for numbers outside Australia.",
    );
  }
  return { name, relationship, phone };
}

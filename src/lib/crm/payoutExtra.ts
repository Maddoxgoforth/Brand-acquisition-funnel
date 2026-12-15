import { query } from "./db";
import { isDemoId } from "./partnerDemo";
import { validRouting } from "./payoutDetails";

// Extra payout info (owner's request, Dec 15 2026): the partner's mailing
// address and wire routing number so the owner can send a wire, and an
// optional Zelle name + phone. Partners who already saved bank details get a
// popup on every portal page until they've answered (see PayoutInfoPopup).

export type PayoutExtra = {
  street: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  wireRouting: string;
  zelle: "" | "yes" | "no";
  zelleName: string;
  zellePhone: string;
  updatedAt: string;
};

type Row = {
  street: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  wire_routing: string;
  zelle: string;
  zelle_name: string;
  zelle_phone: string;
  updated_at: string | Date;
};

const toExtra = (r: Row): PayoutExtra => ({
  street: r.street,
  street2: r.street2,
  city: r.city,
  state: r.state,
  zip: r.zip,
  wireRouting: r.wire_routing,
  zelle: r.zelle === "yes" || r.zelle === "no" ? r.zelle : "",
  zelleName: r.zelle_name,
  zellePhone: r.zelle_phone,
  updatedAt: new Date(r.updated_at).toISOString(),
});

export async function payoutExtra(partnerId: string): Promise<PayoutExtra | null> {
  if (isDemoId(partnerId)) return null;
  const [row] = await query<Row>(`SELECT * FROM crm_partner_payout_extra WHERE partner_id = $1`, [partnerId]);
  return row ? toExtra(row) : null;
}

// What the popup should ask for next: the address first, then Zelle.
// Only for partners who have set up bank payouts.
export type PayoutAsk = "address" | "zelle" | null;
export async function payoutAsk(partnerId: string): Promise<PayoutAsk> {
  if (isDemoId(partnerId)) return null;
  const [row] = await query<{ has_bank: boolean; street: string | null; zelle: string | null }>(
    `SELECT EXISTS (SELECT 1 FROM crm_partner_payout_details d WHERE d.partner_id = $1) AS has_bank,
            e.street, e.zelle
       FROM (SELECT 1) one LEFT JOIN crm_partner_payout_extra e ON e.partner_id = $1`,
    [partnerId]
  );
  if (!row?.has_bank) return null;
  if (!row.street) return "address";
  if (!row.zelle) return "zelle";
  return null;
}

const STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU VI AS MP".split(" ")
);

export type AddressResult = "saved" | "missing_street" | "missing_city" | "bad_state" | "bad_zip" | "bad_wire_routing";

export async function savePayoutAddress(
  partnerId: string,
  input: { street: string; street2: string; city: string; state: string; zip: string; wireRouting: string }
): Promise<AddressResult> {
  const street = input.street.trim().slice(0, 160);
  const street2 = input.street2.trim().slice(0, 160);
  const city = input.city.trim().slice(0, 80);
  const state = input.state.trim().toUpperCase();
  const zip = input.zip.trim();
  const wire = input.wireRouting.replace(/\D/g, "");
  if (!street) return "missing_street";
  if (!city) return "missing_city";
  if (!STATES.has(state)) return "bad_state";
  if (!/^\d{5}(-\d{4})?$/.test(zip)) return "bad_zip";
  if (wire && !validRouting(wire)) return "bad_wire_routing";
  await query(
    `INSERT INTO crm_partner_payout_extra (partner_id, street, street2, city, state, zip, wire_routing, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())
     ON CONFLICT (partner_id) DO UPDATE SET street = $2, street2 = $3, city = $4, state = $5, zip = $6,
       wire_routing = $7, updated_at = now()`,
    [partnerId, street, street2, city, state, zip, wire]
  );
  return "saved";
}

export type ZelleResult = "saved" | "missing_name" | "bad_phone";

export async function savePayoutZelle(
  partnerId: string,
  input: { choice: string; name: string; phone: string }
): Promise<ZelleResult> {
  if (input.choice !== "yes") {
    await query(
      `INSERT INTO crm_partner_payout_extra (partner_id, zelle, updated_at) VALUES ($1, 'no', now())
       ON CONFLICT (partner_id) DO UPDATE SET zelle = 'no', updated_at = now()`,
      [partnerId]
    );
    return "saved";
  }
  const name = input.name.trim().slice(0, 120);
  let phone = input.phone.replace(/\D/g, "");
  if (phone.length === 11 && phone.startsWith("1")) phone = phone.slice(1);
  if (!name) return "missing_name";
  if (!/^\d{10}$/.test(phone)) return "bad_phone";
  const pretty = `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}`;
  await query(
    `INSERT INTO crm_partner_payout_extra (partner_id, zelle, zelle_name, zelle_phone, updated_at) VALUES ($1, 'yes', $2, $3, now())
     ON CONFLICT (partner_id) DO UPDATE SET zelle = 'yes', zelle_name = $2, zelle_phone = $3, updated_at = now()`,
    [partnerId, name, pretty]
  );
  return "saved";
}

// Past leads to call first (owner, Nov 30 2026): the ones whose application
// says they're 18+ or have a job. Most forms never asked either, so these were
// picked by reading the written answers. Values are crm_leads.seq, best first.
const FIRST = [
  // 18+ and working
  2212,
  // say they have a job
  2120, 1998, 2149, 1804, 1606, 1612, 1871,
  // run their own business
  2127, 1602,
  // 18+ (picked an adult age, said so, in college, or were 17 over a year ago)
  2193, 2158, 1684, 1633, 1683, 1675, 1635, 1686, 1618, 1660, 2097, 2143, 2213, 1888, 2311, 2334, 1619,
  // have a job but said they were under 18
  1620, 1907, 2328,
  // has a job, no phone number
  1613,
];

const AGE = `extra->>'How old are you today? Choose the best option below:'`;

// The written-in picks, then anyone else who chose an adult age, then the rest
// in the order they were added.
export const PAST_LEAD_ORDER = `array_position(ARRAY[${FIRST.join(",")}]::bigint[], seq::bigint) ASC NULLS LAST,
  (coalesce(${AGE}, '') IN ('18-21', '21-24', '25+')) DESC, seq ASC`;

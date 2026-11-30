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

  // Next best (owner asked for more): never gave an age or job, but the answers
  // hint at one. Anyone who said or sounded like a kid, and joke answers, left out.
  // picked over college, or earning
  1999, 2162, 2164, 2366, 2327, 2355, 2371, 2330, 2374, 2400, 2412, 2332, 2385,
  // want to add to their income / leave their career, with $500+ to invest
  2199, 2156, 2230, 2053, 2251, 1798, 1887,
  // $2,000+ to invest
  2150, 2152, 2216, 2250, 2242, 1860, 1843, 1973,
  // want to add to their income / leave their career
  2166, 2147, 2263, 2268, 2185, 2232, 2235, 2270, 2276, 2279, 2265, 2009, 2059, 2084, 2135, 1926, 1800, 2029, 2121,
  // $500-$2,000 to invest
  2153, 2138, 2144, 2160, 2170, 2176, 2183, 2194, 2203, 2215, 2225, 2227, 2228, 2234, 2256, 2274, 2283,
  1820, 1867, 1883, 1885, 1893, 1912, 1945, 1946, 1960, 1965, 1992, 1996, 2033, 2102, 2106, 2124,
];

const AGE = `extra->>'How old are you today? Choose the best option below:'`;

// The written-in picks, then anyone else who chose an adult age, then the rest
// in the order they were added.
export const PAST_LEAD_ORDER = `array_position(ARRAY[${FIRST.join(",")}]::bigint[], seq::bigint) ASC NULLS LAST,
  (coalesce(${AGE}, '') IN ('18-21', '21-24', '25+')) DESC, seq ASC`;

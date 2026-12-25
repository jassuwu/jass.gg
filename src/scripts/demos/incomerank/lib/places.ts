/**
 * places.ts: what people call a country, for when the ride says one out loud.
 * The World Bank writes "Congo, Dem. Rep."; nobody has ever said that. With its "the", if it has one.
 */
const SAID: Record<string, string> = {
  "Russian Federation": "Russia",
  "Egypt, Arab Rep.": "Egypt",
  "Congo, Dem. Rep.": "the DR Congo",
  "Congo, Rep.": "the Republic of the Congo",
  "Viet Nam": "Vietnam",
  "Iran, Islamic Rep.": "Iran",
  Turkiye: "Türkiye",
  "Korea, Rep.": "South Korea",
  "Yemen, Rep.": "Yemen",
  "Cote d'Ivoire": "Côte d'Ivoire",
  "Syrian Arab Republic": "Syria",
  "Lao PDR": "Laos",
  "Kyrgyz Republic": "Kyrgyzstan",
  "Slovak Republic": "Slovakia",
  "Gambia, The": "the Gambia",
  "Micronesia, Fed. Sts.": "Micronesia",
  "United States": "the US",
  "United Kingdom": "the UK",
  "United Arab Emirates": "the UAE",
  Netherlands: "the Netherlands",
  Philippines: "the Philippines",
  "Dominican Republic": "the Dominican Republic",
  "Central African Republic": "the Central African Republic",
  Maldives: "the Maldives",
  Seychelles: "the Seychelles",
  Comoros: "the Comoros",
  "Marshall Islands": "the Marshall Islands",
  "Solomon Islands": "the Solomon Islands",
  "Sao Tome and Principe": "São Tomé and Príncipe",
};

export const spoken = (name: string) => SAID[name] ?? name;

/** For the list you pick yours from: no "the", and no short forms. */
const LISTED: Record<string, string> = {
  "United States": "United States",
  "United Kingdom": "United Kingdom",
  "United Arab Emirates": "United Arab Emirates",
  "Congo, Rep.": "Congo",
};
export const listed = (name: string) =>
  LISTED[name] ?? spoken(name).replace(/^the /, "");

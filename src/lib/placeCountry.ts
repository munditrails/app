// The news feed (GDELT) files places in Gaza and the West Bank under "Israel". They're shown as the Palestinian
// Territories instead (the UK Foreign Office's wording), by the feed's own country code when it has one, else by
// where the place is or its name.
const PALESTINE = 'Palestinian Territories';
const GAZA = /\b(gaza|rafah|khan y(?:ou|o|u)n[ie]s|jabalia|jabaliya|deir al[- ]balah|beit hanoun|beit lahia|nuseirat|bureij|maghazi)\b/i;
const WEST_BANK = /\b(west bank|jenin|nablus|ramallah|hebron|al[- ]khalil|tulkarm|tulkarem|qalqilya|bethlehem|jericho|tubas|salfit|nur shams|balata)\b/i;

/** Gaza Strip, roughly (a box along the coast, cut at its eastern edge). */
function inGaza([lat, lng]: [number, number]) {
  if (lat < 31.22 || lat > 31.6 || lng < 34.2 || lng > 34.57) return false;
  // The eastern border runs from about (31.22, 34.27) to (31.59, 34.57).
  return lng <= 34.27 + (lat - 31.22) * (0.3 / 0.37);
}

export function placeCountry(place: string, country: string, at?: [number, number], code?: string): string {
  if (code === 'GZ' || code === 'WE') return PALESTINE;
  if (!/^israel$/i.test(country.trim())) return country;
  if (GAZA.test(place) || WEST_BANK.test(place) || (at && inGaza(at))) return PALESTINE;
  return country;
}

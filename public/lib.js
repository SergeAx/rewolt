const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function parseQuery(input) {
  const words = input.trim().split(/\s+/).filter(Boolean);
  const isExclusion = (w) => w.length > 1 && w.startsWith("-");
  return {
    text: words.filter((w) => !isExclusion(w)).join(" "),
    include: words.filter((w) => !isExclusion(w)).map(fold),
    exclude: words.filter(isExclusion).map((w) => fold(w.slice(1))),
  };
}

export function searchBody(text, type, { lat, lon }) {
  const body = { q: text, target: "items", lat, lon };
  if (type) {
    const values = [{ slug: type, title: "", selected: true }];
    body.sorting_and_filtering_v2 = { sections: [{ slug: "product_line", values }] };
  }
  return body;
}

export function matches(name, { include, exclude }, strict) {
  const folded = fold(name);
  return (
    !exclude.some((w) => folded.includes(w)) &&
    (!strict || include.every((w) => folded.includes(w)))
  );
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function parseMinutes(range) {
  const nums = (range ?? "").match(/\d+/g)?.map(Number);
  return nums ? nums.reduce((a, b) => a + b) / nums.length : Infinity;
}

const UNITS = {
  "per-kg": ["kg", 1],
  "per-100g": ["kg", 10],
  "per-l": ["l", 1],
  "per-100ml": ["l", 10],
};

const AMOUNT = /(?:(\d+) ?[x×] ?)?(?<!\d[.,–-]?)(\d+(?:[.,]\d+)?)\s?(kg|gr?|ml|l)(?![\p{L}\d'’])/giu;
const UNCLEAR_COUNT = /\d ?[x×](?!\p{L})|(?<!\p{L})[x×] ?\d|pack|\s\+\s.*\d/iu;

function unitPriceFromName(name, price) {
  const amounts = [...name.matchAll(AMOUNT)];
  if (amounts.length !== 1) return null;
  const [, count, size, unit] = amounts[0];
  if (!count && UNCLEAR_COUNT.test(name)) return null;
  const amount = (count ?? 1) * size.replace(",", ".");
  if (!amount) return null;
  const isBase = /^(kg|l)$/i.test(unit);
  return { unit: /g/i.test(unit) ? "kg" : "l", unitPrice: Math.round((price / amount) * (isBase ? 1 : 1000)) };
}

export function unitPrice({ unit_price, unit_price_type, description, name = "", price }) {
  if (unit_price && UNITS[unit_price_type]) {
    const [unit, factor] = UNITS[unit_price_type];
    return { unit, unitPrice: unit_price * factor };
  }
  // K-Market stores leave the fields empty and end the description with "1,35 €/l".
  const [, amount, unit] = description?.match(/(?<![\d.,])(\d+(?:[.,]\d+)?) ?€\/(kg|l)\s*$/) ?? [];
  if (amount) return { unit, unitPrice: Math.round(amount.replace(",", ".") * 100) };
  return unitPriceFromName(name, price) ?? { unitPrice: Infinity };
}

export function venueLocations(pages) {
  const locations = new Map();
  for (const page of pages) {
    for (const section of page.sections ?? []) {
      for (const { venue } of section.items ?? []) {
        if (venue?.location) {
          const [lon, lat] = venue.location;
          locations.set(venue.id, { lat, lon });
        }
      }
    }
  }
  return locations;
}

export function toItems(page, here, locations) {
  const items = new Map();
  for (const { template, menu_item: m, link } of (page.sections ?? []).flatMap((s) => s.items ?? [])) {
    if (template !== "search-menu-item" || !m || m.is_available === false) continue;
    const details = link?.menu_item_details ?? {};
    const venue = locations.get(m.venue_id);
    items.set(`${m.venue_id}/${m.id}`, {
      name: m.name,
      venueId: m.venue_id,
      slug: details.venue_slug,
      venue: m.venue_name,
      price: m.price,
      currency: m.currency,
      ...unitPrice(details),
      image: m.image?.url,
      rating: m.venue_rating?.score,
      estimate: m.estimate_range,
      minutes: parseMinutes(m.estimate_range),
      km: venue ? distanceKm(here, venue) : Infinity,
      url:
        details.venue_slug &&
        `https://wolt.com/en/${details.country.toLowerCase()}/${details.city_slug}/restaurant/${details.venue_slug}/itemid-${m.id}`,
    });
  }
  return [...items.values()];
}

const compare = (a, b) => (a === b ? 0 : a < b ? -1 : 1);

const SORT_KEYS = {
  distance: ["km", "minutes"],
  time: ["minutes", "km"],
  unit: ["unitPrice", "km"],
};

export function sortItems(items, by) {
  const [first, second] = SORT_KEYS[by];
  return items.toSorted((a, b) => compare(a[first], b[first]) || compare(a[second], b[second]));
}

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

export function unitPrice({ unit_price, unit_price_type, description }) {
  if (unit_price && UNITS[unit_price_type]) {
    const [unit, factor] = UNITS[unit_price_type];
    return { unit, unitPrice: unit_price * factor };
  }
  // K-Market stores leave the fields empty and end the description with "1,35 €/l".
  const [, amount, unit] = description?.match(/(?<![\d.,])(\d+(?:[.,]\d+)?) ?€\/(kg|l)\s*$/) ?? [];
  return amount ? { unit, unitPrice: Math.round(amount.replace(",", ".") * 100) } : { unitPrice: Infinity };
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

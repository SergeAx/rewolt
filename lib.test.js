import { expect, test } from "bun:test";
import { distanceKm, matches, parseMinutes, parseQuery, searchBody, sortItems, toItems, unitPrice, venueLocations } from "./public/lib.js";

test("exclusions are not sent to Wolt", () => {
  expect(parseQuery(" pizza  -kebab ")).toEqual({ text: "pizza", include: ["pizza"], exclude: ["kebab"] });
});

test("a venue type is sent to Wolt as a product line filter", () => {
  const place = { lat: 60, lon: 25, label: "Home" };
  expect(searchBody("milk", "", place)).toEqual({ q: "milk", target: "items", lat: 60, lon: 25 });
  expect(searchBody("milk", "pharmacy", place).sorting_and_filtering_v2).toEqual({
    sections: [{ slug: "product_line", values: [{ slug: "pharmacy", title: "", selected: true }] }],
  });
});

test("strict matching needs every word, ignoring case and diacritics", () => {
  const q = parseQuery("pâté maison");
  expect(matches("Maison PATE", q, true)).toBe(true);
  expect(matches("Pate", q, true)).toBe(false);
  expect(matches("Pate", q, false)).toBe(true);
});

test("exclusions apply even when matching is loose", () => {
  expect(matches("Kebabpizza", parseQuery("pizza -kebab"), false)).toBe(false);
});

test("distance and estimate parsing", () => {
  expect(distanceKm({ lat: 60, lon: 25 }, { lat: 61, lon: 25 })).toBeCloseTo(111.2, 1);
  expect(parseMinutes("25-35")).toBe(30);
  expect(parseMinutes(undefined)).toBe(Infinity);
});

test("sorting breaks ties by the other key and puts unknowns last", () => {
  const items = [
    { id: "unknown", km: Infinity, minutes: 20 },
    { id: "slow", km: 1, minutes: 40 },
    { id: "fast", km: 1, minutes: 20 },
    { id: "far", km: 5, minutes: 10 },
  ];
  expect(sortItems(items, "distance").map((i) => i.id)).toEqual(["fast", "slow", "far", "unknown"]);
  expect(sortItems(items, "time").map((i) => i.id)).toEqual(["far", "fast", "unknown", "slow"]);
});

test("unit prices are normalised to a kilogram or a litre", () => {
  expect(unitPrice({ unit_price: 219, unit_price_type: "per-kg" })).toEqual({ unit: "kg", unitPrice: 219 });
  expect(unitPrice({ unit_price: 399, unit_price_type: "per-100ml" })).toEqual({ unit: "l", unitPrice: 3990 });
});

test("a unit price is read from the end of the description", () => {
  expect(unitPrice({ description: "Fresh milk.\n1,35 €/l" })).toEqual({ unit: "l", unitPrice: 135 });
  expect(unitPrice({ description: "Crackers\n37.90 €/kg" })).toEqual({ unit: "kg", unitPrice: 3790 });
});

test.each([
  ["Losos fileti Banga 120 g", 30000, "kg", 250000],
  ["Sardine u ulju 160G", 37000, "kg", 231250],
  ["Jadranska sardina 95gr Podravka", 12700, "kg", 133684],
  ["Blago Soljena Harenga 2.2Kg", 262500, "kg", 119318],
  ["Jogurt 2,8% 0,25l", 8000, "l", 32000],
  ["EVA SKUSA FIL. UM. RAJC.170g", 17000, "kg", 100000],
  ["Tunjevina - 3x60g", 54000, "kg", 300000],
])("the unit price of %s is calculated from its name", (name, price, unit, expected) => {
  expect(unitPrice({ name, price })).toEqual({ unit, unitPrice: expected });
});

test.each([
  "Pizza Pepperoni + Coca Cola 0.33l",
  "2 x Pizza ja 1,5L juoma",
  "Pepsi 1.5L X4",
  "Beer 0,33l 6-pack",
  "Tuna in olive oil 170g/120g",
  "Diapers 9-14kg",
  "Hair dye 5 L'Oréal",
  "Pizza 32 cm",
])("%s has no clear amount, so no unit price", (name) => {
  expect(unitPrice({ name, price: 1000 })).toEqual({ unitPrice: Infinity });
});

test("the store's own unit price wins over the name", () => {
  const item = { name: "Beer 330ml", price: 135, unit_price: 364, unit_price_type: "per-l" };
  expect(unitPrice(item)).toEqual({ unit: "l", unitPrice: 364 });
});

test("items not priced by weight or volume have no unit price", () => {
  const none = { unitPrice: Infinity };
  expect(unitPrice({ unit_price: 50, unit_price_type: "per-piece" })).toEqual(none);
  expect(unitPrice({ description: "Was 2 €/l, now cheaper" })).toEqual(none);
  expect(unitPrice({})).toEqual(none);
});

test("sorting by unit price puts items without one last", () => {
  const items = [
    { id: "none", unitPrice: Infinity, km: 1 },
    { id: "dear", unitPrice: 300, km: 1 },
    { id: "cheap", unitPrice: 100, km: 5 },
    { id: "cheap and near", unitPrice: 100, km: 2 },
  ];
  expect(sortItems(items, "unit").map((i) => i.id)).toEqual(["cheap and near", "cheap", "dear", "none"]);
});

test("anything but an available menu item is dropped", () => {
  const menu_item = { id: "i", venue_id: "v", name: "Pizza", estimate_range: "20-30" };
  const items = [
    { template: "search-menu-item", menu_item },
    { template: "banner-small", menu_item: { ...menu_item, id: "ad" } },
    { template: "search-menu-item", menu_item: { ...menu_item, id: "gone", is_available: false } },
  ];
  expect(toItems({ sections: [{ items }] }, { lat: 0, lon: 0 }, new Map())).toHaveLength(1);
});

test("venue coordinates arrive as [lon, lat]", () => {
  const page = { sections: [{ items: [{ venue: { id: "v", location: [24.9, 60.1] } }, {}] }] };
  expect(venueLocations([page]).get("v")).toEqual({ lat: 60.1, lon: 24.9 });
});

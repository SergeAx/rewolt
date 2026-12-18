import { expect, test } from "bun:test";
import { distanceKm, matches, parseMinutes, parseQuery, searchBody, sortItems, toItems, venueLocations } from "./public/lib.js";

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

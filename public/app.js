import { matches, parseQuery, searchBody, sortItems, toItems, venueLocations } from "./lib.js";

const $ = (id) => document.getElementById(id);
const store = {
  get: (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
  set: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
};

const MAX_VENUE_LOOKUPS = 30;

let here = store.get("place");
let locations = null;
let locationsFor = null;
let found = null;
let query = null;
let searchNo = 0;

async function api(path, params = {}, body) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api${path}${qs && `?${qs}`}`, body && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Wolt answered ${res.status}`);
  return res.json();
}

function status(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

function loadLocations({ lat, lon }) {
  const place = `${lat},${lon}`;
  if (locationsFor !== place) {
    locationsFor = place;
    locations = Promise.allSettled(
      ["restaurants", "retail"].map((page) => api(`/v1/pages/${page}`, { lat, lon })),
    ).then((pages) => {
      if (pages.some((p) => p.status === "rejected") && locationsFor === place) locationsFor = null;
      return venueLocations(pages.flatMap((p) => p.value ?? []));
    });
  }
  return locations;
}

async function fillMissing(items, known, { lat, lon }) {
  const missing = new Map(
    items.filter((i) => !known.has(i.venueId) && i.slug).map((i) => [i.venueId, i.slug]),
  );
  await Promise.allSettled(
    [...missing].slice(0, MAX_VENUE_LOOKUPS).map(async ([id, slug]) => {
      const venue = await api(`/order-xp/web/v1/venue/slug/${slug}/dynamic/`, { lat, lon });
      const [venueLon, venueLat] = venue.venue_raw.location.coordinates;
      known.set(id, { lat: venueLat, lon: venueLon });
    }),
  );
  return missing.size > 0;
}

async function search() {
  const no = ++searchNo;
  const input = $("q").value.trim();
  const parsed = parseQuery(input);
  const type = $("type").value;
  const qs = new URLSearchParams({ ...(input && { q: input }), ...(type && { type }) }).toString();
  history.replaceState(null, "", qs ? `?${qs}` : "/");
  found = null;
  render();
  if (!here) return status("Set a delivery address first.", true);
  if (!parsed.text) return status("");

  status("Searching…");
  const place = here;
  try {
    const [page, known] = await Promise.all([
      api("/v1/pages/search", {}, searchBody(parsed.text, type, place)),
      loadLocations(place),
    ]);
    if (no !== searchNo) return;
    query = parsed;
    found = toItems(page, place, known);
    render();
    if ((await fillMissing(found, known, place)) && no === searchNo) {
      found = toItems(page, place, known);
      render();
    }
  } catch (err) {
    if (no === searchNo) status(`Search failed: ${err.message}`, true);
  }
}

function money(amount, currency) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);
}

function card(item) {
  const li = $("card").content.cloneNode(true);
  const set = (cls, text) => (li.querySelector(`.${cls}`).textContent = text);
  set("name", item.name);
  set("venue", item.rating ? `${item.venue} · ★ ${item.rating.toFixed(1)}` : item.venue);
  set("km", Number.isFinite(item.km) ? `${item.km.toFixed(1)} km` : "? km");
  set("eta", item.estimate ? `${item.estimate} min` : "no estimate");
  set("price", money(item.price, item.currency));
  set("unit", item.unit ? `${money(item.unitPrice, item.currency)}/${item.unit}` : "");
  if (item.url) li.querySelector("a").href = item.url;
  const img = li.querySelector("img");
  if (item.image) img.src = `${item.image}?w=200`;
  else img.style.visibility = "hidden";
  return li;
}

function render() {
  const by = document.querySelector("[name=sort]:checked").value;
  $("results").className = `by-${by}`;
  if (!found) return $("results").replaceChildren();
  const shown = sortItems(found.filter((i) => matches(i.name, query, $("strict").checked)), by);
  $("results").replaceChildren(...shown.map(card));
  const hidden = found.length - shown.length;
  status(`${shown.length} found${hidden ? `, ${hidden} non-matching hidden` : ""}`);
}

function setPlace(place) {
  here = place;
  store.set("place", place);
  $("address").value = place.label;
  $("suggestions").hidden = true;
  loadLocations(place);
  search();
}

async function pickSuggestion({ place_id, description }) {
  try {
    const { results } = await api("/v1/google/geocode/json", { place_id, language: "en" });
    const { lat, lng } = results[0].geometry.location;
    setPlace({ lat, lon: lng, label: description });
  } catch (err) {
    status(`Address lookup failed: ${err.message}`, true);
  }
}

function suggestion(prediction) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = prediction.description;
  button.addEventListener("click", () => pickSuggestion(prediction));
  const li = document.createElement("li");
  li.append(button);
  return li;
}

async function suggest() {
  const input = $("address").value.trim();
  if (input.length < 3) return ($("suggestions").hidden = true);
  try {
    const { predictions } = await api("/v1/google/places/autocomplete/json", { input, language: "en" });
    if (input !== $("address").value.trim()) return;
    $("suggestions").replaceChildren(...predictions.map(suggestion));
    $("suggestions").hidden = !predictions.length;
  } catch (err) {
    status(`Address lookup failed: ${err.message}`, true);
  }
}

let typing;
$("address").addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(suggest, 300);
});

$("address").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !$("suggestions").hidden) $("suggestions").querySelector("button")?.click();
  if (e.key === "Escape") $("suggestions").hidden = true;
});

$("locate").addEventListener("click", () => {
  status("Locating…");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => setPlace({ lat: coords.latitude, lon: coords.longitude, label: "My location" }),
    (err) => status(`Location unavailable: ${err.message}`, true),
  );
});

$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  search();
});
$("type").addEventListener("change", search);
$("strict").addEventListener("change", render);
$("sort").addEventListener("change", (e) => {
  store.set("sort", e.target.value);
  render();
});

const sort = store.get("sort");
if (sort) document.querySelector(`[name=sort][value="${sort}"]`).checked = true;
const params = new URLSearchParams(window.location.search);
$("q").value = params.get("q") ?? "";
$("type").value = params.get("type") ?? "";
if ($("type").selectedIndex < 0) $("type").value = "";
if (here) {
  $("address").value = here.label;
  loadLocations(here);
}
search();

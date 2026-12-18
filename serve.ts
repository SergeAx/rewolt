// Wolt answers 403 to browser requests from foreign origins, hence this proxy.
const UPSTREAM = "https://consumer-api.wolt.com";
const ALLOWED = new Set([
  "POST /v1/pages/search",
  "GET /v1/pages/restaurants",
  "GET /v1/pages/retail",
  "GET /v1/google/places/autocomplete/json",
  "GET /v1/google/geocode/json",
]);
const VENUE = /^\/order-xp\/web\/v1\/venue\/slug\/[\w-]+\/dynamic\/$/;
const PUBLIC = new Map([
  ["/", "index.html"],
  ["/style.css", "style.css"],
  ["/app.js", "app.js"],
  ["/lib.js", "lib.js"],
]);

async function proxy(req: Request, path: string, search: string) {
  const allowed = ALLOWED.has(`${req.method} ${path}`) || (req.method === "GET" && VENUE.test(path));
  if (!allowed) return new Response("Not found", { status: 404 });
  try {
    const res = await fetch(UPSTREAM + path + search, {
      method: req.method,
      headers: { "Content-Type": "application/json" },
      body: req.method === "POST" ? await req.text() : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(res.body, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  } catch (err) {
    console.error(`${path}: ${err}`);
    return new Response("Wolt is unreachable", { status: 502 });
  }
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 8080),
  idleTimeout: 60,
  fetch(req) {
    const { pathname, search } = new URL(req.url);
    if (pathname.startsWith("/api/")) return proxy(req, pathname.slice(4), search);
    const file = PUBLIC.get(pathname);
    return file
      ? new Response(Bun.file(`${import.meta.dir}/public/${file}`))
      : new Response("Not found", { status: 404 });
  },
});

console.log(`rewolt: http://localhost:${server.port}`);

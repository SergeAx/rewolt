# rewolt

Wolt item search without the noise: only what you typed, sorted by distance,
delivery time or price per kg/l.

## Run

```sh
bun serve.ts
```

Open <http://localhost:8080> (set `PORT` to change it), pick a delivery address
and search. On Windows, `rewolt.cmd` does both: it starts the server and opens the
page.

- `pizza -kebab` finds pizza and drops every name containing "kebab".
- Untick **Name contains every word** to see Wolt's fuzzy matches too, such as
  "oat drink" for `oat milk`.
- Pick a venue type, such as restaurants, groceries or pharmacies, to search only
  there.

## Test

```sh
bun test
```

## How it works

`public/` is a plain static page with no build step. `serve.ts` serves it and
relays a fixed list of Wolt API calls, because Wolt answers 403 to browsers on
any other site.

Wolt returns at most 200 items per search, so sorting covers those 200. The
venue type filter runs on Wolt's side, so it gets 200 items of its own. Items
carry no coordinates: distance is a straight line to the venue, whose location
comes from Wolt's venue lists.

The price per kg or litre is the store's own figure where there is one, and
leaves out bottle deposits. Otherwise it is calculated from the amount in the
name, such as `120 g` or `3x60g`. Items with no amount or an unclear one, such as
`6-pack` or `pizza + cola 0.33l`, show none and sort last.

The API is undocumented and may change without notice.

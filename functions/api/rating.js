// GET /api/rating — live Google rating and review count for Terrace Chrysler (the dealer behind BC Rides).
// Reused from the Stingray Tattoo site.
//
// Needs the secret GOOGLE_PLACES_KEY (Pages project > Settings > Variables and Secrets).
// Also needs GOOGLE_PLACE_ID (Terrace Chrysler's Google Place ID).
// Results are cached at Cloudflare for 6 hours, so Google is called at most ~4 times a day
// per data centre — far below the Places API free monthly allowance.

const DEFAULT_PLACE_ID = ""; // set GOOGLE_PLACE_ID to Terrace Chrysler's Place ID
const CACHE_SECONDS = 6 * 60 * 60;

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default;
  const cacheKey = new Request(new URL("/api/rating", request.url).toString());
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  if (!env.GOOGLE_PLACES_KEY || !(env.GOOGLE_PLACE_ID || DEFAULT_PLACE_ID)) return json({ error: "not_configured" }, 503, 300);

  const placeId = env.GOOGLE_PLACE_ID || DEFAULT_PLACE_ID;
  let res;
  try {
    res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
      headers: {
        "X-Goog-Api-Key": env.GOOGLE_PLACES_KEY,
        "X-Goog-FieldMask": "rating,userRatingCount,googleMapsUri",
      },
    });
  } catch (e) {
    return json({ error: "upstream_unreachable" }, 502, 300);
  }
  if (!res.ok) return json({ error: "upstream_error", status: res.status }, 502, 300);

  const data = await res.json();
  if (typeof data.rating !== "number") return json({ error: "no_rating" }, 502, 300);

  const out = json(
    { rating: data.rating, count: data.userRatingCount ?? null, url: data.googleMapsUri ?? null },
    200,
    CACHE_SECONDS,
  );
  waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

function json(body, status, maxAge) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${maxAge}`,
    },
  });
}

// POST /api/sell — BC Rides "sell your vehicle" offer form.
//
// Verifies Turnstile, validates the fields, and emails the request (with up to 4 photos,
// already resized in the browser) to info@bcrides.com through the bcrides-mailer Worker
// (service binding MAILER). No banking or loan account numbers are collected.

const REQUIRED = ["first_name", "last_name", "phone", "email", "city", "year", "make", "model", "km", "condition", "owe", "goal", "consent"];
const MAX = 600;
const MAX_PHOTOS = 4;
const MAX_PHOTO_B64 = 1_600_000; // ~1.2 MB per photo after browser resize

async function handle({ request, env }) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (form.get("company")) return json({ ok: true }); // honeypot

  if (env.TURNSTILE_SECRET) {
    const ts = new FormData();
    ts.append("secret", env.TURNSTILE_SECRET);
    ts.append("response", form.get("cf-turnstile-response") || "");
    ts.append("remoteip", request.headers.get("CF-Connecting-IP") || "");
    const v = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: ts })
      .then((r) => r.json()).catch(() => ({ success: false }));
    if (!v.success) return json({ error: "turnstile" }, 400);
  }

  const f = {};
  const photos = [];
  for (const [k, v] of form.entries()) {
    if (k === "cf-turnstile-response" || k === "company" || typeof v !== "string") continue;
    if (k === "photo") {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
      if (m && m[2].length <= MAX_PHOTO_B64 && photos.length < MAX_PHOTOS) {
        photos.push({ filename: `vehicle-photo-${photos.length + 1}.jpg`, type: m[1], base64: m[2] });
      }
      continue;
    }
    f[k] = String(v).trim().slice(0, MAX);
  }
  const missing = REQUIRED.filter((k) => !f[k]);
  if (missing.length) return json({ error: "missing", fields: missing }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return json({ error: "email" }, 400);
  if ((f.phone.match(/\d/g) || []).length < 10) return json({ error: "phone" }, 400);
  if (!env.MAILER) return json({ error: "not_configured" }, 503);

  const received = new Date().toISOString();
  const consentText = "I agree that Terrace Chrysler Ltd. (BC Rides) may contact me by phone, text or email about selling my vehicle and my financing options. I can withdraw consent at any time.";
  const vehicle = `${f.year} ${f.make} ${f.model}`;
  const rows = [
    ["Name", `${f.first_name} ${f.last_name}`],
    ["Phone", f.phone],
    ["Email", f.email],
    ["Community", f.city],
    ["Vehicle", vehicle],
    ["Kilometres", f.km],
    ["VIN or plate", f.vin || "—"],
    ["Condition", f.condition],
    ["Still owes money?", f.owe],
    ["Lender", f.lender || "—"],
    ["Approx. amount owed", f.owed ? `$${f.owed}` : "—"],
    ["Payment status", f.payments || "—"],
    ["Goal", f.goal],
    ["Notes", f.notes || "—"],
    ["Photos attached", String(photos.length)],
    ["Contact consent", "Yes"],
    ["Consent recorded", received],
    ["Source page", f.referrer || "—"],
    ["UTM", [f.utm_source, f.utm_medium, f.utm_campaign].filter(Boolean).join(" / ") || "—"],
  ];
  const text = "New BC Rides vehicle offer request\n\n" + rows.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nConsent wording: ${consentText}\n`;
  const html = `<h2 style="font-family:Arial,sans-serif">New BC Rides vehicle offer request</h2>
<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="border:1px solid #ddd;background:#f6f3f0"><b>${esc(k)}</b></td><td style="border:1px solid #ddd">${esc(v)}</td></tr>`)
    .join("")}</table><p style="font-family:Arial,sans-serif;font-size:12px;color:#666">Consent wording: ${esc(consentText)}</p>`;

  const res = await env.MAILER.fetch("https://mailer/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `BC Rides vehicle offer: ${vehicle} (${f.first_name} ${f.last_name}, ${f.city})`, html, text, replyTo: f.email, attachments: photos }),
  }).catch(() => null);
  if (!res || !res.ok) return json({ error: "send_failed" }, 502);
  return json({ ok: true });
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Plain HTML form posts (script didn't load) get a page back instead of JSON.
export async function onRequestPost(ctx) {
  const res = await handle(ctx);
  const h = ctx.request.headers;
  const isPage = h.get("Sec-Fetch-Mode") === "navigate" || (h.get("Accept") || "").includes("text/html");
  if (!isPage) return res;
  const loc = res.ok ? "/sell-my-car-bc/thank-you/" : "/form-error/";
  return new Response(null, { status: 303, headers: { Location: loc, "Cache-Control": "no-store" } });
}

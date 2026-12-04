// POST /api/lead — BC Rides pre-approval form.
//
// Verifies Cloudflare Turnstile, validates the fields, and emails the lead to info@bcrides.com
// through the bcrides-mailer Worker (service binding MAILER, Email Sending binding).
// Fallback if MAILER isn't bound: the Email Sending REST API with CF_ACCOUNT_ID + CF_EMAIL_TOKEN.
//
// Pages project > Settings > Variables and Secrets:
//   TURNSTILE_SECRET   Turnstile secret key (site key goes in config.json → turnstile_site_key)
//   MAILER             Service binding to the bcrides-mailer Worker (Settings > Bindings)
//   (fallback only) CF_ACCOUNT_ID, CF_EMAIL_TOKEN, LEAD_TO, LEAD_FROM
//
// No SIN, date of birth or banking details are collected here; the full credit
// application happens with the dealership after first contact.

const REQUIRED = ["first_name", "last_name", "phone", "email", "city", "vehicle", "credit", "employment", "income", "consent_contact", "consent_credit"];
const MAX = 400;

async function handle({ request, env }) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (form.get("company")) return json({ ok: true }); // honeypot: pretend success

  if (env.TURNSTILE_SECRET) {
    const ts = new FormData();
    ts.append("secret", env.TURNSTILE_SECRET);
    ts.append("response", form.get("cf-turnstile-response") || "");
    ts.append("remoteip", request.headers.get("CF-Connecting-IP") || "");
    const v = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: ts })
      .then((r) => r.json()).catch(() => ({ success: false }));
    if (!v.success) return json({ error: "turnstile" }, 400);
  }

  const lead = {};
  for (const [k, v] of form.entries()) {
    if (k === "cf-turnstile-response" || k === "company" || typeof v !== "string") continue;
    lead[k] = String(v).trim().slice(0, MAX);
  }
  const missing = REQUIRED.filter((k) => !lead[k]);
  if (missing.length) return json({ error: "missing", fields: missing }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return json({ error: "email" }, 400);
  if ((lead.phone.match(/\d/g) || []).length < 10) return json({ error: "phone" }, 400);

  const received = new Date().toISOString();
  lead.consent_recorded = received;
  lead.consent_text = "Contact: I agree to be contacted by Terrace Chrysler Ltd. (BC Rides) by phone, text and email about my application. Credit: I understand a credit application requires a credit check that may affect my credit score, and I agree to be contacted to complete that application.";

  if (!env.MAILER && !(env.CF_ACCOUNT_ID && env.CF_EMAIL_TOKEN && env.LEAD_TO && env.LEAD_FROM)) {
    return json({ error: "not_configured" }, 503);
  }

  const rows = [
    ["Name", `${lead.first_name} ${lead.last_name}`],
    ["Phone", lead.phone],
    ["Email", lead.email],
    ["Community", lead.city],
    ["Vehicle wanted", lead.vehicle],
    ["Monthly budget", lead.budget || "—"],
    ["Down payment", lead.down || "—"],
    ["Trade-in", lead.trade || "—"],
    ["Credit situation", lead.credit],
    ["Employment", lead.employment],
    ["Time at job", lead.job_time || "—"],
    ["Monthly income (before tax)", lead.income],
    ["Best time to call", lead.best_time || "—"],
    ["Notes", lead.notes || "—"],
    ["Contact consent", lead.consent_contact ? "Yes" : "No"],
    ["Credit check acknowledged", lead.consent_credit ? "Yes" : "No"],
    ["Consent recorded", received],
    ["Source page", lead.referrer || "—"],
    ["UTM", [lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(" / ") || "—"],
  ];
  const text = "New BC Rides pre-approval\n\n" + rows.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nConsent wording: ${lead.consent_text}\n`;
  const html = `<h2 style="font-family:Arial,sans-serif">New BC Rides pre-approval</h2>
<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="border:1px solid #ddd;background:#f6f3f0"><b>${esc(k)}</b></td><td style="border:1px solid #ddd">${esc(v)}</td></tr>`)
    .join("")}</table><p style="font-family:Arial,sans-serif;font-size:12px;color:#666">Consent wording: ${esc(lead.consent_text)}</p>`;

  const subject = `BC Rides lead: ${lead.first_name} ${lead.last_name} (${lead.city})`;
  let res;
  if (env.MAILER) {
    // Preferred: the bcrides-mailer Worker (service binding) sends via the Email Sending binding, no API token needed.
    res = await env.MAILER.fetch("https://mailer/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, html, text, replyTo: lead.email }),
    }).catch(() => null);
  } else {
    res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/sending/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: env.LEAD_TO.split(",").map((s) => s.trim()).filter(Boolean),
        from: { address: env.LEAD_FROM, name: "BC Rides" },
        reply_to: lead.email,
        subject, html, text,
      }),
    }).catch(() => null);
  }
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
  const loc = res.ok ? "/thank-you/" : "/form-error/";
  return new Response(null, { status: 303, headers: { Location: loc, "Cache-Control": "no-store" } });
}

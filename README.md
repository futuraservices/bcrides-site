# BC Rides website

Credit-rebuilding car loan site for Northwest BC — https://bcrides.com
BC Rides is a financing program of Terrace Chrysler Ltd. (registered BC motor dealer).

- `python3 build.py` turns `content/**.html` into the static site in `site/`.
- Shared settings (dealer name, D#, phone, community list, guide list, GA4/Clarity/Turnstile IDs) live in `config.json`.
- Each content file starts with a `<!--meta ... -->` block (title, description, path, h1, lede, crumbs). FAQ blocks written as `<details class="faq">` become FAQPage schema automatically.
- Styles: `assets/site.css`. Logos and icons: `assets/img/`.
- Hosted on Cloudflare Pages: build command `python3 build.py`, output directory `site`. Pushing to `main` deploys.

## Functions (Cloudflare Pages)

- `functions/api/lead.js` — pre-approval form. Needs secrets `TURNSTILE_SECRET`, `CF_ACCOUNT_ID`, `CF_EMAIL_TOKEN`, `LEAD_TO`, `LEAD_FROM`.
  Emails the lead to the group inbox via Cloudflare Email Sending; AutoCorp routing takes it from there.
- `functions/api/rating.js` — live Google rating (from the Stingray site). Needs `GOOGLE_PLACES_KEY` and `GOOGLE_PLACE_ID`.

## Compliance (VSA)

Footer must keep the registered dealer name and D#. Don't publish rates or payments unless the APR (including any
finance placement fee), term and total cost of credit appear with equal prominence. No "guaranteed approval" wording.

#!/usr/bin/env python3
"""Build bcrides.com into site/.

Content lives in content/**.html. Each file starts with a meta block:

    <!--meta
    title: Page title for <title>
    description: Meta description
    path: /url-path/
    h1: Visible page heading
    lede: Short intro under the heading (optional)
    crumbs: Parent Name|/parent/          (optional, ; separated)
    noindex: yes                          (optional)
    template: page | home | form          (optional, default page)
    -->

followed by the page body HTML. FAQ blocks written as
<details class="faq"><summary>Question</summary><div>Answer</div></details>
become FAQPage JSON-LD automatically.

Run: python3 build.py   (Cloudflare Pages build command; output directory: site)
"""
import hashlib, html, json, re, shutil
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / "site"
SITE = json.loads((ROOT / "config.json").read_text())
BASE = SITE["base_url"].rstrip("/")


def asset_v(name):
    return hashlib.md5((ROOT / "assets" / name).read_bytes()).hexdigest()[:10]


V_CSS = asset_v("site.css")
V_JS = asset_v("site.js")


def parse(path):
    raw = path.read_text(encoding="utf-8")
    m = re.match(r"\s*<!--meta\n(.*?)\n-->\n?(.*)", raw, re.S)
    if not m:
        raise SystemExit(f"{path}: missing meta block")
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    for req in ("title", "description", "path"):
        if req not in meta:
            raise SystemExit(f"{path}: meta '{req}' missing")
    meta["body"] = m.group(2)
    meta["src"] = path
    return meta


def esc(s):
    return html.escape(s, quote=True)


def strip_tags(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).strip()


def nav(current):
    items = [
        ("Car Loans", "/bad-credit-car-loans-bc/", [
            (c["name"], c["path"]) for c in SITE["cities"]
        ] + [("All Northwest BC", "/bad-credit-car-loans-bc/")]),
        ("Guides", "/guides/", [(g["name"], g["path"]) for g in SITE["guides"] if g.get("nav")] + [("All guides", "/guides/")]),
        ("Sell your vehicle", "/sell-my-car-bc/", [("Get an offer", "/sell-my-car-bc/#offer"), ("Can't afford your payment?", "/cant-afford-car-payment-bc/"), ("Surrender vs. repossession", "/voluntary-surrender-vs-repossession-bc/"), ("Negative equity", "/negative-equity-car-loan-bc/")]),
        ("About", "/about/", [("Meet Stuart", "/about/#stuart"), ("FAQ", "/faq/"), ("Contact", "/about/#contact")]),
    ]
    out = []
    for label, href, kids in items:
        cur = ' aria-current="page"' if current == href else ""
        drop = "".join(f'<a href="{h}">{esc(n)}</a>' for n, h in kids)
        out.append(f'<div class="nav-drop"><a href="{href}"{cur}>{label}</a><div class="drop">{drop}</div></div>')
    return "\n".join(out)


def breadcrumbs(meta):
    crumbs = [("Home", "/")]
    for part in filter(None, meta.get("crumbs", "").split(";")):
        n, h = part.split("|")
        crumbs.append((n.strip(), h.strip()))
    crumbs.append((meta.get("crumb") or meta.get("h1") or meta["title"], meta["path"]))
    return crumbs


def schema(meta, crumbs):
    graph = []
    org_id = BASE + "/#org"
    dealer = SITE["dealer"]
    if meta["path"] == "/":
        graph.append({
            "@type": "Organization", "@id": org_id, "name": "BC Rides", "url": BASE + "/",
            "logo": BASE + "/assets/img/logo-1200.png",
            "parentOrganization": {"@id": BASE + "/#dealer"},
            "areaServed": [c["name"] + ", BC" for c in SITE["cities"]],
        })
        graph.append({
            "@type": "AutoDealer", "@id": BASE + "/#dealer", "name": dealer["legal_name"],
            "url": dealer["website"], "telephone": dealer["phone_e164"],
            "address": {"@type": "PostalAddress", "streetAddress": dealer["street"],
                        "addressLocality": dealer["city"], "addressRegion": "BC",
                        "postalCode": dealer["postal"], "addressCountry": "CA"},
        })
    if len(crumbs) > 1:
        graph.append({
            "@type": "BreadcrumbList", "@id": BASE + meta["path"] + "#crumbs",
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": n, "item": BASE + h}
                for i, (n, h) in enumerate(crumbs)
            ],
        })
    faqs = re.findall(r'<details class="faq"><summary>(.*?)</summary>\s*<div>(.*?)</div>\s*</details>', meta["body"], re.S)
    if faqs:
        graph.append({
            "@type": "FAQPage", "@id": BASE + meta["path"] + "#faq",
            "mainEntity": [
                {"@type": "Question", "name": strip_tags(q),
                 "acceptedAnswer": {"@type": "Answer", "text": strip_tags(a)}}
                for q, a in faqs
            ],
        })
    if not graph:
        return ""
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False)
    return f'<script type="application/ld+json">{data}</script>'


def analytics():
    parts = []
    ga = SITE.get("ga4_id")
    if ga:
        parts.append(f'''<script async src="https://www.googletagmanager.com/gtag/js?id={ga}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}gtag('js',new Date());gtag('config','{ga}');</script>''')
    cl = SITE.get("clarity_id")
    if cl:
        parts.append(f'''<script>(function(c,l,a,r,i,t,y){{c[a]=c[a]||function(){{(c[a].q=c[a].q||[]).push(arguments)}};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);}})(window,document,"clarity","script","{cl}");</script>''')
    aw = SITE.get("autocorp_widget_id")
    if aw:
        parts.append(f'<script src="https://assets.askava.ai/v2/api.js?widgetId={aw}&features=modal,customCta" async defer></script>')
    return "\n".join(parts)


def cta_band():
    return f'''<section class="cta-band"><div class="wrap">
  <div><h2>Find out what you qualify for</h2>
  <p>A few minutes, no obligation, no impact on your credit score. Stuart reviews every application himself.</p></div>
  <div class="cta-actions"><a class="btn" href="/get-pre-approved/">Get pre-approved</a>
  <a class="btn btn-ghost" href="tel:{SITE['dealer']['phone_e164']}">Call {SITE['dealer']['phone']}</a></div>
</div></section>'''


def footer():
    d = SITE["dealer"]
    cities = "".join(f'<li><a href="{c["path"]}">{esc(c["name"])}</a></li>' for c in SITE["cities"])
    guides = "".join(f'<li><a href="{g["path"]}">{esc(g["name"])}</a></li>' for g in SITE["guides"] if g.get("nav")) + '<li><a href="/guides/">All guides</a></li>'
    return f'''<footer class="site-footer"><div class="wrap">
  <div class="foot-grid">
    <div><img src="/assets/img/logo-reverse-600.png" width="300" height="41" alt="BC Rides">
      <p>Car loans for every credit situation across Northwest BC, from Haida Gwaii to Burns Lake.</p>
      <p><a href="tel:{d['phone_e164']}">{d['phone']}</a><br>{esc(d['street'])}, {d['city']}, BC {d['postal']}</p></div>
    <div><h3>Car loans by community</h3><ul>{cities}</ul></div>
    <div><h3>Guides</h3><ul>{guides}</ul></div>
    <div><h3>BC Rides</h3><ul><li><a href="/get-pre-approved/">Get pre-approved</a></li><li><a href="/sell-my-car-bc/">Sell your vehicle</a></li><li><a href="/about/">About</a></li><li><a href="/faq/">FAQ</a></li><li><a href="/privacy-policy/">Privacy policy</a></li><li><a href="/terms/">Terms of use</a></li></ul></div>
  </div>
  <p class="legal">BC Rides is a financing program of <strong>{esc(d['legal_name'])}</strong>, a registered motor dealer in British Columbia, D# {d['dealer_number']}. {esc(d['street'])}, {d['city']}, BC {d['postal']}. All financing is on approved credit (OAC). Approval, interest rate (APR), term and down payment depend on the lender's review of your application; approval is not guaranteed. A credit application requires a credit check, which may affect your credit score. We will tell you the APR and total cost of borrowing before you sign anything.</p>
  <p class="legal">&copy; {SITE['year']} {esc(d['legal_name'])}. BC Rides and the BC Rides logo are used by {esc(d['legal_name'])}.</p>
</div></footer>'''


def guides_index():
    out = []
    for grp in SITE.get("guide_groups", []):
        cards = "".join(f'<a class="card" href="{g["path"]}"><h3>{esc(g["name"])}</h3><p>{esc(g.get("blurb", ""))}</p></a>'
                        for g in SITE["guides"] if g.get("group") == grp)
        if cards:
            out.append(f'<h2>{esc(grp)}</h2>\n<div class="grid-3 guide-grid">{cards}</div>')
    return "\n".join(out)


def side_card(meta):
    if meta.get("side") == "sell":
        head, text, href, label = "Get a free offer", "Tell us about your vehicle and we'll make a no-obligation offer, even if you still owe on it.", "/sell-my-car-bc/#offer", "Get my offer"
    else:
        head, text, href, label = "Ready when you are", "Start a no-obligation pre-approval. It won't affect your credit score.", "/get-pre-approved/", "Get pre-approved"
    d = SITE["dealer"]
    return (f'<aside class="side-card"><h2>{head}</h2><p>{text}</p><a class="btn btn-block" href="{href}">{label}</a>'
            f'<p class="small">Prefer to talk? Call <a href="tel:{d["phone_e164"]}">{d["phone"]}</a> and ask for Stuart.</p></aside>')


def render(meta, pages_by_path):
    crumbs = breadcrumbs(meta)
    tpl = meta.get("template", "page")
    title = esc(meta["title"])
    desc = esc(meta["description"])
    url = BASE + meta["path"]
    robots = '<meta name="robots" content="noindex, follow">' if meta.get("noindex") else ""
    body = meta["body"]
    if "{{GUIDES_INDEX}}" in body:
        body = body.replace("{{GUIDES_INDEX}}", guides_index())
    tk = SITE.get("turnstile_site_key")
    body = body.replace("{{TURNSTILE}}", (
        f'<div class="cf-turnstile" data-sitekey="{tk}"></div>'
        '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>') if tk else "")
    crumb_html = ""
    if tpl == "page" and len(crumbs) > 1:
        crumb_html = '<nav class="crumbs" aria-label="Breadcrumb"><div class="wrap">' + " <span>/</span> ".join(
            f'<a href="{h}">{esc(n)}</a>' if i < len(crumbs) - 1 else f'<span aria-current="page">{esc(n)}</span>'
            for i, (n, h) in enumerate(crumbs)) + "</div></nav>"
    if tpl == "page":
        lede = f'<p class="lede">{meta["lede"]}</p>' if meta.get("lede") else ""
        main = f'''{crumb_html}
<header class="page-head"><div class="wrap"><h1>{meta.get("h1", meta["title"])}</h1>{lede}
<p class="head-cta"><a class="btn" href="{'/sell-my-car-bc/#offer' if meta.get('side') == 'sell' else '/get-pre-approved/'}">{'Get my offer' if meta.get('side') == 'sell' else 'Get pre-approved'}</a></p></div></header>
<div class="wrap page-body"><article class="prose">{body}</article>
{side_card(meta)}</div>
{cta_band()}'''
    elif tpl == "form":
        main = body
    else:  # home
        main = body + cta_band()
    menu_cur = meta["path"]
    return f'''<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{analytics()}
<title>{title}</title>
<meta name="description" content="{desc}">
{robots}
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BC Rides">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{BASE}/assets/img/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/img/favicon.png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Saira:wght@500;700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/site.css?v={V_CSS}">
{schema(meta, crumbs)}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="topbar"><div class="wrap"><span class="tb-text">Financing for every credit situation in Northwest BC</span> <span>&middot;</span> <a href="tel:{SITE["dealer"]["phone_e164"]}">{SITE["dealer"]["phone"]}</a></div></div>
<header class="site-header"><div class="wrap">
  <a class="brand" href="/"><img src="/assets/img/logo-600.png" width="300" height="41" alt="BC Rides"></a>
  <button class="menu-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav class="nav" id="nav" aria-label="Main">
{nav(menu_cur)}
    <a class="btn btn-sm" href="/get-pre-approved/">Get pre-approved</a>
  </nav>
</div></header>
<main id="main">
{main}
</main>
{footer()}
<script src="/assets/site.js?v={V_JS}" defer></script>
</body>
</html>
'''


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    shutil.copytree(ROOT / "assets", OUT / "assets")
    for f in ("_headers", "_redirects"):
        if (ROOT / f).exists():
            shutil.copy(ROOT / f, OUT / f)
    pages = [parse(p) for p in sorted((ROOT / "content").rglob("*.html"))]
    by_path = {p["path"]: p for p in pages}
    if len(by_path) != len(pages):
        raise SystemExit("duplicate page paths")
    for p in pages:
        dest = OUT / p["path"].strip("/") / "index.html" if p["path"] != "/" else OUT / "index.html"
        if p["path"] == "/404/":
            dest = OUT / "404.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(render(p, by_path), encoding="utf-8")
    urls = sorted(p["path"] for p in pages if not p.get("noindex") and p["path"] != "/404/")
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{BASE}{u}</loc></url>\n" for u in urls) + "</urlset>\n")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {BASE}/sitemap.xml\n")
    print(f"built {len(pages)} pages -> {OUT}")


if __name__ == "__main__":
    main()

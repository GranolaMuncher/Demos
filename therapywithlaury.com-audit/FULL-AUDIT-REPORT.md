# SEO Audit: therapywithlaury.com
*Audit date: 2026-12-01 · 41 pages crawled (complete) · claude-seo v2.7.1*

## Executive verdict: **86 / 100**
The site itself is in very good shape: fast, clean, well-structured, with strong schema and an excellent `llms.txt`. **The thing holding it back is authority, not on-site SEO.** On 2026-12-01 a web search for "Laury Monk AMFT therapist" did not return the site or any of its profiles. The blog only started in Oct 2026, so this is mainly a young domain. Commercial queries ("AuDHD therapist California") go to Psychology Today and Grow Therapy directories. So the fastest wins are **off-site** (directory consistency, Google Business Profile, Search Console, a few links) plus a short list of on-page cleanups.

## Coverage & data limitations
| Source | Status |
|---|---|
| Full crawl (41 pages, robots ok, 0 errors) | ✅ |
| Lab performance (local Chromium) | ✅ |
| PageSpeed Insights / CrUX field data | ❌ keyless quota rate-limited |
| Google Search Console / GA4 | ❌ no credentials, so rankings and traffic unknown |
| Backlink metrics (Moz/Bing) | ❌ no keys |
| Keyword volumes | ❌ unmeasured (WebSearch SERP checks only) |

Screenshots were rendered without Chromium's sandbox (the container runs as root).

## Weighted score
| Category | Score | Weight |
|---|---|---|
| Technical SEO | 92 | 22% |
| Content Quality | 82 | 23% |
| On-Page SEO | 85 | 20% |
| Schema | 85 | 10% |
| Performance | 95 | 10% |
| AI Search Readiness | 78 | 10% |
| Images | 88 | 5% |
| **Total** | **86** | |

## What's already excellent
- 41/41 pages return 200; no broken links, orphans, duplicate titles or missing descriptions; every page self-canonical on `www`
- Lab mobile LCP **0.91 s**, CLS **0**, 488 KB, 2 scripts (static Astro build)
- Linked JSON-LD graph: Person with license #, `knowsAbout`, 5 `sameAs`; BlogPosting with author and dates; FAQPage
- `llms.txt` is one of the best I've seen for a small practice: credentials, supervisor, audience, fees, 988 crisis line
- Voice: content_quality 86/100, with 0 filler and 0 AI-pattern flags on the homepage

## Top findings
1. **[High] Entity not grounded in search.** The name and niche queries don't surface the site. → Unify directory profiles, claim GBP (service-area), verify GSC, earn 2-3 community links/mentions.
2. **[Medium] 8 thin topic archives** (`/blog/topic/*`, 73-143 words). → Add intros or noindex.
3. **[Medium] 6 blog titles are 94-141 characters** and will be truncated. → See `fixes/04-titles-and-descriptions.csv`.
4. **[Medium] The home/logo link points to the apex host** and 301s on every page. → Use `/`.
5. **[Medium] Location signals conflict.** Schema has a PO Box in Carmel; the TherapyDen slug says "san-fransisco".
6. **[Medium] Under-linked posts.** Three posts have only 2 inlinks (incl. "What happens in a first session", a natural conversion page).
7. [Low] 4 meta descriptions are 200-321 characters and read clinical/AI-ish ("A comprehensive clinical and theoretical exploration…").
8. [Low] `http://apex` takes 2 hops; CSP is permissive; HSTS lacks includeSubDomains; credential lacks `recognizedBy`.

## Search & entity grounding check (WebSearch proxy)
| Query | Site / profiles found? |
|---|---|
| Laury Monk AMFT therapist | No |
| AuDHD therapist online California | No (directories + other clinicians) |
| neurodivergent affirming therapist late diagnosed autism adults California online | No |
Recheck: 2026-12-31.

## Fix kit
See `fixes/`: schema patch, title/description CSV, copy and off-site checklist. Items marked **TO CONFIRM** need Laury's decision.

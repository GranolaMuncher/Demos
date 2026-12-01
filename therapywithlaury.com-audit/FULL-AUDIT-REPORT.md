# SEO Audit: therapywithlaury.com
*Audit date: 2026-12-01 · 41 pages crawled (complete) · claude-seo v2.7.1*

## Executive verdict: **87 / 100**
The site itself is in very good shape: fast, clean, well-structured, with strong schema and an excellent `llms.txt`. **Search Console confirms it's early days, and the curve is going up.** Over 4 weeks the site got 430 impressions and 2 clicks. Impressions nearly tripled from the first two weeks to the last two (112 → 318). Google ranks the name ("laury monk", position 6.2). The informational posts rank on page 1 (positions 2-10). But the **post that gets 44% of all impressions sits at position 63**, and the **service pages rank 60-95** for commercial queries like "online adhd therapy california". The next gains come from pushing that one pillar post onto page 1-2 and sending authority from the posts that rank to the service pages.

## Coverage & data limitations
| Source | Status |
|---|---|
| Full crawl (41 pages, robots ok, 0 errors) | ✅ |
| Lab performance (local Chromium) | ✅ |
| PageSpeed Insights / CrUX field data | ❌ keyless quota rate-limited |
| Google Search Console | ✅ UI export, 2026-11-02 to 11-29 (top rows) |
| GA4 | ❌ no credentials |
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
| AI Search Readiness | 82 | 10% |
| Images | 88 | 5% |
| **Total** | **87** | |

## Search Console (2026-11-02 to 2026-11-29)
**2 clicks · 430 impressions · 75% from the US** (the other ~25% are non-US impressions the practice can't serve).

| Page | Impr. | Avg pos. | Read |
|---|---|---|---|
| /blog/what-is-neurodivergent-affirming-therapy | 191 | 63.4 | **#1 opportunity**: high demand, page 6-7 |
| /blog/navigating-partner-conflict… (GTA VI) | 33 | 8.8 | Page 1 already; the seasonal post works |
| /blog/neurodivergent-burnout-vs-depression | 32 | 47.0 | Second-tier opportunity |
| / (home) | 19 | 5.4 | Brand queries |
| /blog/questions-to-ask-a-neurodivergent-affirming-therapist | 18 | 3.1 | Page 1; link it to /lets-talk |
| /adhd-therapy | 18 | 71.4 | Service page far off |
| /blog/healing-artistic-and-autistic-burnout… | 17 | 2.4 | Page 1 |
| /audhd-therapy | 9 | 60.4 | Service page far off |

| Query | Impr. | Pos. |
|---|---|---|
| neurodivergent affirming therapy | 30 | 60.3 |
| what is neurodiversity affirming therapy | 22 | 93.1 |
| neurodiversity affirming therapy | 18 | 47.1 |
| online adhd therapy california | 12 | 95.5 |
| laury monk | 11 | 6.2 |
| is depression neurodivergent | 10 | 68.7 |
| audhd therapist | 5 | 86.2 |

**Takeaways**
- Searchers say **"neurodiversity-affirming"** about as often as "neurodivergent-affirming". The site mostly uses the latter, so add both.
- The old slug `…-relationships-n7xdt` still shows impressions but already 301s to the current URL. Google will consolidate it, so no action is needed.
- Desktop averages position 53 and mobile 13. Desktop impressions come mostly from the broad "neurodiversity affirming" queries.

## What's already excellent
- 41/41 pages return 200; no broken links, orphans, duplicate titles or missing descriptions; every page self-canonical on `www`
- Lab mobile LCP **0.91 s**, CLS **0**, 488 KB, 2 scripts (static Astro build)
- Linked JSON-LD graph: Person with license #, `knowsAbout`, 5 `sameAs`; BlogPosting with author and dates; FAQPage
- `llms.txt` is one of the best I've seen for a small practice: credentials, supervisor, audience, fees, 988 crisis line
- Voice: content_quality 86/100, with 0 filler and 0 AI-pattern flags on the homepage

## Top findings
1. **[High] Pillar post at position 63** with 44% of impressions. → Use both terms, put a definition at the top, expand it, and link it from every service and topic page.
1. **[High] Service pages at positions 60-95.** → Add contextual links from the posts that rank, and expand each page to 900+ words with a California FAQ.
1. **[Medium] Thin grounding outside Google.** The name ranks ~6 in Google but not in a non-Google web search. → Bing Webmaster Tools, consistent directory profiles, community mentions.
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
| Laury Monk AMFT therapist | No (but GSC: Google position 6.2) |
| AuDHD therapist online California | No (directories + other clinicians) |
| neurodivergent affirming therapist late diagnosed autism adults California online | No |
Recheck: 2026-12-31.

## Fix kit
See `fixes/`: schema patch, title/description CSV, copy and off-site checklist. Items marked **TO CONFIRM** need Laury's decision.

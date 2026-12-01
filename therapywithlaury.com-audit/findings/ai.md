# AI Search Readiness (78/100)

## What works
- llms.txt present and excellent: credentials, supervisor, audience, format, fees, crisis line, key pages
- robots.txt allows all agents; content server-rendered
- Concise Q&A answers in FAQPage blocks are easy to cite

## Findings
- **[High] Entity not yet grounded in web search**: A web search for 'Laury Monk AMFT therapist' (2026-12-01) returned no result for Laury or her site; results were other Monks and Lauras. Searches for 'AuDHD therapist online California' and the late-diagnosed autism query did not surface the site. The blog dates from 2026-10, so the site is very new and assistants will not recommend it yet. *Fix:* Build off-site corroboration: complete the Psychology Today, TherapyDen and Neurodivergent Practitioners profiles with the same name format ('Laury Monk, AMFT') linking to the site; get listed on mindfulcenter.org with a link; claim a Google Business Profile (service-area, no address shown); seek 2-3 guest posts or podcast spots in neurodivergent communities.
- **[Low] Name variants are inconsistent**: 'Laury Monk', 'Lauren Monk' (schema alternateName) and 'Lauren (Laury) Monk, MA, AMFT' (llms.txt) all appear. *Fix:* Keep alternateName, but use one display format on every directory.

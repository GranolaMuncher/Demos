# Content Quality (82/100)

## What works
- Distinct first-person voice with lived-experience E-E-A-T (late-diagnosed AuDHD clinician)
- content_quality.py homepage: overall 86, filler 0, AI-pattern 0
- 16 long-form posts (1,274-3,908 words) with BlogPosting schema, Person author, and dates
- Clear YMYL safety signals: license number, supervisor named, 988 crisis line in llms.txt

## Findings
- **[Medium] 8 blog topic archive pages are thin (73-143 words)**: /blog/topic/{burnout,depression,diagnosis,finding-a-therapist,masking,neuro-affirming-therapy,relationships,talk-therapy-cbt} are under 150 words, essentially link lists. *Fix:* Add a 100-200 word intro to each topic page that links to the matching service page, or set them to noindex until they hold 3+ posts.
- **[Medium] Some blog descriptions read as academic or machine-written**: Four descriptions run 201-321 characters and open with 'A comprehensive clinical and theoretical exploration...' or 'A relatable, seasonal relationship piece...', which differs from the warm voice on the rest of the site. *Fix:* Rewrite them in the site's first-person voice, at 140-160 characters (see fixes/04-titles-and-descriptions.csv).
- **[Low] Off-topic post dilutes topical focus**: 'Navigating Partner Conflict ... GTA VI' is a seasonal post with a 141-character title. It fits the relationships cluster but is the weakest match to the practice's search intent. *Fix:* Keep it, but link it to the relationships topic and service pages. Avoid more pop-culture tie-ins until the core clusters rank.
- **[Medium] Several high-value posts have only 2 inlinks**: /blog/depression-and-neurodivergence..., /blog/late-diagnosed-neurodivergence-boundaries..., and /blog/what-happens-in-a-first-session... each have 2 inlinks. *Fix:* Link 'What happens in a first session' from /lets-talk, /faq and /working-with-me. Link the depression post from /burnout-therapy and the burnout-vs-depression post.

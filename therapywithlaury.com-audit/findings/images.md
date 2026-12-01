# Images (88/100)

## What works
- Modern WebP with srcset/sizes and lazy loading below the fold
- Meaningful photos carry descriptive alt text (e.g. headshot, painting detail)

## Findings
- **[Low] 11 of 20 homepage images use empty alt**: page_checks: missing_alt 0, empty_alt 11. These are mostly decorative painting textures, where empty alt is correct. The 3 blog card thumbnails on post templates are also empty-alt. *Fix:* Leave decorative alt empty. Give blog card thumbnails alt text equal to the post title, or mark them aria-hidden if the title is already the link text.

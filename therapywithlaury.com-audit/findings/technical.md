# Technical SEO (92/100)

## What works
- 41/41 crawled pages return 200; 0 broken internal links, 0 orphans, 0 redirect chains between pages
- Every page self-canonicalizes to https://www. host; sitemap index valid with 30 URLs, all crawled
- Server-rendered static HTML (Astro): 952 words visible without JS
- HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy all present

## Findings
- **[Medium] Site-wide logo/home link points to the apex host and 301-redirects**: The crawl shows https://therapywithlaury.com/ receiving 40 inlinks (every page) and redirecting 301 to https://www.therapywithlaury.com/. Every internal home link costs a redirect hop. *Fix:* Change the header/footer home link href to https://www.therapywithlaury.com/ (or a relative '/').
- **[Low] http://apex takes two hops to reach the canonical URL**: curl: http://therapywithlaury.com/ -> 301 https://therapywithlaury.com/ -> 301 https://www.therapywithlaury.com/. *Fix:* At the host/DNS layer, redirect http://therapywithlaury.com/* straight to https://www.therapywithlaury.com/*.
- **[Low] CSP has no script-src/default-src, object-src or base-uri**: transport_check: CSP present but scripts are unrestricted. This is a security hardening item, not a ranking factor. *Fix:* Add default-src 'self'; object-src 'none'; base-uri 'self' and test the booking/contact embeds.
- **[Low] HSTS lacks includeSubDomains**: Strict-Transport-Security: max-age=31536000 only. *Fix:* Add includeSubDomains once every subdomain serves HTTPS.

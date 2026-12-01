# Performance (CWV) (95/100)

## What works
- Lab (local Chromium, Pixel 7 emulation): homepage LCP 912 ms, FCP 456 ms, CLS 0, 15 requests, 488 KB
- Blog post on mobile: LCP 620 ms, CLS 0, 7 requests, 204 KB
- Responsive WebP srcsets with explicit dimensions; only 2 scripts

## Findings
- **[Info] No field (CrUX) data collected**: PSI keyless quota was rate-limited and no Google API key is configured. Lab-only numbers come from a fast datacenter connection. *Fix:* Add a Google API key and re-run pagespeed_check.py for CrUX field data. Low-traffic sites may have none.

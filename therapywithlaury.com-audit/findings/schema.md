# Schema / Structured Data (85/100)

## What works
- Valid @graph with linked Person (#laury), ProfessionalService+MedicalBusiness (#practice) and WebSite
- Person carries hasCredential (AMFT #158568), knowsAbout, worksFor and 5 sameAs profiles
- BlogPosting with author @id, datePublished and dateModified; FAQPage on service pages

## Findings
- **[Low] Credential lacks recognizedBy (California BBS)**: hasCredential has no recognizedBy, so machines cannot tie the license to its issuing board. *Fix:* Add recognizedBy: {"@type":"GovernmentOrganization","name":"California Board of Behavioral Sciences","url":"https://www.bbs.ca.gov/"}.
- **[Medium] Practice entity uses a PO Box in Carmel; the TherapyDen profile slug says San Francisco**: The schema address is PO Box 1134, Carmel-by-the-Sea, while the TherapyDen sameAs URL is /laury-monk-san-fransisco-ca (also misspelled). Mixed location signals weaken entity consolidation. *Fix:* Keep areaServed California and drop the PO Box from the business address (Google disallows PO boxes for GBP), or make sure all directories use the same city. Fix the TherapyDen city.
- **[Info] FAQPage markup will not earn rich results**: Google limits FAQ rich results to authoritative government and health sites. The markup is harmless and still useful to AI parsers. *Fix:* No action needed; do not expect SERP FAQ dropdowns.

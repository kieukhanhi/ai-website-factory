# GĐ2 acceptance
- Run three deterministic local fixture websites: medical, restaurant, delayed JavaScript tech. Each must crawl two pages at 1440/768/390 and verify known CSS colors/fonts, extracted content, navigation, output schemas, cache and login skip.
- Screenshot test with two measured color bands; unknown DOM fields null; full height accounted for.
- Blocked homepage test; SSRF IP tests; no AI.
- Public smoke three independent industries: W3C, NPS, NASA (Met Museum returned HTTP 429 on the first run). Public evidence smoke: W3C two pages, NPS and NASA one each. Validate all schema outputs, screenshot dimensions, original/rendered HTML and text presence, section crops and asset hashes. Record computed color/font evidence and per-viewport script count and observable encoded bytes. Proposed script-rich criterion: at least 10 distinct successful script URLs or 500000 observable encoded bytes on desktop; this is a proxy, not proof of runtime dependency. External cross-origin timing bytes may be unavailable. The delayed-JS fixture separately verifies dynamic content. If external blocks occur report explicitly. User visual review and approval remain required.
- Verify GĐ1 regression CI, lockfile and audit; critical dependencies remain a pre-production blocker.
- GĐ2 remains on PR until user review. No GĐ3, deployment or production data.

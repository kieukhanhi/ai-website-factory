# GĐ2 acceptance
- Run three deterministic local fixture websites: medical, restaurant, delayed JavaScript tech. Each must crawl two pages at 1440/768/390 and verify known CSS colors/fonts, extracted content, navigation, output schemas, cache and login skip.
- Screenshot test with two measured color bands; unknown DOM fields null; full height accounted for.
- Blocked homepage test; SSRF IP tests; no AI.
- Public smoke three independent industries: W3C, NPS, NASA (Met Museum returned HTTP 429 on the first run). One homepage per site to keep CI bounded; if external blocks occur report explicitly, replace only with approved accessible sources. Verify actual public-site JS behavior and colors/fonts manually; CI fixtures alone do not meet real-site acceptance.
- Verify GĐ1 regression CI, lockfile and audit; critical dependencies remain a pre-production blocker.
- GĐ2 remains on PR until user review. No GĐ3, deployment or production data.

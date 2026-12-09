# GĐ5 — QC acceptance
- Five synthetic image pairs: identical, small translation, color drift, major layout shift and unrelated reference. Validate metric direction and reproducibility; not human correlation.
- Verify all 5 rubric weights total 100, critical problems block even if score ≥80, no vision => provisional. Compare screenshot only at actual source width; demo captures desktop/tablet/mobile. URL checks semantic/text coverage and design quality.
- JSON-only repair, max 3 attempts, preserve original when worse, reject unsafe paths, keep best, stop on invalid outputs. Local report with evidence and needs-human queue. Validate real OpenAI quality and calibration with 5 user-rated actual pairs before acceptance.
- New composition source map required for older clients. Run factory --refresh (or --skip-ingest --refresh) with explicit API consent. Do not publish without approved fresh QC report; _example reserved synthetic hosting verification only.
- Production blockers remain: human calibration, real LLM verification, dependency audit/lockfile, client privacy and crawler isolation. GitHub Pages repo initialized separately; user must enable Pages. No GĐ6 scope.

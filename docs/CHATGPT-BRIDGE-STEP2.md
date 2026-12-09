# Step 2 — Export acceptance
1. Start local dashboard, choose default ChatGPT, submit authorized URL or screenshot, await "Chờ Export".
2. Click "Tạo gói Export". Local Astro generates real thumbnails, then exporter validates T1, creates immutable content-addressed folder and ZIP, and updates "Chờ Import".
3. Download ZIP or individual files; copy prompt or download PROMPT.md. Review privacy before manual upload. No API or remote upload from this engine.
4. Check manifest identity, every file SHA-256, exact routes/source IDs, URL A/B/C or screenshot A, 8 component variants, 6 presets, original measured screenshots/crops. Output contract generated from current Zod schemas; Step 3 will implement strict semantic import validation.
5. Repeat export with identical evidence and thumbnails: same ID, reuse verified archive. Missing/changed files fail rather than guess. 100 MB payload cap; use fewer pages if necessary. Separate downloads for ChatGPT upload limits.
6. CI tests synthetic URL JS fixture and screenshot, archive extraction and Python standard ZIP check, missing thumbnail, stale input hash, cross-client access, no raw HTML/secrets, dashboard downloads/restart. No live AI, no customer build, no deploy.

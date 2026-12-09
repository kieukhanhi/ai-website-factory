# Bước 1 — Cổng tiếp nhận mặc định ChatGPT Export/Import

- Start the dashboard: npm install; npx playwright install chromium; npm run admin. Open http://127.0.0.1:4300.
- No OPENAI_API_KEY or FACTORY_GITHUB_TOKEN needed for default intake. On URL/image submission, only T1 runs. Successful schema-validated ingestion records source hash and counts in clients/<slug>/reports/intake.json; UI shows "Chờ Export".
- Failed/partial ingest must not be marked ready. Screenshot input uses actual width; URL uses 1440/768/390. Existing T1 cache and logs remain.
- Existing paid OpenAI mode remains opt-in. It requires a key and affirmative confirmation. No calls in CI.
- Export ZIP, prompt bundle, Import JSON, manual Vision QC and feedback patch are outside this step. No GĐ5 merge.
- Acceptance: test default mode without keys on both URL and image, no factory/deploy calls, error path and persisted status, paid mode regression with fake runner, browser responsive checks. CI screenshot evidence only uses synthetic data. Windows/Laragon manual verification by user.

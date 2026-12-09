# GĐ4 — GitHub Pages
1. Create a separate public repo ai-website-demos, initialize main with README; grant access. Setup template with connector or npm run hosting:setup (token Workflows write needed to install workflow). Configure Settings > Pages > Source: GitHub Actions. No custom domain for this phase.
2. Token for daily deploy scoped to demo repo only: Contents read/write, Pages read; workflow write only for setup. Store locally in ignored .env. Never use broad token or send token in chat.
3. npm run deploy -- --client _example --variant a --confirm-public. Verify public URL and exact revision marker. No LLM call required. Confirm actual screenshot, CSS/assets and noindex.
4. Modify sample JSON, deploy again, same URL, changed revision/content. Deploy another variant/client, update a, assert other remains.
5. npm run deploy -- --client _example --variant a --remove --confirm-public, confirm 404. Test manual/scheduled expiry. Schedule is best-effort, not exact SLA. Removing demo does not erase repository history or third-party caches.
6. No real customer data until explicit publication permission, unresolved GD3 live API and quality validation, dependency security and OS-level crawler isolation. GitHub Pages only for eligible prototype/demo use; not online business transactions/commercial SaaS. GĐ5 QC not implemented.
CI uses local HTTP and fake GitHub repository/public CDN. Actual GitHub Pages end-to-end requires repo and Pages configured. No tokens in CI.

# AI Website Factory — Cổng tiếp nhận khách hàng

**Để sử dụng nhà máy qua giao diện:** `npm install`, `npx playwright install chromium`, `npm run admin`, mở http://127.0.0.1:4300. Nhập URL hoặc ảnh và thông tin khách hàng. Mặc định ChatGPT Export/Import không cần API key. Bước 2: sau khi thu thập dữ liệu thành công, chọn Tạo gói Export, Tải ZIP, Sao chép prompt hoặc Tải từng file; gửi thủ công vào ChatGPT. Import file factory-design.json, kiểm tra và lưu công thức, nhấn Build website demo rồi Xem phương án/Review. Bước 5: tổng quan, lọc hồ sơ, hướng dẫn từng bước và trạng thái kết nối. Không tự xuất bản. OpenAI API vẫn là tùy chọn có xác nhận. Không cần Apache/MySQL. `npm run dev` vẫn là renderer website mẫu, không phải trang quản trị. Xem [hướng dẫn dashboard](packages/admin/README.md).

# AI Website Factory — GĐ1 v0.1.0

Fresh GitHub implementation of the approved GĐ1: JSON → Zod validation → fixed Astro section registry → static site. No LLM calls, crawler, QC engine or deployment yet. Only synthetic fixture data is included. GitHub Pages is planned for GĐ4 behind Deployer.

## Windows / Linux

Install Node 22.12+ and Git.
```
npm install
npm run validate
npm run dev
```
Open http://127.0.0.1:4321/ (review: /?review=1).

Edit clients/_example/variants/a/page.json; restart dev if needed. Change S2 title; switch hero split-image to centered and remove image; switch services grid-3 to list; reorder sections without changing IDs. Wrong variants/props are rejected. To replace type, choose a registered variant and its matching props.

```
npm run build -- --client _example --variant a
npm run preview
npm run check
npm test
npx playwright install chromium
npm run test:e2e
npm run storybook
npm run thumbnails
```
Storybook at http://localhost:6006, uses iframe of actual Astro component renders; no second template system. Build output clients/_example/builds/a/. Log clients/_example/reports/factory.log. CI runs checks and uploads artifacts; GĐ1 not accepted until checks and user review.

## Scope / design decisions
One root npm package, modular directories; npm Workspaces deferred pending approval. Six section types, eight variants. corporate_clean token preset with Vietnamese font fallback; images are synthetic SVG. Noindex default (not an access control). No real client data in public GitHub repo. Data schemas for later phases are provisional. Assets currently restricted to renderer fixture images; T1 will implement client-local asset storage. No production hosting changes. Do not proceed to GĐ2 until acceptance.

## GĐ2 — T1 ingestion
See [Ingestion README](packages/ingestion/README.md) and [GĐ2 acceptance](docs/GD2-acceptance.md). Run `npm run ingest -- --input <URL-or-image> --client <slug>`. No LLM calls. GĐ2 source is under review.

## GĐ3 — T2/T3
Use `npm run factory -- --input https://example.com --client demo --industry corporate --allow-api` only after setting OPENAI_API_KEY. For screenshot mode generate thumbnails first with `npm run thumbnails`. Generates site-spec, three URL variants or one screenshot variant, local Astro builds and cost/matching reports. See docs/GD3-acceptance.md. No deployment or QC score yet.

## GĐ4 — GitHub Pages
Separate public demo repository required. See docs/GD4-acceptance.md. `npm run hosting:setup` installs hosting template; configure Pages source GitHub Actions in target repo. `npm run deploy -- --client _example --variant a --confirm-public` builds and deploys without AI. `npm run factory ... --allow-api --publish --confirm-public` opts into hosting after T1–T3. `npm run cleanup -- --expired --confirm-public` removes expired managed demos. Noindex is not privacy. QC starts in GĐ5.

## ChatGPT Bridge — Bước 6
Dashboard QC & JSON Patch on each manual variant; local measurement, ZIP review exchange and section-scoped trial repair. Read docs/CHATGPT-BRIDGE-STEP6.md. No OpenAI API or public deploy.

## ChatGPT Bridge — Bước 7
Publish from QC dialog only when current build passes QC and user confirms. Set FACTORY_GITHUB_TOKEN and FACTORY_DEMO_REPO in .env, restart admin. Stable GitHub Pages URL; noindex; TTL inherited from GĐ4. See docs/CHATGPT-BRIDGE-STEP7.md. No OpenAI API.

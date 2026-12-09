# T1 — Ingestion (GĐ2)
```
npm install
npx playwright install chromium
npm run ingest -- --input https://example.com --client demo --max-pages 15
npm run ingest -- --input ./reference.png --client demo-image
npm run ingest -- --input https://example.com --client demo --refresh
npm run test:ingestion
npm run test:ingestion:public
```
Outputs clients/<slug>/ingestion/{manifest,sitemap,brand,sections}.json; pages/pNNN/source.html (original HTTP response), rendered.html (rendered DOM) and content.md; screenshots at 1440/768/390; section crops; deduplicated raster assets. reports/factory.log and ingestion.json. Invalid input/blocked home returns nonzero; a blocked homepage requests screenshot. Partial crawl returns exit 2. Cache successful input+config hash; --refresh recrawls. Atomic publish preserves last complete ingestion if a new run fails. Lock prevents concurrent T1 on same client; if crash leaves lock, check process before manually removing it.
URL crawler is sequential, same exact hostname with optional www alias; follows discovered main/sub/footer/content links (priority order), strips discovered query strings to avoid unbounded crawl. External assets may be fetched via pinned public-IP proxy. GET/HEAD only, no forms/auth, service workers and websockets blocked; no bot bypass. Proxy rejects private DNS, IP and nonstandard ports. No guarantee of network isolation without OS firewall/container; deploy only in an isolated worker with egress restrictions. Raw HTML stored locally as untrusted evidence, NEVER passed to LLM or renderer. SVG/unsupported assets skipped, image lists based on network responses; not a complete offline clone. HTTPS TLS tunnels cannot enforce response byte caps before browser buffers; asset byte limit applied after response retrieval. No OCR; screenshot segmentation uses color transitions and flat bands; counts/fonts/text unknown. All inferred boundaries and candidate colors require validation. Screenshot only has its original viewport; no fabricated mobile screenshots. CI public smoke limited to one page per site; live availability may vary. No private customer data uploaded to GitHub; public smoke publishes summary only. GĐ3 owns semantic interpretation.

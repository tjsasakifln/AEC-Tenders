# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### BREAKING
- Removed the seven always-empty output fields `evaluationCriteria`, `participationRegime`, `technicalSpecification`, `deliveryAddress`, `contractDuration`, `budgetDetails` and `paymentConditions`. PNCP never provided them; workflows referencing them must be updated.
- *List by Publication Date* and *Search by Keyword* no longer query only modality 1; the new `modality` default is `[4, 5, 6]`, so default result sets change.
- *List with Open Proposals* now returns tenders whose proposal deadline is within `proposalDeadlineDays` (default 30); previously only notices closing today or tomorrow were returned, so result sets are much larger.
- Keyword search no longer matches the modality, only the tender object and procuring entity name.
- Pagination that reaches the 1000-page safety limit now throws instead of silently truncating.
- `_urgencyLevel` has a new value, `closed`, and is now based on the proposal closing date; code that switches on the previous four values needs to handle it.

### Added
- `proposalDeadlineDays` parameter (default 30, minimum 1) for *List with Open Proposals*.
- 150 ms pause between pages, de-duplication of results by `pncpId`, and `PNCP said: …` (the API's own error message) in error descriptions.
- `modality` parameter (multi-select, PNCP codes 1-13, default Concorrência Eletrônica/Presencial and Pregão Eletrônico) for *List by Publication Date* and *Search by Keyword*; one query per selected modality.
- `_urgencyLevel` value `closed`: deadline passed, or situation revoked/annulled/cancelled/failed/deserted. The deadline is `dataEncerramentoProposta`, falling back to `dataAberturaProposta`; no usable date yields `medium`.
- Input validation before any request: CNPJ (mask accepted, check digits verified, alphanumeric CNPJ supported), UF, dates (real calendar dates, start <= end), modalities, limit, keywords.
- `Retry-After` support (seconds or HTTP date) and jitter (50-100% of the nominal delay) in the retry backoff.
- `scripts/smoke-pncp.js` and `npm run smoke`: opt-in probe against the real PNCP API.
- `.github/workflows/ci.yml` (typecheck, lint, format check, coverage, build) and `.github/workflows/publish.yml` (publishes tags `vX.Y.Z` to npm with provenance; requires the `NPM_TOKEN` secret and a tag equal to the `package.json` version).
- `SECURITY.md`, issue/PR templates and Dependabot configuration.
- `npm run typecheck`, `format:check` and `lint:fix` scripts; tests now cover transform, validation, client and operations.
- New example workflow `examples/daily-open-proposals-monitor.json`.

### Changed
- Node implementation split into modules (`description`, `operations`, `validation`, `pagination`, `client`, `transform`, `constants`, `types`).
- `limit` in *Search by Keyword* now applies to results after filtering: pages are fetched until N matches are found. With several modalities, `limit` is consumed in the selected order, so later modalities may not be queried.
- Keyword and category matching ignore case and accents.
- PNCP timestamps (no timezone) are interpreted as Brasília time (UTC-3), and "today" for open proposals uses Brasília time, independent of the server timezone.
- Risk, quality and urgency heuristics read one normalized tender shape, so they behave consistently across PNCP endpoints.
- Error messages are in English; the retry loop is iterative.
- New `Dockerfile`: multi-stage build that installs the packed node into `~/.n8n/nodes` of an n8n image.
- The codex file `AecTenders.node.json` is now a valid codex and is included in the package build.
- README, CONTRIBUTING and CHANGELOG rewritten; example workflows use the published node type `n8n-nodes-pncp-aec.aecTenders` and valid parameters.

### Fixed
- *List with Open Proposals* sent today as PNCP's `dataFinal`, which is the upper bound of the proposal closing date, so only tenders closing today or tomorrow were returned.
- Silent truncation when pagination hit the safety limit; it now raises a clear error asking to narrow the range or set a Limit.
- `portalUrl` now uses `/app/editais/{cnpj}/{year}/{sequence}` (sequence without leading zeros) with a fallback parsed from `numeroControlePNCP`. The pattern is not verified against the portal.
- Date parsing accepts only ISO or `YYYYMMDD` (non-ISO text such as `2025-1-5` and impossible dates are rejected); numeric CNPJs get their leading zeros restored.
- Wrong node type in the example workflows (`n8n-nodes-aec-tenders.aecTenders`).
- Date handling that could shift by a day depending on the server timezone.
- Placeholder contact in `CODE_OF_CONDUCT.md`.

### Removed
- `index.js`, the ad-hoc `test-*.js` / `simple-test.js` scripts, the unused `locales/` files (not loaded by n8n) and the n8n starter `README_TEMPLATE.md`.

## [0.1.2] - 2025-07-15

### Fixed
- Repository URLs in package metadata now point to `https://github.com/tjsasakifln/AEC-Tenders`.

## [0.1.1] - 2025-07-15

### Changed
- Package renamed to `n8n-nodes-pncp-aec` and prepared for npm publication; README updated with npm installation instructions.

## [0.1.0] - 2025-07-14

First functional release of the AEC Tenders node (developed 2025-07-13 to 2025-07-14).

### Added
- `AEC Tenders` n8n node for Brazil's PNCP consultation API with four operations: List by Publication Date, List with Open Proposals, Get By ID and Search by Keyword.
- Normalization of PNCP responses into a flat tender schema, plus derived heuristic fields `_category`, `_riskScore`, `_dataQuality`, `_urgencyLevel` and `_extractedAt`.
- Portal URL generation (`portalUrl`) from the PNCP control number.
- Error mapping for PNCP HTTP statuses and retry with exponential backoff for 429/5xx/timeouts.
- Jest test suite, ESLint configuration, `CONTRIBUTING.md`, example workflows and an English README.
- `index.js` entry point and `.node.json` codex file so n8n loads the node.

### Fixed
- Repeated corrections of PNCP endpoints, required query parameters (including the date format and the required modality code) and field mapping that caused 404 errors and empty fields.
- TypeScript build errors (`dom` lib for `setTimeout`, `@types/node`).

[Unreleased]: https://github.com/tjsasakifln/AEC-Tenders/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/tjsasakifln/AEC-Tenders/commits/6deead1
[0.1.1]: https://github.com/tjsasakifln/AEC-Tenders/commits/4f7cbfe
[0.1.0]: https://github.com/tjsasakifln/AEC-Tenders/commits/24ebb14

# n8n-nodes-pncp-aec

[![CI](https://github.com/tjsasakifln/AEC-Tenders/actions/workflows/ci.yml/badge.svg)](https://github.com/tjsasakifln/AEC-Tenders/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/n8n-nodes-pncp-aec.svg)](https://www.npmjs.com/package/n8n-nodes-pncp-aec)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.md)
[![node](https://img.shields.io/badge/node-%3E%3D20.15-brightgreen.svg)](package.json)

An [n8n](https://n8n.io) community node that reads public procurement notices from Brazil's **PNCP** (*Portal Nacional de Contratações Públicas*) consultation API and returns them as normalized n8n items, ready for filtering, alerting and storage. It is aimed at architecture, engineering and construction (AEC) teams that monitor public tenders, but it works for any PNCP notice.

> **Português:** veja a [seção em português](#português) no final deste documento.

- [Installation](#installation)
- [Operations](#operations)
- [Output](#output)
- [Derived fields (heuristics)](#derived-fields-heuristics)
- [Limits, rate limiting and retries](#limits-rate-limiting-and-retries)
- [Examples](#examples)
- [Troubleshooting](#troubleshooting)
- [Architecture](#architecture)
- [Local development](#local-development)
- [Roadmap](#roadmap)
- [Português](#português)

## Installation

In n8n (self-hosted), go to **Settings → Community Nodes → Install**, enter the package name and confirm:

```
n8n-nodes-pncp-aec
```

See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details (including the `N8N_COMMUNITY_PACKAGES_ENABLED` requirement; community packages are installed under `~/.n8n/nodes`). The package needs Node.js 20.15 or newer.

No credentials are required: the PNCP consultation API is public.

## Operations

The node exposes one resource, **Tender**, with four operations. The node appears as **AEC Tenders** in the node picker.

| Operation (`operation`) | Parameters | What it does |
| --- | --- | --- |
| List by Publication Date (`listByPublicationDate`) | `startDate`, `endDate` (required); `modality` (multi-select, default `[4, 5, 6]`); `returnAll`; `limit` (default 50) | Lists tenders published in the date range (`GET /v1/contratacoes/publicacao`). PNCP requires one modality per request, so the node runs one query per selected modality, in order, until the limit is reached. |
| List with Open Proposals (`listWithOpenProposals`) | `stateUf` (optional, e.g. `SP`); `proposalDeadlineDays` (default 30, min 1); `returnAll`; `limit` | Lists tenders still accepting proposals whose proposal deadline falls within the next `proposalDeadlineDays` days, counted from today in Brasília time (`GET /v1/contratacoes/proposta`), optionally restricted to one state. PNCP's `dataFinal` on this endpoint is the upper bound of the proposal *closing* date, so this window decides how far ahead you see. |
| Get By ID (`getById`) | `procuringEntityCNPJ`, `year`, `sequenceNumber` (all required) | Fetches one tender by procuring entity, year and sequence (`GET /v1/orgaos/{cnpj}/compras/{year}/{sequence}`). |
| Search by Keyword (`searchByKeyword`) | `keywords` (comma-separated), `startDate`, `endDate` (required); `modality`; `returnAll`; `limit` | Same fetching as *List by Publication Date*, keeping only tenders where any keyword appears in `tenderObject` or `procuringEntityName` (case- and accent-insensitive substring match). The modality is not searched: it is always the one that was queried.. |

**Modality codes** (PNCP `codigoModalidadeContratacao`): 1 Leilão - Eletrônico, 2 Diálogo Competitivo, 3 Concurso, 4 Concorrência - Eletrônica, 5 Concorrência - Presencial, 6 Pregão - Eletrônico, 7 Pregão - Presencial, 8 Dispensa de Licitação, 9 Inexigibilidade, 10 Manifestação de Interesse, 11 Pré-qualificação, 12 Credenciamento, 13 Leilão - Presencial. The default (4, 5, 6) targets the notices most common for AEC works and services; select more to widen the search.

Input rules:

- **Dates** accept only ISO `YYYY-MM-DD` (optionally followed by a time) or `YYYYMMDD`; the calendar date as written is used (no timezone shift). Non-ISO text such as `2025-1-5` or `05/01/2025` and impossible dates such as `2025-02-30` are rejected. Start must not be after end.
- **CNPJ** accepts the mask (`11.222.333/0001-81`) or plain characters (a numeric CNPJ that lost leading zeros is left-padded to 14 digits), is checked for valid check digits, and supports the new alphanumeric CNPJ.
- **UF** must be one of the 27 Brazilian state codes; empty means all states.
- **Keywords**: comma-separated; matching ignores case and accents (`construcao` matches `Construção`).
- `limit` on *Search by Keyword* counts **already-filtered** results: pages are fetched until N matching tenders are found (or the data runs out). With `returnAll`, a wide date range, several modalities and a rare keyword, the node scans every page of every selected modality, which can be many requests. Prefer a narrow period.
- Modalities are queried in the order selected and `limit` is consumed in that order: with a low limit, later modalities may never be queried. Results are de-duplicated by `pncpId`.
- With *Continue On Fail* enabled, a failing input item produces `{ "error": "<message>" }` instead of stopping the workflow.

## Output

Each tender becomes one item with the fields below (values are illustrative; the field set is the node's `TenderOutput` type):

```json
{
  "pncpId": "11222333000181-1-000123/2025",
  "procuringEntityName": "MUNICÍPIO DE EXEMPLO",
  "procuringEntityCNPJ": "11222333000181",
  "tenderObject": "Contratação de empresa para reforma e ampliação da Escola Municipal Exemplo",
  "tenderModality": "Concorrência - Eletrônica",
  "tenderSituation": "Divulgada no PNCP",
  "publicationDate": "2025-07-10T14:32:10",
  "proposalOpeningDate": "2025-07-30T09:00:00",
  "estimatedTotalValue": 2450000,
  "municipalityCode": "3550308",
  "municipalityName": "Exemplo",
  "stateCode": "SP",
  "stateName": "São Paulo",
  "unitName": "Secretaria de Obras",
  "unitCode": "160001",
  "legalProcedure": "Lei 14.133/2021, Art. 28, I",
  "legalDescription": "",
  "legalCode": "1",
  "process": "123/2025",
  "numeroCompra": "12",
  "anoCompra": 2025,
  "sequencialCompra": 123,
  "linkSistemaOrigem": "",
  "informacaoComplementar": "",
  "dataEncerramentoProposta": "2025-07-30T09:00:00",
  "modoDisputaNome": "Aberto",
  "tipoInstrumentoConvocatorioNome": "Edital",
  "justificativaPresencial": "",
  "linkProcessoEletronico": "",
  "usuarioNome": "",
  "currency": "BRL",
  "valorTotalHomologado": 0,
  "srp": false,
  "dataInclusao": "2025-07-10T14:32:10",
  "dataAtualizacao": "2025-07-10T14:32:10",
  "dataAtualizacaoGlobal": "2025-07-10T14:32:10",
  "portalUrl": "https://pncp.gov.br/app/editais/11222333000181/2025/123",
  "_extractedAt": "2025-07-18T11:02:44.120Z",
  "_category": "renovation",
  "_riskScore": 40,
  "_dataQuality": 100,
  "_urgencyLevel": "high"
}
```

Details worth knowing:

- Missing values are returned as empty strings (text) or `0` (numbers), never `null`.
- Versions before the next release also returned seven always-empty placeholder fields (`evaluationCriteria`, `participationRegime`, `technicalSpecification`, `deliveryAddress`, `contractDuration`, `budgetDetails`, `paymentConditions`). They were removed; see the [changelog](CHANGELOG.md).
- `currency` is always `"BRL"`.
- `portalUrl` has the form `https://pncp.gov.br/app/editais/{cnpj}/{year}/{sequence}` (sequence without leading zeros), built from the entity CNPJ, `anoCompra` and `sequencialCompra`, with a fallback that parses `numeroControlePNCP`; it is empty when neither is available. This URL pattern has not been verified against the PNCP portal (a single-page app); if a link does not open the notice, search by `pncpId` on the portal.

## Derived fields (heuristics)

Fields prefixed with `_` are computed locally by the node from the PNCP payload. **They are simple, rule-based heuristics intended for triage and filtering. They are not an assessment, recommendation or decision**; always read the notice on PNCP before acting.

| Field | Type | How it is computed |
| --- | --- | --- |
| `_extractedAt` | ISO timestamp | Time the node ran. |
| `_category` | string | First match, in this order, of Portuguese keywords in the tender object (case and accent insensitive): `infrastructure` (ponte, viaduto, túnel, rodovia, estrada, infraestrutura), `architecture` (projeto, arquitetônico, arquitetura, urbanismo, paisagismo), `engineering` (engenharia, estrutural, geotécnica, hidráulica, elétrica, mecânica), `construction` (construção, obra, edificação, fundação, estrutura), `renovation` (reforma, modernização, restauração, manutenção, recuperação), `environmental` (ambiental, sustentável, verde, energia renovável, eficiência energética); otherwise `general`. Because the match is substring-based and ordered, a notice mentioning "projeto" and "obra" is labeled `architecture`. |
| `_riskScore` | 0-100 | Additive score: estimated value tiers (>100k: 10, >1M: 20, >10M: 30, >50M: 40); complexity words in the object (up to +30); time between publication and proposal deadline under 15 days (+20) or 30 days (+10); modality "Concorrência" (+10) or "Tomada de Preços" (+5). It measures how large/complex/rushed a notice looks, not the real risk of a bid. |
| `_dataQuality` | 0-100 | Percentage of 7 key fields that are present and non-empty (control number, entity name, object, publication date, proposal opening date, estimated value, modality). |
| `_urgencyLevel` | `closed` / `critical` / `high` / `medium` / `low` | Based on the proposal deadline, which is `dataEncerramentoProposta` with fallback to `dataAberturaProposta`, compared with the run time. `closed`: deadline already passed, or the situation is revoked/annulled/cancelled/failed/deserted (revogada, anulada, cancelada, fracassada, deserta). Otherwise ≤7 days `critical`, ≤15 `high`, ≤30 `medium`, more `low`. No usable date gives `medium`. It changes with the date you run the workflow. |

PNCP timestamps carry no timezone; they are interpreted as Brasília time (UTC-3) so results do not depend on the n8n server's timezone. Field-name variants between PNCP endpoints are unified before scoring, so all heuristics read the same data.

## Limits, rate limiting and retries

- Page size is 50 records per request, with a 150 ms pause between pages. Pagination continues until the limit is reached or PNCP reports no more pages. If 1000 pages are fetched and more remain, the node **fails with an error** ("Reached the safety limit of 1000 pages…") instead of silently truncating: reduce the date range or set a Limit. `returnAll` ignores the limit.
- Request timeout: 30 s. Sent headers: `Accept: application/json`, `User-Agent: n8n-nodes-pncp-aec/<version>` and a per-request `X-Request-ID`.
- Retries: up to 3 retries on HTTP 429, 500, 502, 503, 504 and transient network errors (timeouts, resets). The delay is exponential backoff (base 1 s, doubling) with jitter between 50% and 100% of the nominal value; a `Retry-After` header (seconds or HTTP date) is honoured when larger, capped at 60 s.
- Other errors (400, 401, 403, 404, 422, connection refused / host not found) fail immediately with a descriptive `NodeApiError` (English messages; the description includes `PNCP said: …` with the API's own message when it sent one, plus request ID and endpoint).
- PNCP does not publish a firm rate limit in the material this project relies on. For wide ranges prefer narrow windows, a small `limit`, and a Schedule Trigger over repeated manual runs. Availability and data freshness depend entirely on PNCP.

## Examples

Importable workflows live in [`examples/`](examples/):

| File | Description |
| --- | --- |
| [`basic-tender-search.json`](examples/basic-tender-search.json) | List a month of tenders, keep a category, sort by estimated value. |
| [`keyword-search-with-notifications.json`](examples/keyword-search-with-notifications.json) | Keyword search (explicit `modality`), filter by value, notify a generic webhook. |
| [`daily-open-proposals-monitor.json`](examples/daily-open-proposals-monitor.json) | Schedule Trigger (weekdays 08:00) → open proposals in SP closing within 14 days → keep estimated value > 500,000 and category other than `general` → message with the proposal deadline → generic webhook. |

Import via **Workflows → Import from File**, then adjust parameters and replace the placeholder webhook URL.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Node does not appear after install | Restart n8n; confirm community packages are enabled; check the package is installed under `~/.n8n/nodes`. |
| `Invalid CNPJ. It must have 14 characters with valid check digits…` | Check the CNPJ; the mask is accepted but the check digits must be correct. |
| `Invalid state (UF) "XX"…` / `Start date is invalid. Use a valid date such as 2025-01-31` / `Start date must be on or before end date` | Fix the input; these are validated before any request is sent. |
| `PNCP API error (NOT_FOUND): Tender or endpoint not found` on *Get By ID* | CNPJ, year and sequence must match the PNCP record exactly. |
| `PNCP API error (INVALID_REQUEST)` / 400 or 422 | Check the date range and values; the API rejects malformed parameters. |
| `PNCP API error (RATE_LIMIT_EXCEEDED): Rate limit exceeded` | Narrow the date range, reduce `limit`, space out executions. |
| `Timeout while querying the PNCP API` / `Could not connect to the PNCP API` | PNCP may be slow or down, or the n8n host has no outbound access to `pncp.gov.br`. Retry later. |
| Keyword search returns few or no items | Keywords are Portuguese substrings; only the selected modalities and date range are searched. Widen dates, add modalities, or enable `returnAll`. |
| `Reached the safety limit of 1000 pages…` | The query is too broad. Narrow the date range, select fewer modalities or set a Limit. |
| Fewer open-proposal results than expected (or too many) | *List with Open Proposals* only returns tenders whose deadline is within `Proposal Deadline (Days)` (default 30); raise or lower it. |
| Empty list on *List by Publication Date* | No notices in that range for the selected modalities (default: 4, 5, 6). Select other modalities or widen the range. |

## Architecture

```
n8n workflow ──▶ AecTenders.node.ts (INodeType: routes operation → function)
                   ├─ description.ts   node parameters
                   ├─ operations.ts    the four operations, modality loop
                   ├─ validation.ts    CNPJ, dates, UF, modalities, keywords
                   ├─ pagination.ts    generic paginate(limit, filter)
                   ├─ client.ts        GET https://pncp.gov.br/api/consulta/v1/…
                   │                   timeout · retry/backoff/Retry-After · error mapping
                   ├─ transform.ts     PNCP payload → TenderOutput + derived `_` fields
                   └─ constants.ts / types.ts
```

All modules live in [`nodes/AecTenders/`](nodes/AecTenders/); tests are in [`tests/`](tests/).

## Local development

```bash
git clone https://github.com/tjsasakifln/AEC-Tenders.git
cd AEC-Tenders
npm ci
npm run build      # tsc + icon copy
npm run lint
npm test
```

`npm run smoke` runs an opt-in probe against the real PNCP API. To try the node in a local n8n, see [CONTRIBUTING.md](CONTRIBUTING.md#testing-the-node-in-a-local-n8n).

## Roadmap

Ideas, not commitments:

- Server-side keyword narrowing if PNCP exposes a suitable parameter (today keywords are filtered after fetching).
- Optional extra filters on the listing operations (value range, category).
- Optional output of tender items/documents from further PNCP endpoints.

Out of scope: hosting, alert delivery, CRM integration or storage. Those are built with other n8n nodes (see the examples).

## Português

`n8n-nodes-pncp-aec` é um node da comunidade n8n que consulta a API pública do **PNCP** (Portal Nacional de Contratações Públicas) e entrega licitações normalizadas para uso em workflows: listar por data de publicação, listar com propostas abertas (com filtro por UF), obter por CNPJ/ano/sequencial e buscar por palavras-chave. A listagem de propostas abertas aceita `proposalDeadlineDays` (padrão 30 dias). A listagem por data aceita o parâmetro `modality` (padrão: Concorrência Eletrônica/Presencial e Pregão Eletrônico, uma consulta por modalidade).

- **Instalação:** em *Configurações → Nós da comunidade → Instalar*, informe `n8n-nodes-pncp-aec`. Não há credenciais.
- **Campos derivados** (`_category`, `_riskScore`, `_dataQuality`, `_urgencyLevel`) são heurísticas simples para triagem, **não** decisões ou pareceres; confira sempre o edital no PNCP.
- **Limitações atuais:** a busca por palavra-chave filtra após a consulta (sem acento/caixa) e, com `returnAll` e períodos largos, pode varrer muitas páginas (acima de 1000 páginas o node falha com erro claro em vez de truncar); a busca por palavra-chave olha objeto e órgão, não a modalidade; `_urgencyLevel` usa o prazo de encerramento das propostas e pode ser `closed`; disponibilidade e atualização dos dados dependem do PNCP.
- Contribuições: [CONTRIBUTING.md](CONTRIBUTING.md). Licença: [MIT](LICENSE.md).

## License

[MIT](LICENSE.md)

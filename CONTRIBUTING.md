# Contributing

Thanks for helping improve `n8n-nodes-pncp-aec`. Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

Requirements: Node.js >= 20.15 and npm.

```bash
git clone https://github.com/tjsasakifln/AEC-Tenders.git
cd AEC-Tenders
npm ci
```

## npm scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | `tsc --watch`, rebuilds `dist/` on change |
| `npm run build` | Clean build (`tsc` + icon copy) into `dist/` |
| `npm run typecheck` | `tsc --noEmit` for sources and tests |
| `npm run lint` / `lint:fix` | ESLint (n8n community-node rules) on `nodes`, `tests` and `package.json` |
| `npm run format` / `format:check` | Prettier write / check on `nodes`, `tests` and `scripts` |
| `npm test` | Jest unit tests; also `test:watch` and `test:coverage` |
| `npm run smoke` | Opt-in probe of the real PNCP API (network required; not part of CI) |
| `npm run lint:publish` | Stricter ESLint config used before publishing |

Before opening a PR, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build` must pass (CI runs the same). Tests must not call the real PNCP API; mock `helpers.httpRequest`.

## Testing the node in a local n8n

Two different folders are involved: `~/.n8n/nodes` is where n8n itself installs community packages (the README's installation path, via the UI or `npm install`), while `~/.n8n/custom` is the folder n8n scans for custom nodes you are developing, which is where `npm link` goes. Do not use both for the same package.

```bash
# in this repository
npm run build
npm link

# in the n8n custom-nodes folder (create it if needed)
mkdir -p ~/.n8n/custom && cd ~/.n8n/custom
npm init -y            # only the first time
npm link n8n-nodes-pncp-aec

# start n8n (any install method); restart it after each rebuild
npx n8n start
```

Keep `npm run dev` running so n8n picks up rebuilt files on restart. The node appears as **AEC Tenders**. To import the sample workflows use **Workflows -> Import from File** with the files in [`examples/`](examples/). Alternatively, `docker build -t n8n-pncp-aec .` builds an n8n image with the packed node installed under `~/.n8n/nodes`.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `ci:` (for example `fix: handle empty PNCP page`).
- Branch names: `feat/...`, `fix/...`, `docs/...`, `refactor/...`.
- Keep PRs focused; describe the change, how you tested it, and any user-visible behavior change.
- Add an entry under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for user-visible changes.
- Run `npm run typecheck` and `npm run format:check` before pushing. Update the README when operations, parameters or output fields change, and keep [`examples/`](examples/) importable (node type `n8n-nodes-pncp-aec.aecTenders`).

## Code guidelines

- TypeScript, strict mode; follow n8n node conventions (parameter names, `displayOptions`, `NodeApiError`/`NodeOperationError`).
- Validate inputs before calling PNCP; map HTTP errors to clear messages; retry only transient errors (429, 5xx, timeouts).
- Never commit secrets. The node needs none.

## Releasing (maintainers)

1. Update `version` in `package.json` and move `[Unreleased]` entries to a dated version in the changelog.
2. Make sure typecheck, lint, format check, tests and build pass.
3. Push a tag `vX.Y.Z` equal to the `package.json` version. The `publish.yml` workflow then runs the checks, verifies that the tag matches the version and runs `npm publish --provenance`. It requires the `NPM_TOKEN` repository secret.

## Reporting issues

Use [GitHub Issues](https://github.com/tjsasakifln/AEC-Tenders/issues). Include the n8n version, node version, operation, parameters (without sensitive data) and the error message.

#!/usr/bin/env node
/**
 * Opt-in smoke test against the REAL PNCP API (network required).
 * Not part of `npm test`. Run with:  npm run smoke
 * Probes the endpoints used by the node and reports status / sample fields.
 */
'use strict';

const https = require('https');

if (process.env.PNCP_SMOKE !== '1' && !process.argv.includes('--yes')) {
	console.error('Opt-in only: run `npm run smoke` (sets PNCP_SMOKE=1) or pass --yes.');
	process.exit(2);
}

const BASE = 'https://pncp.gov.br/api/consulta';
const fmt = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const today = new Date();
const start = new Date(today.getTime() - 7 * 24 * 3600 * 1000);

const scenarios = [
	{
		name: 'contratacoes/publicacao',
		path: '/v1/contratacoes/publicacao',
		params: {
			dataInicial: fmt(start),
			dataFinal: fmt(today),
			codigoModalidadeContratacao: 6,
			pagina: 1,
			tamanhoPagina: 10,
		},
	},
	{
		name: 'contratacoes/proposta',
		path: '/v1/contratacoes/proposta',
		params: { dataFinal: fmt(today), pagina: 1, tamanhoPagina: 10 },
	},
];

function probe({ name, path, params }) {
	return new Promise((resolve) => {
		const url = `${BASE}${path}?${new URLSearchParams(params)}`;
		console.log(`\n[${name}] GET ${url}`);
		const req = https.get(
			url,
			{
				timeout: 15000,
				headers: { Accept: 'application/json', 'User-Agent': 'n8n-nodes-pncp-aec-smoke' },
			},
			(res) => {
				let body = '';
				res.on('data', (c) => (body += c));
				res.on('end', () => {
					let ok = res.statusCode === 200;
					if (ok) {
						try {
							const json = JSON.parse(body);
							const rows = Array.isArray(json.data) ? json.data : [];
							console.log(`  OK status=200 rows=${rows.length}`);
							if (rows[0]) console.log('  fields:', Object.keys(rows[0]).join(', '));
						} catch {
							ok = false;
							console.log('  FAIL: invalid JSON');
						}
					} else {
						console.log(`  FAIL status=${res.statusCode}: ${body.slice(0, 200)}`);
					}
					resolve(ok);
				});
			},
		);
		req.on('timeout', () => req.destroy(new Error('timeout')));
		req.on('error', (e) => {
			console.log(`  ERROR: ${e.message}`);
			resolve(false);
		});
	});
}

(async () => {
	let failed = 0;
	for (const s of scenarios) {
		if (!(await probe(s))) failed++;
		await new Promise((r) => setTimeout(r, 2000));
	}
	console.log(failed ? `\n${failed} scenario(s) failed` : '\nAll scenarios OK');
	process.exit(failed ? 1 : 0);
})();

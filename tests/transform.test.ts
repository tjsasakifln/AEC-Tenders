import {
	assessDataQuality,
	buildPortalUrl,
	calculateRiskScore,
	calculateUrgencyLevel,
	categorizeTender,
	matchesKeywords,
	normalizeTender,
	normalizeText,
	parsePncpDate,
	transformTenderData,
} from '../nodes/AecTenders/transform';
import type { NormalizedTender } from '../nodes/AecTenders/types';

const NOW = new Date('2025-06-01T12:00:00.000Z');
const day = (n: number): string => new Date(NOW.getTime() + n * 86_400_000).toISOString();

function tender(overrides: Partial<NormalizedTender> = {}): NormalizedTender {
	return {
		pncpId: '',
		entityName: '',
		entityCnpj: '',
		object: '',
		modality: '',
		situation: '',
		publicationDate: '',
		proposalOpeningDate: '',
		proposalClosingDate: '',
		estimatedValue: 0,
		...overrides,
	};
}

describe('normalizeText', () => {
	it('lowercases and strips diacritics', () => {
		expect(normalizeText('Construção de ÁRVORE Ñandú')).toBe('construcao de arvore nandu');
	});
	it('handles empty string', () => {
		expect(normalizeText('')).toBe('');
	});
});

describe('parsePncpDate', () => {
	it.each(['', '   ', 'abc', '2025-13-45T00:00:00'])('returns undefined for %p', (v) => {
		expect(parsePncpDate(v)).toBeUndefined();
	});

	it('interprets zone-less timestamps as UTC-3', () => {
		expect(parsePncpDate('2025-01-31T10:00:00')?.toISOString()).toBe('2025-01-31T13:00:00.000Z');
		expect(parsePncpDate('2025-01-31T10:00')?.toISOString()).toBe('2025-01-31T13:00:00.000Z');
		expect(parsePncpDate('2025-01-31T10:00:00.250')?.toISOString()).toBe(
			'2025-01-31T13:00:00.250Z',
		);
	});

	it('accepts a space separator and date-only values (midnight Brasilia)', () => {
		expect(parsePncpDate('2025-01-31 10:00:00')?.toISOString()).toBe('2025-01-31T13:00:00.000Z');
		expect(parsePncpDate('2025-01-31')?.toISOString()).toBe('2025-01-31T03:00:00.000Z');
	});

	it('respects explicit zone designators', () => {
		expect(parsePncpDate('2025-01-31T10:00:00Z')?.toISOString()).toBe('2025-01-31T10:00:00.000Z');
		expect(parsePncpDate('2025-01-31T10:00:00+02:00')?.toISOString()).toBe(
			'2025-01-31T08:00:00.000Z',
		);
	});

	it('rejects impossible calendar dates such as 2025-02-30', () => {
		expect(parsePncpDate('2025-02-30')).toBeUndefined();
		expect(parsePncpDate('2025-02-30T10:00:00')).toBeUndefined();
	});

	it('trims whitespace', () => {
		expect(parsePncpDate('  2025-01-31T10:00:00  ')?.toISOString()).toBe(
			'2025-01-31T13:00:00.000Z',
		);
	});
});

describe('normalizeTender', () => {
	it('reads list-endpoint field names', () => {
		const n = normalizeTender({
			numeroControlePNCP: ' 123-1-1/2025 ',
			orgaoEntidade: { cnpj: '11222333000181', razaoSocial: 'Entidade A' },
			objetoCompra: 'Obra de escola',
			modalidadeNome: 'Concorrência',
			situacaoCompraNome: 'Divulgada',
			dataPublicacaoPncp: '2025-01-01T00:00:00',
			dataAberturaProposta: '2025-01-10T09:00:00',
			dataEncerramentoProposta: '2025-02-01T09:00:00',
			valorTotalEstimado: 1500.5,
		});
		expect(n).toEqual({
			pncpId: '123-1-1/2025',
			entityName: 'Entidade A',
			entityCnpj: '11222333000181',
			object: 'Obra de escola',
			modality: 'Concorrência',
			situation: 'Divulgada',
			publicationDate: '2025-01-01T00:00:00',
			proposalOpeningDate: '2025-01-10T09:00:00',
			proposalClosingDate: '2025-02-01T09:00:00',
			estimatedValue: 1500.5,
		});
	});

	it('reads detail-endpoint field names and prefers them when both exist', () => {
		const n = normalizeTender({
			razaoSocial: 'Top Level',
			orgaoEntidade: { razaoSocial: 'Nested' },
			objetoContratacao: 'Detalhe',
			objetoCompra: 'Lista',
			modalidadeContratacao: 'Pregão',
			modalidadeNome: 'Outro',
			situacaoContratacao: 'Aberta',
			dataPublicacaoTURE: '2025-03-01',
			dataPublicacaoPncp: '2025-03-02',
			valorEstimadoTotal: 10,
			valorTotalEstimado: 20,
		});
		expect(n.entityName).toBe('Top Level');
		expect(n.object).toBe('Detalhe');
		expect(n.modality).toBe('Pregão');
		expect(n.situation).toBe('Aberta');
		expect(n.publicationDate).toBe('2025-03-01');
		expect(n.estimatedValue).toBe(10);
	});

	it('falls back to the second variant when the first is empty/zero', () => {
		const n = normalizeTender({
			objetoContratacao: '  ',
			objetoCompra: 'Lista',
			valorEstimadoTotal: 0,
			valorTotalEstimado: '2500',
		});
		expect(n.object).toBe('Lista');
		expect(n.estimatedValue).toBe(2500);
	});

	it('is defensive against malformed input', () => {
		const n = normalizeTender({
			orgaoEntidade: 'not-an-object',
			objetoCompra: { x: 1 },
			valorTotalEstimado: 'abc',
			numeroControlePNCP: null,
		});
		expect(n.entityName).toBe('');
		expect(n.entityCnpj).toBe('');
		expect(n.object).toBe('');
		expect(n.estimatedValue).toBe(0);
		expect(n.pncpId).toBe('');
		expect(normalizeTender({ orgaoEntidade: ['x'] }).entityCnpj).toBe('');
	});

	it('stringifies numeric and boolean primitives', () => {
		expect(normalizeTender({ numeroControlePNCP: 42 }).pncpId).toBe('42');
		expect(normalizeTender({ numeroControlePNCP: true }).pncpId).toBe('true');
	});
});

describe('categorizeTender', () => {
	it.each([
		['Construção de ponte sobre o rio', 'infrastructure'],
		['Pavimentação de RODOVIA', 'infrastructure'],
		['Túnel urbano', 'infrastructure'],
		['Projeto arquitetônico de escola', 'architecture'],
		['Serviços de paisagismo', 'architecture'],
		['Serviços de engenharia consultiva', 'engineering'],
		['Cálculo estrutural', 'engineering'],
		['Instalação elétrica predial', 'engineering'],
		['Construção de creche', 'construction'],
		['Execução de obra', 'construction'],
		['Reforma do ginásio', 'renovation'],
		['Manutenção predial', 'renovation'],
		['Estudo de impacto ambiental', 'environmental'],
		['Eficiência energética', 'environmental'],
		['Aquisição de canetas', 'general'],
		['', 'general'],
	])('%s -> %s', (text, expected) => {
		expect(categorizeTender(text)).toBe(expected);
	});

	it('follows rule priority (infrastructure beats construction)', () => {
		expect(categorizeTender('Obra de construção de ponte')).toBe('infrastructure');
		expect(categorizeTender('Projeto de reforma')).toBe('architecture');
	});
});

describe('calculateRiskScore', () => {
	it('is 0 for an empty tender', () => {
		expect(calculateRiskScore(tender())).toBe(0);
	});

	it.each([
		[100_000, 0],
		[100_001, 10],
		[1_000_000, 10],
		[1_000_001, 20],
		[10_000_000, 20],
		[10_000_001, 30],
		[50_000_000, 30],
		[50_000_001, 40],
	])('value %d -> %d', (value, expected) => {
		expect(calculateRiskScore(tender({ estimatedValue: value }))).toBe(expected);
	});

	it('adds keyword points per group (accent-insensitive)', () => {
		expect(calculateRiskScore(tender({ object: 'Sistema integrado' }))).toBe(15);
		expect(calculateRiskScore(tender({ object: 'Inovação e tecnologia' }))).toBe(10);
		expect(calculateRiskScore(tender({ object: 'Múltipla, diversas' }))).toBe(5);
		expect(calculateRiskScore(tender({ object: 'sistema de inovação múltipla' }))).toBe(30);
	});

	it('scores a short preparation window by publication to closing', () => {
		const t = (days: number) =>
			tender({
				publicationDate: '2025-01-01T00:00:00',
				proposalClosingDate: `2025-01-${String(1 + days).padStart(2, '0')}T00:00:00`,
			});
		expect(calculateRiskScore(t(14))).toBe(20);
		expect(calculateRiskScore(t(15))).toBe(10);
		expect(calculateRiskScore(t(29))).toBe(10);
		expect(
			calculateRiskScore(
				tender({
					publicationDate: '2025-01-01T00:00:00',
					proposalClosingDate: '2025-01-31T00:00:00',
				}),
			),
		).toBe(0);
	});

	it('falls back to opening date when closing is missing; ignores when publication missing', () => {
		expect(
			calculateRiskScore(
				tender({
					publicationDate: '2025-01-01T00:00:00',
					proposalOpeningDate: '2025-01-05T00:00:00',
				}),
			),
		).toBe(20);
		expect(calculateRiskScore(tender({ proposalClosingDate: '2025-01-05T00:00:00' }))).toBe(0);
	});

	it('scores modality', () => {
		expect(calculateRiskScore(tender({ modality: 'Concorrência - Eletrônica' }))).toBe(10);
		expect(calculateRiskScore(tender({ modality: 'Tomada de Preços' }))).toBe(5);
		expect(calculateRiskScore(tender({ modality: 'Pregão' }))).toBe(0);
	});

	it('caps at 100', () => {
		const score = calculateRiskScore(
			tender({
				estimatedValue: 99_000_000,
				object: 'sistema inovacao multipla',
				publicationDate: '2025-01-01T00:00:00',
				proposalClosingDate: '2025-01-02T00:00:00',
				modality: 'Concorrência',
			}),
		);
		expect(score).toBe(100);
	});
});

describe('assessDataQuality', () => {
	it('is 0 for empty and 100 for complete', () => {
		expect(assessDataQuality(tender())).toBe(0);
		expect(
			assessDataQuality(
				tender({
					pncpId: 'a',
					entityName: 'b',
					object: 'c',
					publicationDate: 'd',
					proposalOpeningDate: 'e',
					estimatedValue: 1,
					modality: 'f',
				}),
			),
		).toBe(100);
	});

	it('rounds partial completeness (1/7 = 14, 3/7 = 43, 4/7 = 57)', () => {
		expect(assessDataQuality(tender({ pncpId: 'a' }))).toBe(14);
		expect(assessDataQuality(tender({ pncpId: 'a', object: 'b', modality: 'c' }))).toBe(43);
		expect(
			assessDataQuality(tender({ pncpId: 'a', object: 'b', modality: 'c', estimatedValue: 5 })),
		).toBe(57);
	});

	it('does not count closing date or situation', () => {
		expect(assessDataQuality(tender({ proposalClosingDate: 'x', situation: 'y' }))).toBe(0);
	});
});

describe('calculateUrgencyLevel', () => {
	const withClosing = (offsetDays: number, situation = '') =>
		tender({ proposalClosingDate: day(offsetDays), situation });

	it.each([
		[-0.001, 'closed'],
		[0, 'critical'],
		[7, 'critical'],
		[7.001, 'high'],
		[15, 'high'],
		[15.001, 'medium'],
		[30, 'medium'],
		[30.001, 'low'],
		[365, 'low'],
	])('deadline in %p days -> %s', (offset, expected) => {
		expect(calculateUrgencyLevel(withClosing(offset), NOW)).toBe(expected);
	});

	it.each(['Revogada', 'ANULADA', 'Cancelado', 'Fracassada', 'Deserta'])(
		'is closed for situation %s even with a far deadline',
		(situation) => {
			expect(calculateUrgencyLevel(withClosing(100, situation), NOW)).toBe('closed');
		},
	);

	it('is medium without any usable date', () => {
		expect(calculateUrgencyLevel(tender(), NOW)).toBe('medium');
		expect(calculateUrgencyLevel(tender({ proposalClosingDate: 'lixo' }), NOW)).toBe('medium');
	});

	it('falls back to the opening date when closing is absent', () => {
		expect(calculateUrgencyLevel(tender({ proposalOpeningDate: day(3) }), NOW)).toBe('critical');
	});

	it('parses zone-less deadlines as Brasilia time', () => {
		// 2025-06-08T09:00 BRT = 12:00Z = exactly 7 days after NOW
		expect(calculateUrgencyLevel(tender({ proposalClosingDate: '2025-06-08T09:00:00' }), NOW)).toBe(
			'critical',
		);
		expect(calculateUrgencyLevel(tender({ proposalClosingDate: '2025-06-08T09:00:01' }), NOW)).toBe(
			'high',
		);
	});

	it('defaults now to the current time', () => {
		jest.useFakeTimers().setSystemTime(NOW);
		try {
			expect(calculateUrgencyLevel(withClosing(3))).toBe('critical');
		} finally {
			jest.useRealTimers();
		}
	});
});

describe('buildPortalUrl', () => {
	it('parses the control number into cnpj/year/sequence (no leading zeros)', () => {
		expect(buildPortalUrl({ numeroControlePNCP: ' 12345678000190-1-000001/2025 ' })).toBe(
			'https://pncp.gov.br/app/editais/12345678000190/2025/1',
		);
		expect(buildPortalUrl({ numeroControlePNCP: '12345678000190-2-012345/2024' })).toBe(
			'https://pncp.gov.br/app/editais/12345678000190/2024/12345',
		);
	});
	it('prefers cnpj/year/sequence fields over the control number', () => {
		expect(
			buildPortalUrl({
				numeroControlePNCP: '99999999000199-1-000001/2020',
				orgaoEntidade: { cnpj: '11222333000181' },
				anoCompra: 2025,
				sequencialCompra: 7,
			}),
		).toBe('https://pncp.gov.br/app/editais/11222333000181/2025/7');
	});
	it('ignores a malformed control number', () => {
		expect(buildPortalUrl({ numeroControlePNCP: 'abc' })).toBe('');
		expect(buildPortalUrl({ numeroControlePNCP: '123-1-1/2025' })).toBe('');
		expect(buildPortalUrl({ numeroControlePNCP: '12345678000190-1-000001/25' })).toBe('');
	});
	it('uses cnpj/year/sequence fields when there is no control number', () => {
		expect(
			buildPortalUrl({
				orgaoEntidade: { cnpj: '11222333000181' },
				anoCompra: 2025,
				sequencialCompra: '7',
			}),
		).toBe('https://pncp.gov.br/app/editais/11222333000181/2025/7');
	});
	it('returns empty string when it cannot be derived', () => {
		expect(buildPortalUrl({})).toBe('');
		expect(buildPortalUrl({ orgaoEntidade: { cnpj: '1' }, anoCompra: 2025 })).toBe('');
		expect(buildPortalUrl({ anoCompra: 2025, sequencialCompra: 1 })).toBe('');
	});
});

describe('transformTenderData', () => {
	const raw = {
		numeroControlePNCP: '11222333000181-1-000007/2025',
		orgaoEntidade: { cnpj: '11222333000181', razaoSocial: 'Prefeitura de Exemplo' },
		unidadeOrgao: {
			codigoIbge: '3550308',
			municipioNome: 'São Paulo',
			ufSigla: 'SP',
			ufNome: 'São Paulo',
			nomeUnidade: 'Secretaria de Obras',
			codigoUnidade: '001',
		},
		amparoLegal: { nome: 'Lei 14.133', descricao: 'Art. 28', codigo: 1 },
		objetoCompra: 'Reforma de escola municipal',
		modalidadeNome: 'Concorrência - Eletrônica',
		situacaoCompraNome: 'Divulgada no PNCP',
		dataPublicacaoPncp: '2025-05-20T08:00:00',
		dataAberturaProposta: '2025-06-05T08:00:00',
		dataEncerramentoProposta: '2025-06-10T18:00:00',
		valorTotalEstimado: 2_000_000,
		valorTotalHomologado: '1500000',
		anoCompra: 2025,
		sequencialCompra: 7,
		numeroCompra: '7/2025',
		processo: 'P-1',
		srp: true,
		linkSistemaOrigem: 'https://origem',
		extraIgnored: 'x',
	};

	it('produces the full standardised shape with an injected now', () => {
		expect(transformTenderData(raw, NOW)).toEqual({
			pncpId: '11222333000181-1-000007/2025',
			procuringEntityName: 'Prefeitura de Exemplo',
			procuringEntityCNPJ: '11222333000181',
			tenderObject: 'Reforma de escola municipal',
			tenderModality: 'Concorrência - Eletrônica',
			tenderSituation: 'Divulgada no PNCP',
			publicationDate: '2025-05-20T08:00:00',
			proposalOpeningDate: '2025-06-05T08:00:00',
			estimatedTotalValue: 2_000_000,
			municipalityCode: '3550308',
			municipalityName: 'São Paulo',
			stateCode: 'SP',
			stateName: 'São Paulo',
			unitName: 'Secretaria de Obras',
			unitCode: '001',
			legalProcedure: 'Lei 14.133',
			legalDescription: 'Art. 28',
			legalCode: '1',
			process: 'P-1',
			numeroCompra: '7/2025',
			anoCompra: 2025,
			sequencialCompra: 7,
			linkSistemaOrigem: 'https://origem',
			informacaoComplementar: '',
			dataEncerramentoProposta: '2025-06-10T18:00:00',
			modoDisputaNome: '',
			tipoInstrumentoConvocatorioNome: '',
			justificativaPresencial: '',
			linkProcessoEletronico: '',
			usuarioNome: '',
			currency: 'BRL',
			valorTotalHomologado: 1_500_000,
			srp: true,
			dataInclusao: '',
			dataAtualizacao: '',
			dataAtualizacaoGlobal: '',
			portalUrl: 'https://pncp.gov.br/app/editais/11222333000181/2025/7',
			_extractedAt: '2025-06-01T12:00:00.000Z',
			_category: 'renovation',
			_riskScore: 40,
			_dataQuality: 100,
			_urgencyLevel: 'high',
		});
	});

	it('is deterministic and does not mutate input', () => {
		const copy = JSON.parse(JSON.stringify(raw));
		expect(transformTenderData(raw, NOW)).toEqual(transformTenderData(raw, NOW));
		expect(raw).toEqual(copy);
	});

	it('handles an empty tender', () => {
		const out = transformTenderData({}, NOW);
		expect(out).toMatchObject({
			pncpId: '',
			estimatedTotalValue: 0,
			currency: 'BRL',
			srp: false,
			anoCompra: 0,
			portalUrl: '',
			_category: 'general',
			_riskScore: 0,
			_dataQuality: 0,
			_urgencyLevel: 'medium',
			_extractedAt: '2025-06-01T12:00:00.000Z',
		});
	});
});

describe('matchesKeywords', () => {
	const t = {
		tenderObject: 'Construção de escola',
		procuringEntityName: 'Prefeitura de São Paulo',
		tenderModality: 'Concorrência',
	};
	it('matches any keyword accent/case-insensitively in object or entity', () => {
		expect(matchesKeywords(t, ['CONSTRUCAO'])).toBe(true);
		expect(matchesKeywords(t, ['sao paulo'])).toBe(true);
		// the modality is not searched
		expect(matchesKeywords(t, ['concorrencia'])).toBe(false);
		expect(matchesKeywords(t, ['xyz', 'escola'])).toBe(true);
	});
	it('returns false for no match and for empty keyword lists/blank keywords', () => {
		expect(matchesKeywords(t, ['xyz'])).toBe(false);
		expect(matchesKeywords(t, [])).toBe(false);
		expect(matchesKeywords(t, ['', '   '.trim()])).toBe(false);
	});
});

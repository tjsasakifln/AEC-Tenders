import type { IDataObject } from 'n8n-workflow';

/** Raw tender object as returned by the PNCP consulta API. */
export type RawTender = IDataObject;

export type UrgencyLevel = 'low' | 'medium' | 'high' | 'critical' | 'closed';

export type TenderCategory =
	| 'infrastructure'
	| 'architecture'
	| 'engineering'
	| 'construction'
	| 'renovation'
	| 'environmental'
	| 'general';

/**
 * Tender with the different PNCP field-name variants unified into one shape.
 * Every scoring function (risk, quality, urgency) works on this type so they
 * can never disagree about which raw field they read.
 */
export interface NormalizedTender {
	pncpId: string;
	entityName: string;
	entityCnpj: string;
	object: string;
	modality: string;
	situation: string;
	publicationDate: string;
	proposalOpeningDate: string;
	proposalClosingDate: string;
	estimatedValue: number;
}

/** Standardised tender returned by the node (one n8n item per tender). */
export type TenderOutput = {
	pncpId: string;
	procuringEntityName: string;
	procuringEntityCNPJ: string;
	tenderObject: string;
	tenderModality: string;
	tenderSituation: string;
	publicationDate: string;
	proposalOpeningDate: string;
	estimatedTotalValue: number;
	municipalityCode: string;
	municipalityName: string;
	stateCode: string;
	stateName: string;
	unitName: string;
	unitCode: string;
	legalProcedure: string;
	legalDescription: string;
	legalCode: string;
	process: string;
	numeroCompra: string;
	anoCompra: number;
	sequencialCompra: number;
	linkSistemaOrigem: string;
	informacaoComplementar: string;
	dataEncerramentoProposta: string;
	modoDisputaNome: string;
	tipoInstrumentoConvocatorioNome: string;
	justificativaPresencial: string;
	linkProcessoEletronico: string;
	usuarioNome: string;
	currency: 'BRL';
	valorTotalHomologado: number;
	srp: boolean;
	dataInclusao: string;
	dataAtualizacao: string;
	dataAtualizacaoGlobal: string;
	portalUrl: string;
	_extractedAt: string;
	_category: TenderCategory;
	_riskScore: number;
	_dataQuality: number;
	_urgencyLevel: UrgencyLevel;
};

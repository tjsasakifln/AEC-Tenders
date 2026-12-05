import type { INodeProperties } from 'n8n-workflow';

import { MODALITIES } from './constants';

const TENDER = { resource: ['tender'] };
const PAGED_OPERATIONS = ['listByPublicationDate', 'listWithOpenProposals', 'searchByKeyword'];

export const nodeProperties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [{ name: 'Tender', value: 'tender' }],
		default: 'tender',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: TENDER },
		options: [
			{
				name: 'List by Publication Date',
				value: 'listByPublicationDate',
				description: 'Get tenders published within a date range',
				action: 'List tenders by publication date',
			},
			{
				name: 'List with Open Proposals',
				value: 'listWithOpenProposals',
				description: 'Get tenders currently accepting proposals',
				action: 'List tenders with open proposals',
			},
			{
				name: 'Get By ID',
				value: 'getById',
				description: 'Get detailed information about a specific tender',
				action: 'Get tender details by ID',
			},
			{
				name: 'Search by Keyword',
				value: 'searchByKeyword',
				description: 'Search tenders by keywords in the contract object',
				action: 'Search tenders by keyword',
			},
		],
		default: 'listByPublicationDate',
	},
	{
		displayName: 'Start Date',
		name: 'startDate',
		type: 'dateTime',
		displayOptions: {
			show: { ...TENDER, operation: ['listByPublicationDate', 'searchByKeyword'] },
		},
		default: '',
		placeholder: '2025-01-01',
		description: 'Start of the publication date range (e.g., 2025-01-01)',
		required: true,
	},
	{
		displayName: 'End Date',
		name: 'endDate',
		type: 'dateTime',
		displayOptions: {
			show: { ...TENDER, operation: ['listByPublicationDate', 'searchByKeyword'] },
		},
		default: '',
		placeholder: '2025-12-31',
		description: 'End of the publication date range (e.g., 2025-12-31)',
		required: true,
	},
	{
		displayName: 'Modality',
		name: 'modality',
		type: 'multiOptions',
		displayOptions: {
			show: { ...TENDER, operation: ['listByPublicationDate', 'searchByKeyword'] },
		},
		options: MODALITIES.map((m) => ({ name: m.name, value: m.code })).sort((a, b) =>
			a.name.localeCompare(b.name),
		),
		default: [4, 5, 6], // keep in sync with DEFAULT_MODALITIES
		description:
			'Procurement modalities to query, one request series each. The limit is consumed in the order of the modalities, so later ones may be skipped once it is reached.',
	},
	{
		displayName: 'State (UF)',
		name: 'stateUf',
		type: 'string',
		displayOptions: { show: { ...TENDER, operation: ['listWithOpenProposals'] } },
		default: '',
		placeholder: 'SP',
		description: 'Optional: Brazilian state code (e.g., SP, RJ, MG)',
	},
	{
		displayName: 'Proposal Deadline (Days)',
		name: 'proposalDeadlineDays',
		type: 'number',
		displayOptions: { show: { ...TENDER, operation: ['listWithOpenProposals'] } },
		typeOptions: { minValue: 1 },
		default: 30,
		description: 'Only tenders whose proposal deadline falls within this many days from today',
	},
	{
		displayName: 'Procuring Entity CNPJ',
		name: 'procuringEntityCNPJ',
		type: 'string',
		displayOptions: { show: { ...TENDER, operation: ['getById'] } },
		default: '',
		placeholder: '11222333000181',
		description:
			'CNPJ of the procuring entity. Must have valid check digits; formatting such as 12.345.678/0001-90 is accepted.',
		required: true,
	},
	{
		displayName: 'Year',
		name: 'year',
		type: 'number',
		displayOptions: { show: { ...TENDER, operation: ['getById'] } },
		default: new Date().getFullYear(),
		description: 'Year of the tender',
		required: true,
	},
	{
		displayName: 'Sequence Number',
		name: 'sequenceNumber',
		type: 'number',
		displayOptions: { show: { ...TENDER, operation: ['getById'] } },
		default: 1,
		description: 'Sequential number of the tender',
		required: true,
	},
	{
		displayName: 'Keywords',
		name: 'keywords',
		type: 'string',
		displayOptions: { show: { ...TENDER, operation: ['searchByKeyword'] } },
		default: '',
		placeholder: 'engenharia, construção, reforma',
		description:
			'Keywords separated by commas. Matching ignores case and accents, and any keyword may match.',
		required: true,
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		displayOptions: { show: { ...TENDER, operation: PAGED_OPERATIONS } },
		default: false,
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		displayOptions: { show: { ...TENDER, operation: PAGED_OPERATIONS, returnAll: [false] } },
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
	},
];

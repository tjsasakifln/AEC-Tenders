import type { INodePropertyOptions } from 'n8n-workflow';

import { AecTenders } from '../nodes/AecTenders/AecTenders.node';
import {
	DEFAULT_LIMIT,
	DEFAULT_MODALITIES,
	DEFAULT_PROPOSAL_DEADLINE_DAYS,
	MODALITIES,
} from '../nodes/AecTenders/constants';
import { nodeProperties } from '../nodes/AecTenders/description';
import { OPERATIONS } from '../nodes/AecTenders/operations';

const prop = (name: string) => {
	const p = nodeProperties.find((x) => x.name === name);
	if (!p) throw new Error(`missing property ${name}`);
	return p;
};

describe('node description', () => {
	it('declares exactly the operations implemented in OPERATIONS', () => {
		const declared = (prop('operation').options as INodePropertyOptions[]).map((o) => o.value);
		expect([...declared].sort()).toEqual(Object.keys(OPERATIONS).sort());
		expect(prop('operation').default).toBe('listByPublicationDate');
		expect(declared).toContain(prop('operation').default);
	});

	it('keeps the default modality in sync with DEFAULT_MODALITIES', () => {
		expect(prop('modality').default).toEqual(DEFAULT_MODALITIES);
	});

	it('offers every known modality exactly once, sorted by name, and the defaults are offered', () => {
		const options = prop('modality').options as INodePropertyOptions[];
		expect(options.map((o) => o.value).sort((a, b) => Number(a) - Number(b))).toEqual(
			MODALITIES.map((m) => m.code),
		);
		const names = options.map((o) => o.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
		for (const code of DEFAULT_MODALITIES) expect(options.map((o) => o.value)).toContain(code);
	});

	it('keeps the default limit in sync with DEFAULT_LIMIT', () => {
		expect(prop('limit').default).toBe(DEFAULT_LIMIT);
	});

	it('has unique parameter names and covers every parameter the operations read', () => {
		const names = nodeProperties.map((p) => p.name);
		expect(new Set(names).size).toBe(names.length);
		for (const used of [
			'resource',
			'operation',
			'startDate',
			'endDate',
			'modality',
			'stateUf',
			'procuringEntityCNPJ',
			'year',
			'sequenceNumber',
			'proposalDeadlineDays',
			'keywords',
			'returnAll',
			'limit',
		]) {
			expect(names).toContain(used);
		}
	});

	it('only shows operation-specific fields for operations that exist', () => {
		const known = Object.keys(OPERATIONS);
		for (const p of nodeProperties) {
			const ops = p.displayOptions?.show?.operation as string[] | undefined;
			for (const op of ops ?? []) expect(known).toContain(op);
		}
	});

	it('proposalDeadlineDays is only shown for listWithOpenProposals, min 1, default 30', () => {
		const p = prop('proposalDeadlineDays');
		expect(p.displayOptions?.show?.operation).toEqual(['listWithOpenProposals']);
		expect(p.typeOptions).toMatchObject({ minValue: 1 });
		expect(p.default).toBe(DEFAULT_PROPOSAL_DEADLINE_DAYS);
		expect(p.default).toBe(30);
	});

	it('exposes a coherent INodeTypeDescription', () => {
		const { description } = new AecTenders();
		expect(description).toMatchObject({
			name: 'aecTenders',
			displayName: 'AEC Tenders',
			inputs: ['main'],
			outputs: ['main'],
			version: 1,
		});
		expect(description.properties).toBe(nodeProperties);
	});
});

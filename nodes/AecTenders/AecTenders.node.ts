import { NodeOperationError } from 'n8n-workflow';
import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeConnectionType,
} from 'n8n-workflow';

import { nodeProperties } from './description';
import { OPERATIONS } from './operations';
import { ValidationError } from './validation';

export class AecTenders implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AEC Tenders',
		name: 'aecTenders',
		icon: 'file:icons/AecTenders.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: "Fetches public construction tenders from Brazil's PNCP",
		defaults: {
			name: 'AEC Tenders',
		},
		inputs: ['main'] as NodeConnectionType[],
		outputs: ['main'] as NodeConnectionType[],
		properties: nodeProperties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource !== 'tender') {
					throw new NodeOperationError(this.getNode(), `Resource "${resource}" is not supported`, {
						itemIndex: i,
					});
				}
				const run = Object.prototype.hasOwnProperty.call(OPERATIONS, operation)
					? OPERATIONS[operation]
					: undefined;
				if (!run) {
					throw new NodeOperationError(
						this.getNode(),
						`Operation "${operation}" is not supported`,
						{
							itemIndex: i,
						},
					);
				}

				let results: IDataObject[];
				try {
					results = await run(this, i);
				} catch (error) {
					if (error instanceof ValidationError) {
						throw new NodeOperationError(this.getNode(), error.message, { itemIndex: i });
					}
					throw error;
				}

				for (const json of results) {
					returnData.push({ json, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					const message = error instanceof Error ? error.message : String(error);
					returnData.push({ json: { error: message }, pairedItem: { item: i } });
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}
}

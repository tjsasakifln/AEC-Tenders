import type { IDataObject, IExecuteFunctions, INode, INodeExecutionData } from 'n8n-workflow';

export const MOCK_NODE: INode = {
	id: 'node-1',
	name: 'AEC Tenders',
	type: 'aecTenders',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export type HttpHandler = (options: Record<string, unknown>) => unknown | Promise<unknown>;

export interface MockContextInit {
	/** Parameters shared by all items, or one object per item index. */
	params?: IDataObject | IDataObject[];
	/** Number of input items (defaults to 1, or params.length when an array). */
	itemCount?: number;
	continueOnFail?: boolean;
	/** Handler for helpers.httpRequest. Throw (or return a rejected promise) to simulate failure. */
	http?: HttpHandler;
}

export interface MockContext {
	ctx: IExecuteFunctions;
	httpRequest: jest.Mock;
	/** Query strings of each httpRequest call, in order. */
	calls: () => Array<Record<string, unknown>>;
}

/** Builds the minimal IExecuteFunctions used by operations and the node's execute(). */
export function createMockContext(init: MockContextInit = {}): MockContext {
	const { params = {}, continueOnFail = false, http } = init;
	const paramsFor = (i: number): IDataObject =>
		Array.isArray(params) ? (params[i] ?? {}) : params;
	const itemCount = init.itemCount ?? (Array.isArray(params) ? params.length : 1);
	const items: INodeExecutionData[] = Array.from({ length: itemCount }, (_, i) => ({
		json: { idx: i },
	}));

	const httpRequest = jest.fn(async (options: Record<string, unknown>) => {
		if (!http) throw new Error('unexpected httpRequest');
		return http(options);
	});

	const ctx = {
		getNode: () => MOCK_NODE,
		getInputData: () => items,
		continueOnFail: () => continueOnFail,
		getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) => {
			const p = paramsFor(itemIndex);
			return name in p ? p[name] : fallback;
		},
		helpers: { httpRequest },
	} as unknown as IExecuteFunctions;

	return {
		ctx,
		httpRequest,
		calls: () => httpRequest.mock.calls.map((c) => (c[0] as { qs: Record<string, unknown> }).qs),
	};
}

/** Wraps a body the way helpers.httpRequest does with returnFullResponse: true. */
export function fullResponse(body: unknown, statusCode = 200, headers: IDataObject = {}): unknown {
	return { statusCode, headers, body };
}

/** Error shaped like what n8n's httpRequest throws for HTTP failures. */
export function httpError(
	status: number,
	headers: Record<string, string> = {},
	message = `Request failed with status ${status}`,
): Error {
	return Object.assign(new Error(message), { response: { status, headers } });
}

export function networkError(code: string, message = code): Error {
	return Object.assign(new Error(message), { code });
}

/** Minimal PNCP tender builder for operation tests. */
export function rawTender(id: string, overrides: IDataObject = {}): IDataObject {
	return {
		numeroControlePNCP: id,
		objetoCompra: `Obra ${id}`,
		razaoSocial: 'Prefeitura Teste',
		modalidadeNome: 'Concorrência',
		valorTotalEstimado: 1000,
		...overrides,
	};
}

export function pageBody(data: IDataObject[], extra: IDataObject = {}): unknown {
	return fullResponse({ data, ...extra });
}

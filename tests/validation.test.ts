import { BRAZILIAN_UFS, MODALITIES } from '../nodes/AecTenders/constants';
import {
	ValidationError,
	formatDate,
	isValidCnpj,
	normalizeCnpj,
	parseKeywords,
	parsePositiveInt,
	requireCnpj,
	tryFormatDate,
	validateDateRange,
	validateModalities,
	validateUf,
} from '../nodes/AecTenders/validation';

describe('CNPJ', () => {
	it.each([
		['11222333000181', '11222333000181'],
		['11.222.333/0001-81', '11222333000181'],
		[' 11 222 333 0001 81 ', '11222333000181'],
		['00.000.000/0001-91', '00000000000191'], // Banco do Brasil
		['33.000.167/0001-01', '33000167000101'], // Petrobras
		[11222333000181, '11222333000181'],
	])('accepts valid %p', (input, expected) => {
		expect(normalizeCnpj(input)).toBe(expected);
		expect(isValidCnpj(input)).toBe(true);
	});

	it('supports the alphanumeric CNPJ (official example 12.ABC.345/01DE-35), lowercase too', () => {
		expect(normalizeCnpj('12.ABC.345/01DE-35')).toBe('12ABC34501DE35');
		expect(normalizeCnpj('12abc34501de35')).toBe('12ABC34501DE35');
		expect(normalizeCnpj('12ABC34501DE36')).toBeUndefined();
	});

	it.each([
		'11222333000182', // wrong DV2
		'11222333000191', // wrong DV1
		'1122233300018', // too short
		'112223330001811', // too long
		'11111111111111',
		'00000000000000',
		'abcdefghijklmn', // letters in DV
		'11.222.333/0001-8!',
		'',
		'   ',
	])('rejects %p', (input) => {
		expect(normalizeCnpj(input)).toBeUndefined();
		expect(isValidCnpj(input)).toBe(false);
	});

	it('left-pads numeric CNPJs that lost their leading zeros', () => {
		expect(normalizeCnpj(191)).toBe('00000000000191');
		expect(normalizeCnpj(33000167000101)).toBe('33000167000101');
		expect(normalizeCnpj(192)).toBeUndefined();
	});

	it.each([null, undefined, {}, [], true])('rejects non string/number %p', (input) => {
		expect(normalizeCnpj(input)).toBeUndefined();
	});

	it('requireCnpj returns normalised value or throws ValidationError', () => {
		expect(requireCnpj('11.222.333/0001-81')).toBe('11222333000181');
		expect(() => requireCnpj('123')).toThrow(ValidationError);
		expect(() => requireCnpj('123')).toThrow(/Invalid CNPJ/);
	});
});

describe('ValidationError', () => {
	it('has a name and is an Error', () => {
		const e = new ValidationError('x');
		expect(e).toBeInstanceOf(Error);
		expect(e.name).toBe('ValidationError');
	});
});

describe('tryFormatDate', () => {
	it.each([
		['2025-01-31', '20250131'],
		['2025-01-31T00:00:00', '20250131'],
		['2025-01-31T23:59:59.999Z', '20250131'],
		['2025-01-31T23:30:00-03:00', '20250131'], // calendar date as written, no tz shift
		['2025-01-31T23:30:00+14:00', '20250131'],
		['2025-01-31 10:00:00', '20250131'],
		['20250131', '20250131'],
		['  2025-01-31  ', '20250131'],
		['2024-02-29', '20240229'], // leap day
	])('%p -> %p', (input, expected) => {
		expect(tryFormatDate(input)).toBe(expected);
	});

	it.each([
		'2025-02-30',
		'2025-02-29',
		'2025-13-01',
		'2025-00-10',
		'2025-01-00',
		'20250230',
		'2025-01-31T25:00:00',
		'',
		'   ',
		'not a date',
	])('rejects %p', (input) => {
		expect(tryFormatDate(input)).toBeUndefined();
	});

	it('formats Date objects and epoch numbers by UTC calendar day', () => {
		expect(tryFormatDate(new Date('2025-03-09T23:59:59Z'))).toBe('20250309');
		expect(tryFormatDate(new Date('2025-03-10T00:00:00Z'))).toBe('20250310');
		expect(tryFormatDate(Date.UTC(2025, 11, 31))).toBe('20251231');
	});

	it('rejects invalid Date and non-date types', () => {
		expect(tryFormatDate(new Date('nope'))).toBeUndefined();
		expect(tryFormatDate(Number.NaN)).toBeUndefined();
		expect(tryFormatDate(null)).toBeUndefined();
		expect(tryFormatDate(undefined)).toBeUndefined();
		expect(tryFormatDate({})).toBeUndefined();
	});

	it('does not fall back to Date.parse for other textual formats', () => {
		expect(tryFormatDate('2025-1-5')).toBeUndefined();
		expect(tryFormatDate('March 5, 2025 12:00:00 UTC')).toBeUndefined();
		expect(tryFormatDate('5/3/2025')).toBeUndefined();
	});
});

describe('formatDate / validateDateRange', () => {
	it('formatDate throws a labelled ValidationError', () => {
		expect(formatDate('2025-01-31')).toBe('20250131');
		expect(() => formatDate('x')).toThrow('Date is invalid');
		expect(() => formatDate('x', 'Start date')).toThrow(/Start date is invalid/);
		expect(() => formatDate('x')).toThrow(ValidationError);
	});

	it('returns formatted start/end, allowing equal dates and mixed input types', () => {
		expect(validateDateRange('2025-01-01', '2025-01-31')).toEqual({
			start: '20250101',
			end: '20250131',
		});
		expect(validateDateRange('2025-01-01', '20250101')).toEqual({
			start: '20250101',
			end: '20250101',
		});
		expect(validateDateRange(new Date('2025-01-01T00:00:00Z'), '2025-02-01')).toEqual({
			start: '20250101',
			end: '20250201',
		});
	});

	it('rejects start after end and invalid endpoints with the right label', () => {
		expect(() => validateDateRange('2025-02-01', '2025-01-01')).toThrow(/on or before/);
		expect(() => validateDateRange('', '2025-01-01')).toThrow(/Start date/);
		expect(() => validateDateRange('2025-01-01', '2025-02-30')).toThrow(/End date/);
	});
});

describe('validateUf', () => {
	it('returns undefined for empty-ish input', () => {
		expect(validateUf(undefined)).toBeUndefined();
		expect(validateUf(null)).toBeUndefined();
		expect(validateUf('')).toBeUndefined();
		expect(validateUf('   ')).toBeUndefined();
	});

	it('normalises case and whitespace', () => {
		expect(validateUf(' sp ')).toBe('SP');
		expect(validateUf('rj')).toBe('RJ');
	});

	it('accepts every known UF (27)', () => {
		expect(BRAZILIAN_UFS).toHaveLength(27);
		for (const uf of BRAZILIAN_UFS) expect(validateUf(uf)).toBe(uf);
	});

	it('rejects unknown codes and non-strings', () => {
		expect(() => validateUf('XX')).toThrow(/Invalid state \(UF\) "XX"/);
		expect(() => validateUf('São Paulo')).toThrow(ValidationError);
		expect(() => validateUf(12)).toThrow(/must be text/);
		expect(() => validateUf(['SP'])).toThrow(ValidationError);
	});
});

describe('parsePositiveInt', () => {
	it.each([
		[1, 1],
		[50, 50],
		['25', 25],
		[' 7 ', 7],
	])('accepts %p', (input, expected) => {
		expect(parsePositiveInt(input, 'Limit')).toBe(expected);
	});

	it.each([
		0,
		-1,
		1.5,
		'1.5',
		'',
		'  ',
		'abc',
		Number.NaN,
		Infinity,
		null,
		undefined,
		{},
		true,
		'-3',
	])('rejects %p with the label', (input) => {
		expect(() => parsePositiveInt(input, 'Limit')).toThrow('Limit must be a positive integer');
	});
});

describe('validateModalities', () => {
	it('accepts arrays, single values and numeric strings, de-duplicating', () => {
		expect(validateModalities([4, 5, 6])).toEqual([4, 5, 6]);
		expect(validateModalities([6, '6', 4])).toEqual([6, 4]);
		expect(validateModalities(8)).toEqual([8]);
		expect(validateModalities('13')).toEqual([13]);
	});

	it('accepts every declared modality code', () => {
		expect(validateModalities(MODALITIES.map((m) => m.code))).toHaveLength(MODALITIES.length);
	});

	it('rejects empty, NaN and unknown codes', () => {
		expect(() => validateModalities([])).toThrow('Select at least one modality');
		expect(() => validateModalities(['x'])).toThrow('Select at least one modality');
		expect(() => validateModalities(undefined)).toThrow('Select at least one modality');
		expect(() => validateModalities([4, 99, 0])).toThrow('Unknown modality code(s): 99, 0');
		expect(() => validateModalities(14)).toThrow(ValidationError);
	});
});

describe('parseKeywords', () => {
	it('splits on commas, trims and drops empties', () => {
		expect(parseKeywords(' engenharia, construção ,, reforma ,')).toEqual([
			'engenharia',
			'construção',
			'reforma',
		]);
		expect(parseKeywords('single')).toEqual(['single']);
	});

	it('throws when no keyword remains or input is not text', () => {
		expect(() => parseKeywords('')).toThrow('Keywords are required for search');
		expect(() => parseKeywords(' , ,')).toThrow(ValidationError);
		expect(() => parseKeywords(undefined)).toThrow(ValidationError);
		expect(() => parseKeywords(['a'])).toThrow(ValidationError);
	});
});

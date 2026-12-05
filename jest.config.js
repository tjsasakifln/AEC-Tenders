/** @type {import('jest').Config} */
module.exports = {
	preset: 'ts-jest',
	testEnvironment: 'node',
	roots: ['<rootDir>/tests'],
	testMatch: ['**/*.(test|spec).ts'],
	transform: {
		'^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json', diagnostics: true }],
	},
	collectCoverageFrom: ['nodes/**/*.ts', '!nodes/**/*.d.ts'],
	coverageDirectory: 'coverage',
	coverageReporters: ['text', 'lcov', 'html'],
	// Pure modules (transform/validation/client/operations/description) must stay well covered.
	// The thin *.node.ts is NOT excluded; keep global floor moderate and raise it as tests grow.
	coverageThreshold: {
		global: { lines: 80, statements: 80, functions: 80, branches: 70 },
	},
	moduleFileExtensions: ['ts', 'js', 'json'],
	setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
};

// NestJS 12 ships ESM only; scripts run Jest with --experimental-vm-modules so CommonJS
// test code can require() it (Jest 30 + Node >= 24.9).
// Unit tests run without any services; integration tests boot the real
// AppModule in-process and need the docker-compose services (see README).
const transform = { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }] };
const common = {
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  transform,
  // The generated Prisma client imports its own .ts files with .js extensions (NodeNext style).
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    { ...common, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    {
      ...common,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'],
      testTimeout: 30000,
    },
  ],
};

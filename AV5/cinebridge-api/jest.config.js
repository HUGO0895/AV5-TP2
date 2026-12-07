const { createDefaultPreset } = require("ts-jest");

/** @type {import("jest").Config} **/
module.exports = {
  testEnvironment: "node",
  transform: { ...createDefaultPreset().transform },
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/Entidades/**",
    "!src/migration/**",
    "!src/__tests__/**",
    "!src/helpers/**",
    // Fiação de infraestrutura (sockets reais, DataSource, entidades, migrations): validada pelo `npm run e2e` da raiz.
    "!src/main.ts",
    // Precisa ser o primeiro import do processo (liga o OpenTelemetry); validado ao subir os containers.
    "!src/observabilidade/tracing-init.ts",
    "!src/persistencia/Entidades/**",
    "!src/persistencia/migration/**",
    "!src/infra/banco.ts",
    "!src/infra/iniciar.ts",
    "!src/mensageria/Conexao.ts",
    "!src/mensageria/index.ts",
  ],
  coverageThreshold: { global: { statements: 80, branches: 70, functions: 80, lines: 80 } },
};

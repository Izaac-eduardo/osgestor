const testProcess = process.argv.includes('--test') || process.argv.some(argument => /(^|[\\/])test([\\/]|.)/.test(argument)) || process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
const databaseName = process.env.DB_NAME?.trim();
const testDatabaseName = 'oficina_teste_fase051';
const disposableTestDatabase = process.env.CONTABILIDADE_TEST_DATABASE?.trim().toLowerCase();
const disposableDatabasePattern = /^osgestor_test_[a-f0-9]{16}$/;

function isAuthorizedDisposableDatabase(): boolean {
  return process.env.ALLOW_DISPOSABLE_TEST_DATABASE === 'true'
    && Boolean(disposableTestDatabase && disposableDatabasePattern.test(disposableTestDatabase))
    && databaseName?.toLowerCase() === disposableTestDatabase
    && !['oficina', 'oficina_teste_fase051', 'osgestor_prod'].includes(disposableTestDatabase ?? '');
}

export function assertSafeIntegrationDatabase(): void {
  if (isAuthorizedDisposableDatabase()) return;
  if (!testProcess) return;
  if (!databaseName) throw new Error(`Integration tests refused: DB_NAME is not configured. Use ${testDatabaseName}.`);
  if (databaseName.toLowerCase() !== testDatabaseName) throw new Error(`Integration tests refused: unauthorized database (${databaseName}). Use npm run test:backend or DB_NAME=${testDatabaseName}.`);
}

export function getTestDatabaseName(): string {
  return isAuthorizedDisposableDatabase() ? disposableTestDatabase! : testDatabaseName;
}

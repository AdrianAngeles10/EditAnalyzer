import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { migrate } from '../src/db/setup.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    storageEndpoint: string;
  }
}

// Keep these the same as in compose.yaml.
const DATABASE_IMAGE = 'postgres:17-alpine';
const STORAGE_IMAGE = 'chrislusf/seaweedfs:4.56';

const startStorage = () =>
  new GenericContainer(STORAGE_IMAGE)
    .withCopyFilesToContainer([
      {
        source: fileURLToPath(new URL('../../storage/local-access.json', import.meta.url)),
        target: '/etc/seaweedfs/access.json',
        mode: 0o644,
      },
    ])
    .withCommand(['server', '-s3', '-dir=/data', '-ip.bind=0.0.0.0', '-s3.config=/etc/seaweedfs/access.json', '-volume.max=100', '-master.telemetry=false',
      '-master.volumeSizeLimitMB=128'])
    .withExposedPorts(8333)
    // Any answer will do: a visitor without a key is refused, which means the server is up.
    .withWaitStrategy(Wait.forHttp('/', 8333).forStatusCodeMatching((status) => status < 500))
    .start();

/**
 * Starts a throwaway database and file storage in Docker for the tests.
 * Set TEST_DATABASE_URL (an empty database) and TEST_STORAGE_ENDPOINT to use your own instead.
 */
export default async function setup(project: TestProject) {
  const { TEST_DATABASE_URL, TEST_STORAGE_ENDPOINT } = process.env;
  const [database, storage] = await Promise.all([
    TEST_DATABASE_URL ? null : new PostgreSqlContainer(DATABASE_IMAGE).start(),
    TEST_STORAGE_ENDPOINT ? null : startStorage(),
  ]);

  const databaseUrl = TEST_DATABASE_URL ?? database!.getConnectionUri();
  await migrate(databaseUrl, () => undefined);
  project.provide('databaseUrl', databaseUrl);
  project.provide(
    'storageEndpoint',
    TEST_STORAGE_ENDPOINT ?? `http://${storage!.getHost()}:${storage!.getMappedPort(8333)}`,
  );

  return async () => {
    await Promise.all([database?.stop(), storage?.stop()]);
  };
}

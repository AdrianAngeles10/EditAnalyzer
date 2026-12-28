import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { migrate } from '../src/db/setup.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * Starts a throwaway PostgreSQL in Docker for the tests.
 * Set TEST_DATABASE_URL to use an empty database of your own instead.
 */
export default async function setup(project: TestProject) {
  const external = process.env.TEST_DATABASE_URL;
  const container = external ? null : await new PostgreSqlContainer('postgres:17-alpine').start();
  const databaseUrl = external ?? container!.getConnectionUri();

  await migrate(databaseUrl, () => undefined);
  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await container?.stop();
  };
}

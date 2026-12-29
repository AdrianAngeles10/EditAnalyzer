import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db/pool.ts';
import { createStorage } from './media/storage.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

const server = createApp(pool, {
  mediaBaseUrl: config.mediaBaseUrl,
  sessionSecret: config.sessionSecret,
  secureCookies: config.production,
  proxies: config.proxies,
  limits: {
    failedLogins: 10,
    registrations: 10,
    uploadsPerHour: 40,
    postsPerHour: 20,
    answersPerHour: 40,
    votesPerHour: 200,
    reportsPerHour: 10,
  },
  storage: createStorage(config.storage),
}).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`API ready at http://localhost:${config.port}/api/health`);
});

// Finish the requests in progress before stopping.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void pool.end());
  });
}

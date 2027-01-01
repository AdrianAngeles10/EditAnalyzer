import { loadConfig } from '../config.ts';
import { loadCatalog } from './setup.ts';

console.log(`The catalog is ready: ${await loadCatalog(loadConfig().databaseUrl)} effects.`);

import { loadConfig } from '../config.ts';
import { loadPlaceholders } from './setup.ts';

const config = loadConfig();
if (config.production) throw new Error('Placeholder effects are for development only.');
await loadPlaceholders(config.databaseUrl);
console.log('Placeholder effects are ready.');

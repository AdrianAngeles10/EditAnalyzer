import { loadConfig } from '../config.ts';
import { migrate } from './setup.ts';

await migrate(loadConfig().databaseUrl);

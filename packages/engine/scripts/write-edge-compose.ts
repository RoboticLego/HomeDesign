// Writes the repo's starting hub stack from the same generator the platform
// uses for each shop, so the two can't drift apart. `npm run edge:compose`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateStarterHubComposeYaml } from '../src/spatialEngine';

const target = fileURLToPath(new URL('../../../edge/docker-compose.yml', import.meta.url));
writeFileSync(target, generateStarterHubComposeYaml());
console.log(`wrote ${target}`);

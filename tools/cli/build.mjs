import { copyFileSync, chmodSync } from 'node:fs';

const output = new URL('./cli.mjs', import.meta.url);
copyFileSync(new URL('../../public/cli.mjs', import.meta.url), output);
chmodSync(output, 0o755);

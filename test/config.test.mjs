import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));

test('/config advertises disk only when MD_PATH resolves to a data directory', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'md-sharp-config-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await mkdir(path.join(dir, 'data'));

    for (const [mdPath, adapter, mode] of [
        [dir, 'elg_fs', 'disk'],
        [path.join(dir, 'missing'), 'elg', 'http'],
        ['', 'elg', 'http']
    ]) {
        await run(process.execPath, ['--input-type=module', '-e', `
            import assert from 'node:assert/strict';
            import Hapi from '@hapi/hapi';
            import { createServiceRegistrationRoutes } from './lib/service_registration.mjs';

            const server = Hapi.server();
            server.route(createServiceRegistrationRoutes());
            const response = await server.inject('/config');
            assert.equal(response.statusCode, 200);
            assert.equal(response.result.adapter, ${JSON.stringify(adapter)});
            assert.equal(response.result.storage_mode, ${JSON.stringify(mode)});
        `], { cwd: root, env: { ...process.env, MD_PATH: mdPath, CONTAINER: '', STORAGE_MODE: '' } });
    }
});

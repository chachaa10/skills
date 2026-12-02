import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export async function makeTempDir() {
    const dir = await mkdtemp(join(tmpdir(), 'git-add-hunks-'));
    return {
        dir,
        cleanup: async () => {
            await rm(dir, { recursive: true, force: true });
        },
    };
}

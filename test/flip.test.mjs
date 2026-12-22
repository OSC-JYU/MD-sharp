import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { runTask } from '../lib/imageOps.mjs';

test('flip tasks mirror a non-square image along distinct axes', async (t) => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), 'md-sharp-flip-'));
    t.after(() => rm(outDir, { recursive: true, force: true }));
    const raw = { width: 3, height: 2, channels: 1 };
    const pixels = Buffer.from([10, 20, 30, 40, 50, 60]);

    for (const [orientation, expected] of [
        [1, { flip: [40, 50, 60, 10, 20, 30], flip_horizontal: [30, 20, 10, 60, 50, 40] }],
        [2, { flip: [60, 50, 40, 30, 20, 10], flip_horizontal: [10, 20, 30, 40, 50, 60] }],
        [4, { flip: [10, 20, 30, 40, 50, 60], flip_horizontal: [60, 50, 40, 30, 20, 10] }]
    ]) {
        const input = path.join(outDir, `input-${orientation}.png`);
        await sharp(pixels, { raw }).png().withMetadata({ orientation }).toFile(input);
        assert.equal((await sharp(input).metadata()).orientation, orientation);

        for (const [task, expectedPixels] of Object.entries(expected)) {
            const filename = `job-${task}.png`;
            const results = await runTask(task, input, 'png', outDir, {}, { prefix: 'job' });
            assert.deepEqual(results, [{ filename, label: task, extension: 'png' }]);

            const { data, info } = await sharp(path.join(outDir, filename))
                .greyscale().raw().toBuffer({ resolveWithObject: true });
            assert.deepEqual([info.width, info.height], [raw.width, raw.height]);
            assert.deepEqual([...data], expectedPixels, `${task} with EXIF orientation ${orientation}`);
        }
    }
});

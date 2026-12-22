import sharp from 'sharp';
import path from 'path';
import fs from 'fs-extra';
import { parseRegions, boundingBox, maskSvg, fillSvg, safeColor } from './rois.mjs';

const SUPPORTED_TASKS = ['resize', 'fit', 'flip', 'flip_horizontal', 'rotate', 'blur', 'convert', 'thumbnail', 'extract_rois', 'erase_rois', 'erase_outside_rois', 'grayscale_rois', 'grayscale_outside_rois'];
// Takes two inputs (osd.json + the image it was detected from), so it is run with runOsdRotate().
const OSD_ROTATE_TASK = 'OSD_rotate';

const FORMAT_MAP = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', tiff: 'tiff', tif: 'tiff', svg: 'png' };
const EXTENSION_MAP = { jpeg: 'jpg', png: 'png', webp: 'webp', tiff: 'tiff' };

function normalizeFormat(fmt) {
    return FORMAT_MAP[String(fmt || '').toLowerCase()] || null;
}

// large TIFF/SVG support mirrors the previous in-process sharp-thumbnailer adapter
function openImage(inputPath, { autoOrient = true } = {}) {
    let pipeline = sharp(inputPath, {
        limitInputPixels: false,
        sequentialRead: true,
        density: 150 // for SVG rasterization
    });
    if (autoOrient) pipeline = pipeline.rotate(); // auto-orient from EXIF
    return pipeline;
}

async function writeOutput(pipeline, format, outPath, quality) {
    if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: quality || 80 });
    else if (format === 'png') pipeline = pipeline.png();
    else if (format === 'webp') pipeline = pipeline.webp({ quality: quality || 80 });
    else if (format === 'tiff') pipeline = pipeline.tiff();
    await pipeline.toFile(outPath);
}

// `prefix` gives each output filename a unique namespace. Required in disk mode, where
// outDir is a shared scratch directory (MessyDesk's data/projects/tmp); harmless in API
// mode, where outDir is already a per-request uuid directory.
// `sourcePath`/`sourceExt` are the image a JSON input was derived from (message.file.source),
// needed by the ROI tasks, which run on a roi.json / polygons.json file.
export async function runTask(task, inputPath, inputExt, outDir, params = {}, { prefix = '', sourcePath = null, sourceExt = null } = {}) {
    if (!SUPPORTED_TASKS.includes(task)) {
        throw new Error(`Unsupported task: ${task}`);
    }

    const inFormat = normalizeFormat(inputExt) || 'jpeg';
    const results = [];
    const ns = prefix ? `${prefix}-` : '';

    switch (task) {
        case 'resize': {
            const width = Number(params.width) || 400;
            const format = normalizeFormat(params.type) || inFormat;
            const outPath = path.join(outDir, `${ns}resize.${EXTENSION_MAP[format]}`);
            await writeOutput(
                openImage(inputPath).resize({ width, withoutEnlargement: true }),
                format, outPath, Number(params.quality)
            );
            results.push({ filename: path.basename(outPath), label: 'resize', extension: EXTENSION_MAP[format] });
            break;
        }

        case 'fit': {
            const width = Number(params.width) || 200;
            const height = Number(params.height) || 200;
            const format = normalizeFormat(params.type) || inFormat;
            const outPath = path.join(outDir, `${ns}fit.${EXTENSION_MAP[format]}`);
            await writeOutput(
                openImage(inputPath).resize(width, height, { fit: 'inside', withoutEnlargement: true }),
                format, outPath, Number(params.quality)
            );
            results.push({ filename: path.basename(outPath), label: 'fit', extension: EXTENSION_MAP[format] });
            break;
        }

        case 'flip':
        case 'flip_horizontal': {
            const outPath = path.join(outDir, `${ns}${task}.${EXTENSION_MAP[inFormat]}`);
            // Apply EXIF orientation first so its mirroring cannot swallow the requested flip.
            const { load } = await openOriented(inputPath);
            const pipeline = load();
            await writeOutput(task === 'flip' ? pipeline.flip() : pipeline.flop(), inFormat, outPath);
            results.push({ filename: path.basename(outPath), label: task, extension: EXTENSION_MAP[inFormat] });
            break;
        }

        case 'rotate': {
            const angle = Number(params.rotate) || 90;
            const outPath = path.join(outDir, `${ns}rotate.${EXTENSION_MAP[inFormat]}`);
            // explicit angle replaces EXIF auto-orientation
            await writeOutput(openImage(inputPath, { autoOrient: false }).rotate(angle), inFormat, outPath);
            results.push({ filename: path.basename(outPath), label: 'rotate', extension: EXTENSION_MAP[inFormat] });
            break;
        }

        case 'blur': {
            const pipeline = openImage(inputPath);
            let sigma;
            if (params.amount !== undefined) {
                // scale sigma to image size so the same percentage looks similarly blurred regardless of resolution
                const amount = Math.min(100, Math.max(0, Number(params.amount) || 0));
                const { width, height } = await pipeline.metadata();
                const minDim = Math.min(width || 0, height || 0) || 1000;
                sigma = Math.min(1000, Math.max(0.3, (amount / 100) * minDim * 0.05));
            } else {
                sigma = Number(params.sigma) || 2;
            }
            const outPath = path.join(outDir, `${ns}blur.${EXTENSION_MAP[inFormat]}`);
            await writeOutput(pipeline.blur(sigma), inFormat, outPath);
            results.push({ filename: path.basename(outPath), label: 'blur', extension: EXTENSION_MAP[inFormat] });
            break;
        }

        case 'convert': {
            const format = normalizeFormat(params.type) || 'jpeg';
            const outPath = path.join(outDir, `${ns}convert.${EXTENSION_MAP[format]}`);
            await writeOutput(openImage(inputPath), format, outPath, Number(params.quality));
            results.push({ filename: path.basename(outPath), label: 'convert', extension: EXTENSION_MAP[format] });
            break;
        }

        case 'thumbnail': {
            // dual output: preview (default 800px) + fixed 200px thumbnail
            // labels 'preview'/'thumbnail' match MessyDesk's resolveThumbnailFilename() convention
            const previewWidth = Number(params.width) || 800;
            const previewPath = path.join(outDir, `${ns}preview.jpg`);
            await writeOutput(
                openImage(inputPath).resize({ width: previewWidth, withoutEnlargement: true }),
                'jpeg', previewPath, 80
            );
            results.push({ filename: path.basename(previewPath), label: 'preview', extension: 'jpg' });

            const thumbPath = path.join(outDir, `${ns}thumbnail.jpg`);
            await writeOutput(
                openImage(inputPath).resize({ width: 200, withoutEnlargement: true }),
                'jpeg', thumbPath, 80
            );
            results.push({ filename: path.basename(thumbPath), label: 'thumbnail', extension: 'jpg', thumb_name: 'thumbnail.jpg' });
            break;
        }

        case 'extract_rois': {
            if (!sourcePath) throw new Error('extract_rois needs the source image (message.file.source)');
            const regionsJson = await fs.readJSON(inputPath);
            const { load, width, height } = await openOriented(sourcePath);
            const regions = parseRegions(regionsJson, width, height, { which: params.layer });
            if (!regions.some(r => boundingBox(r, width, height))) { results.noRois = true; break; }
            // mask: 'white' (default) fills outside a polygon/circle with white, 'transparent' keeps
            // it as alpha (always PNG), 'none' keeps the plain bounding box.
            const mask = ['transparent', 'none'].includes(params.mask) ? params.mask : 'white';
            const format = mask === 'transparent'
                ? 'png'
                : normalizeFormat(params.type) || normalizeFormat(sourceExt || path.extname(sourcePath).slice(1)) || 'jpeg';

            for (const [i, region] of regions.entries()) {
                const box = boundingBox(region, width, height);
                if (!box) continue;
                const safeLabel = String(region.label).replace(/[^\w.-]+/g, '_').slice(0, 60);
                const outPath = path.join(outDir, `${ns}${String(i + 1).padStart(3, '0')}-${safeLabel}.${EXTENSION_MAP[format]}`);
                let pipeline = load().extract(box);
                if (region.kind !== 'rect' && mask !== 'none') {
                    pipeline = pipeline.ensureAlpha().composite([{ input: maskSvg(region, box), blend: 'dest-in' }]);
                    // flatten runs before composite inside one pipeline, so whiten in a second pass
                    if (mask === 'white') pipeline = sharp(await pipeline.png().toBuffer()).flatten({ background: '#ffffff' });
                }
                await writeOutput(pipeline, format, outPath, Number(params.quality));
                results.push({ filename: path.basename(outPath), label: String(region.label), extension: EXTENSION_MAP[format] });
            }
            break;
        }

        case 'erase_rois':
        case 'erase_outside_rois':
        case 'grayscale_rois':
        case 'grayscale_outside_rois': {
            // one output: the whole image, with the regions (or everything outside them) painted over
            // in `color` or turned to grayscale
            if (!sourcePath) throw new Error(`${task} needs the source image (message.file.source)`);
            const regionsJson = await fs.readJSON(inputPath);
            const { load, width, height } = await openOriented(sourcePath);
            const regions = parseRegions(regionsJson, width, height, { which: params.layer })
                .filter(r => boundingBox(r, width, height));
            if (!regions.length) { results.noRois = true; break; }
            const format = normalizeFormat(params.type)
                || normalizeFormat(sourceExt || path.extname(sourcePath).slice(1)) || 'jpeg';
            const label = task.startsWith('erase') ? 'erased' : 'grayscale';
            const outPath = path.join(outDir, `${ns}${label}.${EXTENSION_MAP[format]}`);
            const outside = task.endsWith('_outside_rois');
            const mask = fillSvg(regions, width, height, '#fff');
            // dest-in keeps what is inside the regions, dest-out what is outside them
            const blend = outside ? 'dest-out' : 'dest-in';
            let pipeline;

            if (label === 'erased') {
                const color = safeColor(params.color);
                if (!outside) {
                    pipeline = regions.length ? load().composite([{ input: fillSvg(regions, width, height, color) }]) : load();
                } else {
                    // keep the inside of the regions, flatten the transparent rest to `color` in a second pass
                    const kept = await load().ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
                    pipeline = sharp(kept).flatten({ background: color });
                }
            } else {
                const gray = await load().grayscale().toColourspace('srgb').ensureAlpha()
                    .composite([{ input: mask, blend }]).png().toBuffer();
                pipeline = load().composite([{ input: gray }]);
            }
            await writeOutput(pipeline, format, outPath, Number(params.quality));
            results.push({ filename: path.basename(outPath), label, extension: EXTENSION_MAP[format] });
            break;
        }
    }

    // `results.noRois`: the ROI file holds no regions, the caller decides what to output (params.no_rois)
    return results;
}

// Operations that depend on the displayed axes run after EXIF orientation. Only an image that
// needs reorienting is decoded up front; others are read straight from the file.
async function openOriented(imagePath) {
    const meta = await sharp(imagePath, { limitInputPixels: false }).metadata();
    if ((meta.orientation || 1) <= 1) {
        return { load: () => openImage(imagePath, { autoOrient: false }), width: meta.width, height: meta.height };
    }
    const { data, info } = await openImage(imagePath).raw().toBuffer({ resolveWithObject: true });
    const raw = { width: info.width, height: info.height, channels: info.channels };
    return { load: () => sharp(data, { raw }), width: info.width, height: info.height };
}

// Angle (0, 90, 180, 270; clockwise) that tesseract's orientation detection says is needed to
// make the page upright: the `rotate` field of osd.json.
export async function readOsdAngle(osdPath) {
    let osd;
    try {
        osd = JSON.parse(await fs.readFile(osdPath, 'utf-8'));
    } catch (e) {
        throw new Error(`Invalid osd.json: ${e.message}`);
    }
    const angle = Number(osd?.rotate);
    if (!Number.isFinite(angle) || angle % 90 !== 0) {
        throw new Error(`osd.json has no usable rotate value: ${osd?.rotate}`);
    }
    return ((angle % 360) + 360) % 360;
}

// Rotates the source image by the angle in osd.json. Returns { angle, results }; when no
// rotation is needed `results` is empty and the caller links to the original image instead.
export async function runOsdRotate(osdPath, imagePath, imageExt, outDir, opts = {}) {
    const angle = await readOsdAngle(osdPath);
    if (angle === 0) return { angle, results: [] };
    const results = await runTask('rotate', imagePath, imageExt, outDir, { rotate: angle }, opts);
    return { angle, results };
}

export const ROI_TASKS = ['extract_rois', 'erase_rois', 'erase_outside_rois', 'grayscale_rois', 'grayscale_outside_rois'];

export { SUPPORTED_TASKS, OSD_ROTATE_TASK };

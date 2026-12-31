'use strict';

const MAX_IMAGE_WIDTH = 12_000;
const MAX_IMAGE_HEIGHT = 12_000;
const MAX_IMAGE_PIXELS = 32_000_000;
const MAX_ANIMATION_FRAMES = 120;
const MAX_ANIMATION_DECODED_PIXELS = 64_000_000;

function jpegDimensions(buffer) {
    let offset = 2;
    const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    while (offset + 4 <= buffer.length) {
        if (buffer[offset] !== 0xff) { offset += 1; continue; }
        while (buffer[offset] === 0xff) offset += 1;
        const marker = buffer[offset++];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (marker === 0xd9 || marker === 0xda || offset + 2 > buffer.length) break;
        const segmentLength = buffer.readUInt16BE(offset);
        if (segmentLength < 2 || offset + segmentLength > buffer.length) return null;
        if (frameMarkers.has(marker)) {
            if (segmentLength < 7) return null;
            return { width: buffer.readUInt16BE(offset + 5), height: buffer.readUInt16BE(offset + 3) };
        }
        offset += segmentLength;
    }
    return null;
}

function readImageDimensions(buffer) {
    if (!Buffer.isBuffer(buffer)) return null;
    if (buffer.length >= 24 &&
        buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) &&
        buffer.toString('ascii', 12, 16) === 'IHDR') {
        return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (buffer.length >= 10 &&
        (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a')) {
        return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    if (buffer.length >= 30 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP') {
        const chunk = buffer.toString('ascii', 12, 16);
        if (chunk === 'VP8X') {
            return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
        }
        if (chunk === 'VP8L' && buffer[20] === 0x2f) {
            const b1 = buffer[21], b2 = buffer[22], b3 = buffer[23], b4 = buffer[24];
            return {
                width: 1 + (((b2 & 0x3f) << 8) | b1),
                height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6))
            };
        }
        if (chunk === 'VP8 ' && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
            return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
        }
    }
    if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) return jpegDimensions(buffer);
    return null;
}

function skipGifSubBlocks(buffer, offset) {
    while (offset < buffer.length) {
        const size = buffer[offset++];
        if (size === 0) return offset;
        if (offset + size > buffer.length) return null;
        offset += size;
    }
    return null;
}

function isSafeGifAnimation(buffer, dimensions) {
    if (buffer.length < 14) return false;
    let offset = 13;
    const screenPacked = buffer[10];
    if (screenPacked & 0x80) offset += 3 * (2 ** ((screenPacked & 0x07) + 1));
    if (offset > buffer.length) return false;

    let frames = 0;
    const canvasPixels = dimensions.width * dimensions.height;
    let decodedPixels = 0;
    while (offset < buffer.length) {
        const marker = buffer[offset++];
        if (marker === 0x3b) return frames > 0;
        if (marker === 0x21) {
            if (offset >= buffer.length) return false;
            offset += 1; // Extension label; extension data is a sequence of sub-blocks.
            const next = skipGifSubBlocks(buffer, offset);
            if (next === null) return false;
            offset = next;
            continue;
        }
        if (marker !== 0x2c || offset + 9 > buffer.length) return false;

        const left = buffer.readUInt16LE(offset);
        const top = buffer.readUInt16LE(offset + 2);
        const width = buffer.readUInt16LE(offset + 4);
        const height = buffer.readUInt16LE(offset + 6);
        const packed = buffer[offset + 8];
        offset += 9;
        if (!width || !height || left + width > dimensions.width || top + height > dimensions.height) return false;
        if (packed & 0x80) offset += 3 * (2 ** ((packed & 0x07) + 1));
        if (offset >= buffer.length) return false;
        offset += 1; // LZW minimum code size.
        const next = skipGifSubBlocks(buffer, offset);
        if (next === null) return false;
        offset = next;

        frames += 1;
        decodedPixels += canvasPixels;
        if (frames > MAX_ANIMATION_FRAMES || decodedPixels > MAX_ANIMATION_DECODED_PIXELS) return false;
    }
    return false;
}

function isSafeAnimatedWebp(buffer, dimensions) {
    if (buffer.length < 30 || (buffer[20] & 0x02) === 0) return true;
    const riffEnd = buffer.readUInt32LE(4) + 8;
    if (riffEnd > buffer.length || riffEnd < 12) return false;

    let offset = 12;
    let animationChunks = 0;
    let frames = 0;
    const canvasPixels = dimensions.width * dimensions.height;
    let decodedPixels = 0;
    while (offset + 8 <= riffEnd) {
        const type = buffer.toString('ascii', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        const payload = offset + 8;
        const end = payload + size;
        if (end > riffEnd) return false;

        if (type === 'ANIM') animationChunks += 1;
        if (type === 'ANMF') {
            if (size < 16) return false;
            const x = buffer.readUIntLE(payload, 3) * 2;
            const y = buffer.readUIntLE(payload + 3, 3) * 2;
            const width = buffer.readUIntLE(payload + 6, 3) + 1;
            const height = buffer.readUIntLE(payload + 9, 3) + 1;
            if (x + width > dimensions.width || y + height > dimensions.height) return false;
            frames += 1;
            decodedPixels += canvasPixels;
            if (frames > MAX_ANIMATION_FRAMES || decodedPixels > MAX_ANIMATION_DECODED_PIXELS) return false;
        }

        offset = end + (size & 1);
    }
    return offset === riffEnd && animationChunks === 1 && frames > 0;
}

function isSafeImageBuffer(buffer) {
    const dimensions = readImageDimensions(buffer);
    if (!dimensions || !Number.isInteger(dimensions.width) || !Number.isInteger(dimensions.height)) return false;
    const { width, height } = dimensions;
    if (width <= 0 || height <= 0 || width > MAX_IMAGE_WIDTH || height > MAX_IMAGE_HEIGHT ||
        width * height > MAX_IMAGE_PIXELS) return false;

    if (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a') {
        return isSafeGifAnimation(buffer, dimensions);
    }
    if (buffer.toString('ascii', 8, 12) === 'WEBP' && buffer.toString('ascii', 12, 16) === 'VP8X') {
        return isSafeAnimatedWebp(buffer, dimensions);
    }
    return true;
}

module.exports = {
    MAX_IMAGE_WIDTH,
    MAX_IMAGE_HEIGHT,
    MAX_IMAGE_PIXELS,
    MAX_ANIMATION_FRAMES,
    MAX_ANIMATION_DECODED_PIXELS,
    readImageDimensions,
    isSafeImageBuffer
};

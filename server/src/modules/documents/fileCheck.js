/**
 * Decides the real file type from its first bytes (magic numbers).
 * The browser-supplied Content-Type is never trusted on its own.
 */
const ALLOWED = {
  'application/pdf': { ext: 'pdf', magic: (b) => b.subarray(0, 4).toString('ascii') === '%PDF' },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
};

const MAX_BYTES = 10 * 1024 * 1024;

/** Returns the verified mime type, or null if the bytes do not match an allowed type. */
function detectType(buffer) {
  for (const [mime, spec] of Object.entries(ALLOWED)) {
    if (spec.magic(buffer)) return mime;
  }
  return null;
}

module.exports = { detectType, MAX_BYTES, ALLOWED };

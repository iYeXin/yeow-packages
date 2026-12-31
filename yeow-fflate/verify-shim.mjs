// Local verify shim for yeow-api: emulate Gzip raw semantics + UTF-8 tools via node:zlib/Buffer.
// Used by `npm run verify` via esbuild --alias:yeow-api=./verify-shim.mjs
import { deflateRawSync, inflateRawSync, deflateSync, inflateSync, deflateRaw, inflateRaw, deflate, inflate } from 'node:zlib';

/** UTF-8 字符串 → 字节（模拟 yeow-api stringToBytesSync，Java 侧 encode.utf8）。 */
export const stringToBytesSync = (text) => new Uint8Array(Buffer.from(text, 'utf8'));
/** 字节 → UTF-8 字符串（模拟 yeow-api bytesToStringSync，Java 侧 decode.utf8）。 */
export const bytesToStringSync = (bytes) => Buffer.from(bytes).toString('utf8');

const compressRaw = (data, options) => new Promise((resolve, reject) => {
  deflateRaw(data, { level: options.level ?? 6 }, (err, buf) => err ? reject(err) : resolve(buf));
});
const compressWrapped = (data, options) => new Promise((resolve, reject) => {
  deflate(data, { level: options.level ?? 6 }, (err, buf) => err ? reject(err) : resolve(buf));
});
const decompressRaw = (data) => new Promise((resolve, reject) => {
  inflateRaw(data, (err, buf) => err ? reject(err) : resolve(buf));
});
const decompressWrapped = (data) => new Promise((resolve, reject) => {
  inflate(data, (err, buf) => err ? reject(err) : resolve(buf));
});

export const Gzip = {
  compressSync(data, options = {}) {
    return options.raw === true
      ? deflateRawSync(data, { level: options.level ?? 6 })
      : deflateSync(data, { level: options.level ?? 6 });
  },
  decompressSync(data, options = {}) {
    return options.raw === true
      ? inflateRawSync(data)
      : inflateSync(data);
  },
  compress(data, options = {}) {
    return options.raw === true
      ? compressRaw(data, options)
      : compressWrapped(data, options);
  },
  decompress(data, options = {}) {
    return options.raw === true
      ? decompressRaw(data)
      : decompressWrapped(data);
  },
};

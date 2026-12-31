// yeow-fflate：codec 后端配置。
//
// core.ts 只提供最底层的 raw-DEFLATE 注册原语（setAsyncDeflater 等，不对外导出）。
// 本文件把异步 codec 与 UTF-8 注入点收敛为一个 CodecConfig，并提供两个内置后端：
//   useYeowCodecs()   → yeow-api 的异步 Gzip（raw deflate）+ UTF-8
//   useNativeCodecs() → fflate 原生纯 JS 实现（清除全部注入）
import { Gzip as YeowGzip } from 'yeow-api';
import {
  setAsyncDeflater, setAsyncInflater, setStrToU8, setStrFromU8,
} from './core';
import type {
  AsyncDeflater, AsyncInflater, FlateError,
} from './core';

/**
 * Codec backend configuration.
 *
 * Deflate/inflate functions operate on **raw DEFLATE streams** (no gzip/zlib
 * wrapper): gzip/zlib headers, footers and ZIP containers are always assembled
 * by this library. UTF-8 functions are used by `strToU8` / `strFromU8` and by
 * ZIP file names/comments (the `latin1` fast path always stays native).
 *
 * This package is async-only: sync compression APIs are not part of its public
 * surface. Any omitted field falls back to the native fflate implementation.
 * Pass `null` to `configureCodecs` to clear every field at once.
 */
export interface CodecConfig {
  /** Asynchronous raw-DEFLATE compressor (used by all compression APIs). */
  deflateAsync?: AsyncDeflater;
  /** Asynchronous raw-DEFLATE decompressor (used by all decompression APIs). */
  inflateAsync?: AsyncInflater;
  /** UTF-8 string → bytes. */
  encodeUTF8?: (str: string) => Uint8Array;
  /** UTF-8 bytes → string. */
  decodeUTF8?: (bytes: Uint8Array) => string;
}

/**
 * Applies a codec configuration. Omitted fields fall back to the native
 * implementation; pass `null` to clear all injections.
 */
export function configureCodecs(config: CodecConfig | null): void {
  setAsyncDeflater(config?.deflateAsync ?? null);
  setAsyncInflater(config?.inflateAsync ?? null);
  setStrToU8(config?.encodeUTF8 ?? null);
  setStrFromU8(config?.decodeUTF8 ?? null);
}

// 运行时保证全局 TextEncoder/TextDecoder（utf-8，同步；小载荷 JS 直转、超阈值走 util）——
// 同步 UTF-8 编解码直接用它们（性能最好，无额外往返）。
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

/**
 * Selects the Yeow backend: DEFLATE is executed asynchronously by yeow-api's
 * Java-side zlib (`Gzip.compress/decompress` with `raw: true`), UTF-8 by the
 * runtime's global `TextEncoder` / `TextDecoder`. This is the package default.
 */
export function useYeowCodecs(): void {
  configureCodecs({
    deflateAsync: (data, opts) => YeowGzip.compress(data, { raw: true, level: opts.level ?? 6 }),
    inflateAsync: (data) => YeowGzip.decompress(data, { raw: true }),
    encodeUTF8: (str) => utf8Encoder.encode(str),
    decodeUTF8: (bytes) => utf8Decoder.decode(bytes),
  });
}

/**
 * Selects the native fflate backend (pure JS DEFLATE + built-in UTF-8).
 * Equivalent to `configureCodecs(null)`.
 */
export function useNativeCodecs(): void {
  configureCodecs(null);
}

/**
 * Normalizes a backend error to a `FlateError`. Bridge errors keep their
 * message/stack and get `code = 90` (fflate's built-in codes are 1-7).
 * @internal
 */
export function toFlateError(e: unknown): FlateError {
  const err = (e instanceof Error ? e : new Error(String(e))) as FlateError;
  if (typeof err.code != 'number') err.code = 90;
  return err;
}

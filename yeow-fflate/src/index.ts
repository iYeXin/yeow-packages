// yeow-fflate：fflate 的 Yeow 桥接版。
//
// 模块划分：
// - core.ts       fflate 原生纯 JS 核心（DEFLATE/GZIP/ZLIB/ZIP/CRC/内置 UTF-8）
//                 与底层 codec 注册原语（不对外导出）。
// - backends.ts   统一 CodecConfig：configureCodecs / useYeowCodecs / useNativeCodecs。
// - async.ts      Promise-first 异步 API + Zip/ZipReader（增量构建、list/stat/单文件读取）。
// - index.ts      公共入口：显式导出公共 API，默认启用 Yeow 后端。
//
// 默认行为：模块加载即 useYeowCodecs() —— DEFLATE 与 UTF-8 走 yeow-api 的
// Java 侧实现；调用 useNativeCodecs() 可切回纯 JS。
import { useYeowCodecs } from './backends';

useYeowCodecs();

// ── codec 后端配置 ───────────────────────────────────────────────
export { configureCodecs, useYeowCodecs, useNativeCodecs } from './backends';
export type { CodecConfig } from './backends';
export type { AsyncDeflater, AsyncInflater } from './core';

// ── 同步工具（纯文本/字节转换，不含压缩与 I/O）────────────────────
export { strToU8, strFromU8 } from './core';

// ── 异步 API（Promise-first，兼容回调）与异步 Zip 构建器 ────────
export {
  deflate, inflate,
  gzip, gunzip,
  zlib, unzlib,
  decompress,
  zip, unzip,
  Zip, ZipReader,
} from './async';
export { compress } from './async';
export type { ZipEncoding, ZipReadOptions, ZipEntry } from './async';

// ── 类型 ─────────────────────────────────────────────────────────
export type {
  FlateError,
  DeflateOptions, InflateOptions,
  GzipOptions, GunzipOptions,
  ZlibOptions, UnzlibOptions,
  ZipAttributes, ZipOptions, UnzipOptions,
  AsyncDeflateOptions, AsyncInflateOptions,
  AsyncGzipOptions, AsyncGunzipOptions,
  AsyncZlibOptions, AsyncUnzlibOptions,
  AsyncZipOptions, AsyncUnzipOptions,
  Zippable, AsyncZippable,
  ZippableFile, AsyncZippableFile,
  Unzipped,
  FlateCallback, UnzipCallback,
} from './core';
export { FlateErrorCode } from './core';

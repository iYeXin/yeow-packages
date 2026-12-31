// yeow-fflate：异步 API 层。
//
// 全部异步函数为 Promise-first（`await zip(...)`），同时保留 fflate 风格的
// 回调兼容：`fn(data, cb)` / `fn(data, opts, cb)`。回调模式返回 `void` ——
// 本库没有 Worker，不存在可终止的底层任务（fflate 的 AsyncTerminable 已移除）。
//
// 内部实现先尝试注入的异步 codec（默认 Yeow Java 侧 zlib，不阻塞 JS 线程），
// 未注入 / 需要 dictionary 时回退到同步 codec（原生或注入的同步实现）。
import {
  deflateSync, inflateSync, gzipSync, gunzipSync, zlibSync, unzlibSync, strToU8, strFromU8,
  err, slc, b2, b4, wbytes, gzh, gzhl, gzs, zlh, zls, crc, adler, fltn, mrg, wzh, exfl, wzf, zh, slzh,
  getAsyncDeflater, getAsyncInflater,
} from './core';
import type {
  FlateError, FlateCallback, UnzipCallback,
  AsyncDeflateOptions, AsyncInflateOptions, AsyncGzipOptions, AsyncGunzipOptions,
  AsyncZlibOptions, AsyncUnzlibOptions, AsyncZipOptions, AsyncUnzipOptions,
  AsyncZippable, Unzipped, FlatZippable, AsyncZipDat, ZipDat, ZipOptions,
} from './core';
import { toFlateError } from './backends';

const u8 = Uint8Array;

type DataCallback<T> = (err: FlateError | null, data: T) => void;

/** 归一化 (opts, cb) 双形态参数：cb 直接作为第二参数时同样可用。 */
function splitArgs<O, T>(opts: O | DataCallback<T> | undefined, cb?: DataCallback<T>): [O, DataCallback<T> | undefined] {
  if (typeof opts == 'function') return [{} as O, opts as DataCallback<T>];
  return [(opts || {}) as O, cb];
}

/** Promise / 回调双形态收尾：有 cb 时不返回 Promise；错误统一转 FlateError。 */
function settle<T>(p: Promise<T>, cb?: DataCallback<T>): Promise<T> | void {
  if (!cb) return p;
  p.then(d => cb(null, d), e => cb(toFlateError(e), null as unknown as T));
}

// ── raw DEFLATE ──────────────────────────────────────────────────

const deflateP = (data: Uint8Array, o: AsyncDeflateOptions): Promise<Uint8Array> => {
  const ad = getAsyncDeflater();
  if (!o.dictionary && ad) {
    // 注入的异步压缩器（默认 Yeow Java 侧 zlib，ioExecutor 执行）
    return ad(data, o).catch((e: unknown) => { throw toFlateError(e); });
  }
  // 回退：同一线程同步执行（原生或注入的同步压缩器；dictionary 仅原生支持）
  try { return Promise.resolve(deflateSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

const inflateP = (data: Uint8Array, o: AsyncInflateOptions): Promise<Uint8Array> => {
  const ai = getAsyncInflater();
  if (!o.dictionary && ai) {
    return ai(data, o).catch((e: unknown) => { throw toFlateError(e); });
  }
  try { return Promise.resolve(inflateSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

// ── gzip / zlib（头尾由本库拼装，注入函数只处理 raw DEFLATE）────

const gzipP = (data: Uint8Array, o: AsyncGzipOptions): Promise<Uint8Array> => {
  const ad = getAsyncDeflater();
  if (!o.dictionary && ad) {
    const hl = gzhl(o), l = data.length;
    const cc = crc(); cc.p(data);
    const gz = new u8(hl);
    gzh(gz, o);
    return ad(data, o).then(d => {
      const res = new u8(hl + d.length + 8);
      res.set(gz, 0), res.set(d, hl);
      wbytes(res, res.length - 8, cc.d()), wbytes(res, res.length - 4, l);
      return res;
    }).catch((e: unknown) => { throw toFlateError(e); });
  }
  try { return Promise.resolve(gzipSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

const gunzipP = (data: Uint8Array, o: AsyncGunzipOptions): Promise<Uint8Array> => {
  const ai = getAsyncInflater();
  if (!o.dictionary && ai) {
    try {
      const st = gzs(data);
      if (st + 8 > data.length) err(6, 'invalid gzip data');
      return ai(data.subarray(st, -8), o).catch((e: unknown) => { throw toFlateError(e); });
    } catch (e) { return Promise.reject(toFlateError(e)); }
  }
  try { return Promise.resolve(gunzipSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

const zlibP = (data: Uint8Array, o: AsyncZlibOptions): Promise<Uint8Array> => {
  const ad = getAsyncDeflater();
  if (!o.dictionary && ad) {
    const a = adler(); a.p(data);
    const z = new u8(2);
    zlh(z, o);
    return ad(data, o).then(d => {
      const res = new u8(2 + d.length + 4);
      res.set(z, 0), res.set(d, 2);
      wbytes(res, res.length - 4, a.d());
      return res;
    }).catch((e: unknown) => { throw toFlateError(e); });
  }
  try { return Promise.resolve(zlibSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

const unzlibP = (data: Uint8Array, o: AsyncUnzlibOptions): Promise<Uint8Array> => {
  const ai = getAsyncInflater();
  if (!o.dictionary && ai) {
    try {
      const st = zls(data, undefined);
      return ai(data.subarray(st, -4), o).catch((e: unknown) => { throw toFlateError(e); });
    } catch (e) { return Promise.reject(toFlateError(e)); }
  }
  try { return Promise.resolve(unzlibSync(data, o)); }
  catch (e) { return Promise.reject(toFlateError(e)); }
};

const decompressP = (data: Uint8Array, o: AsyncInflateOptions): Promise<Uint8Array> => {
  return (data[0] == 31 && data[1] == 139 && data[2] == 8)
    ? gunzipP(data, o)
    : ((data[0] & 15) != 8 || (data[0] >> 4) > 7 || ((data[0] << 8 | data[1]) % 31))
      ? inflateP(data, o)
      : unzlibP(data, o);
};

// ── ZIP ──────────────────────────────────────────────────────────

const zipP = (data: AsyncZippable, o: AsyncZipOptions): Promise<Uint8Array> => new Promise((resolve, reject) => {
  const r: FlatZippable<true> = {};
  fltn(data, '', r, o);
  const k = Object.keys(r);
  let lft = k.length, off = 0, tot = 0;
  const slft = lft, files = new Array<AsyncZipDat>(lft);
  const cbf = () => {
    const out = new u8(tot + 22), oe = off, cdl = tot - off;
    tot = 0;
    for (let i = 0; i < slft; ++i) {
      const f = files[i];
      try {
        const l = f.c.length;
        wzh(out, tot, f, f.f, f.u, l);
        const badd = 30 + f.f.length + exfl(f.extra);
        const loc = tot + badd;
        out.set(f.c, loc);
        wzh(out, off, f, f.f, f.u, l, tot, f.m), off += 16 + badd + (f.m ? f.m.length : 0), tot = loc + l;
      } catch (e) { return reject(toFlateError(e)); }
    }
    wzf(out, off, files.length, cdl, oe);
    resolve(out);
  };
  if (!lft) cbf();
  for (let i = 0; i < slft; ++i) {
    const fn = k[i];
    const [file, p] = r[fn];
    const c = crc(), size = file.length;
    c.p(file);
    const f = strToU8(fn), s = f.length;
    const com = p.comment, m = com && strToU8(com), ms = m && m.length;
    const exl = exfl(p.extra);
    const compression = p.level == 0 ? 0 : 8;
    const cbl = (e: FlateError, d: Uint8Array) => {
      if (e) return reject(e);
      const l = d.length;
      files[i] = mrg(p, {
        size,
        crc: c.d(),
        c: d,
        f,
        m,
        u: s != fn.length || (m && (com.length != ms)),
        compression
      });
      off += 30 + s + exl + l;
      tot += 76 + 2 * (s + exl) + (ms || 0) + l;
      if (!--lft) cbf();
    };
    if (s > 65535) cbl(err(11, 0, 1), null);
    if (!compression) cbl(null, file);
    else deflate(file, p).then(d => cbl(null, d), e => cbl(toFlateError(e), null));
  }
});

const unzipP = (data: Uint8Array, o: AsyncUnzipOptions): Promise<Unzipped> => new Promise((resolve, reject) => {
  const files: Unzipped = {};
  let e = data.length - 22;
  for (; b4(data, e) != 0x6054B50; --e) {
    if (!e || data.length - e > 65558) return reject(err(13, 0, 1));
  }
  let lft = b2(data, e + 8);
  if (lft) {
    let c = lft;
    let o2 = b4(data, e + 16);
    let z = b4(data, e - 20) == 0x7064B50;
    if (z) {
      let ze = b4(data, e - 12);
      z = b4(data, ze) == 0x6064B50;
      if (z) {
        c = lft = b4(data, ze + 32);
        o2 = b4(data, ze + 48);
      }
    }
    const fltr = o && o.filter;
    for (let i = 0; i < c; ++i) {
      const [c, sc, su, fn, no, off] = zh(data, o2, z), b = slzh(data, off);
      o2 = no;
      const cbl = (e: FlateError, d: Uint8Array) => {
        if (e) return reject(e);
        if (d) files[fn] = d as unknown as Uint8Array<ArrayBuffer>;
        if (!--lft) resolve(files);
      };
      if (!fltr || fltr({
        name: fn,
        size: sc,
        originalSize: su,
        compression: c
      })) {
        if (!c) cbl(null, slc(data, b, b + sc))
        else if (c == 8) {
          const infl = data.subarray(b, b + sc);
          inflate(infl, { size: su }).then(d => cbl(null, d), e => cbl(toFlateError(e), null));
        } else cbl(err(14, 'unknown compression type ' + c, 1), null);
      } else cbl(null, null);
    }
  } else resolve({});
});

// ── 增量 ZIP 构建器 ─────────────────────────────────────────────

/**
 * Incremental ZIP archive builder.
 *
 * `add` compresses **asynchronously** and returns a `Promise` (using the
 * configured async deflater; falls back to the sync codec when none is
 * injected). Await it before the next add or finish. `finish` assembles the
 * archive synchronously from the entries compressed so far and throws if any
 * `add` is still in flight.
 */
export class Zip {
  private files: ZipDat[] = [];
  private pending = 0;

  /**
   * Asynchronously compresses and appends a file to the archive.
   * @param name The filename (use forward slashes for subdirectories)
   * @param data The file contents
   * @param opts Per-file compression options (level 0 = store)
   */
  async add(name: string, data: Uint8Array, opts?: ZipOptions): Promise<void> {
    if (!opts) opts = {};
    this.pending++;
    try {
      const compression = opts.level == 0 ? 0 : 8;
      const f = strToU8(name), s = f.length;
      const com = opts.comment, m = com && strToU8(com), ms = m && m.length;
      if (s > 65535) err(11);
      const c = crc(); c.p(data);
      const base = {
        size: data.length,
        crc: c.d(),
        f,
        m,
        u: s != name.length || (m && (com.length != ms)),
        o: 0,
        compression,
      };
      const commit = (d: Uint8Array) => { this.files.push(mrg(opts, { ...base, c: d })); };
      if (!compression) { commit(data); return; }
      const ad = getAsyncDeflater();
      if (!opts.dictionary && ad) {
        await ad(data, opts).then(commit);
        return;
      }
      // 回退：同一线程同步执行（原生或注入的同步压缩器；dictionary 仅原生支持）
      commit(deflateSync(data, opts));
    } catch (e) {
      throw toFlateError(e);
    } finally {
      this.pending--;
    }
  }

  /**
   * Builds the ZIP archive from the entries added so far.
   * @returns The generated ZIP archive
   * @throws If any `add()` is still in flight
   */
  finish(): Uint8Array {
    if (this.pending) throw new Error('zip: add() is still in flight — await it before finish()');
    const files = this.files;
    let o = 0, tot = 0;
    for (let i = 0; i < files.length; ++i) {
      const f = files[i];
      const l = f.c.length;
      o += 30 + f.f.length + exfl(f.extra) + l;
      tot += 76 + 2 * (f.f.length + exfl(f.extra)) + (f.m ? f.m.length : 0) + l;
    }
    const out = new u8(tot + 22), oe = o, cdl = tot - o;
    tot = 0;
    for (let i = 0; i < files.length; ++i) {
      const f = files[i];
      const l = f.c.length;
      wzh(out, tot, f, f.f, f.u, l);
      const badd = 30 + f.f.length + exfl(f.extra);
      const loc = tot + badd;
      out.set(f.c, loc);
      wzh(out, o, f, f.f, f.u, l, tot, f.m), o += 16 + badd + (f.m ? f.m.length : 0), tot = loc + l;
    }
    wzf(out, o, files.length, cdl, oe);
    return out;
  }
}

// ── 单文件读取 / 列表 / stat ─────────────────────────────────────

export type ZipEncoding = 'utf8' | 'base64';
export interface ZipReadOptions {
  encoding?: ZipEncoding;
}

/** ZIP 目录条目元数据（stat / list 返回）。 */
export interface ZipEntry {
  name: string;
  /** 压缩方式：0 = 存储，8 = DEFLATE。 */
  compression: number;
  /** 压缩后字节数。 */
  size: number;
  /** 解压后字节数。 */
  originalSize: number;
  /** CRC32（中央目录记录值）。 */
  crc?: number;
  /** 最后修改时间（epoch 毫秒；ZIP 记录为 0 时省略）。 */
  mtime?: number;
  /** 外部属性（与 ZipAttributes.attrs 同编码）。 */
  attrs?: number;
}

interface ZipEntryInternal extends ZipEntry {
  /** 本地数据起始偏移（已跳过 local header）。 */
  offset: number;
}

function zipEncoding(options?: ZipEncoding | ZipReadOptions): ZipEncoding | undefined {
  if (options == null) return undefined;
  const e = typeof options === 'string' ? options : options.encoding;
  if (e != null && e !== 'utf8' && e !== 'base64') {
    throw new Error('Unsupported encoding: ' + String(e));
  }
  return e;
}

// 纯 JS Base64 编码（QuickJS 无 btoa；不依赖 Buffer/TextEncoder）
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toB64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64_ALPHABET[n >> 18] + B64_ALPHABET[(n >> 12) & 63] + B64_ALPHABET[(n >> 6) & 63] + B64_ALPHABET[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += B64_ALPHABET[n >> 18] + B64_ALPHABET[(n >> 12) & 63] + '==';
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64_ALPHABET[n >> 18] + B64_ALPHABET[(n >> 12) & 63] + B64_ALPHABET[(n >> 6) & 63] + '=';
  }
  return out;
}

function zipDecode(bytes: Uint8Array, enc?: ZipEncoding): Uint8Array | string {
  if (enc === 'utf8') return strFromU8(bytes);
  if (enc === 'base64') return toB64(bytes);
  return bytes;
}

function dosMs(date: number, time: number): number | undefined {
  if (!date && !time) return undefined;
  // ZIP 的 DOS 时间是无时区信息的本地时间——用本地 Date 组件还原 epoch 毫秒
  return new Date(
    ((date >> 9) & 0x7f) + 1980,
    ((date >> 5) & 0x0f) - 1,
    date & 0x1f,
    (time >> 11) & 0x1f,
    (time >> 5) & 0x3f,
    (time & 0x1f) * 2,
  ).getTime();
}

/**
 * Random-access ZIP reader：构造时解析中央目录（不解压任何文件），
 * 之后可 `list()` / `stat(name)` 读取元数据，或 `read` 只解压目标文件。
 * 与 fs API 相同的编码语义：默认 `Uint8Array`，`'utf8'` / `'base64'` 返回字符串。
 */
export class ZipReader {
  private readonly data: Uint8Array;
  private readonly entries: ZipEntryInternal[] = [];
  private readonly byName = new Map<string, ZipEntryInternal>();

  constructor(data: Uint8Array) {
    this.data = data;
    let e = data.length - 22;
    for (; b4(data, e) != 0x6054B50; --e) {
      if (!e || data.length - e > 65558) err(13);
    }
    let count = b2(data, e + 8);
    if (!count) return;
    let o = b4(data, e + 16);
    let z = b4(data, e - 20) == 0x7064B50;
    if (z) {
      let ze = b4(data, e - 12);
      z = b4(data, ze) == 0x6064B50;
      if (z) {
        count = b4(data, ze + 32);
        o = b4(data, ze + 48);
      }
    }
    for (let i = 0; i < count; ++i) {
      const [compression, size, originalSize, name, next, localOffset] = zh(data, o, z);
      const entry: ZipEntryInternal = {
        name,
        compression,
        size,
        originalSize,
        crc: b4(data, o + 16),
        mtime: dosMs(b2(data, o + 14), b2(data, o + 12)),
        attrs: b4(data, o + 38),
        offset: slzh(data, localOffset),
      };
      this.entries.push(entry);
      this.byName.set(name, entry);
      o = next;
    }
  }

  private copy(e: ZipEntryInternal): ZipEntry {
    return {
      name: e.name,
      compression: e.compression,
      size: e.size,
      originalSize: e.originalSize,
      crc: e.crc,
      mtime: e.mtime,
      attrs: e.attrs,
    };
  }

  /** 全部条目的元数据（按中央目录顺序）。 */
  list(): ZipEntry[] {
    return this.entries.map(e => this.copy(e));
  }

  /** 单条目元数据；不存在返回 null。 */
  stat(name: string): ZipEntry | null {
    const e = this.byName.get(name);
    return e ? this.copy(e) : null;
  }

  /** 是否存在指定条目。 */
  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** 异步读取某条目的原始压缩数据（不执行解压）：DEFLATE 条目返回 raw deflate 流；存储条目返回原始字节。不存在返回 null。 */
  async readRaw(name: string): Promise<Uint8Array | null> {
    const e = this.byName.get(name);
    if (!e) return null;
    return this.data.slice(e.offset, e.offset + e.size);
  }

  /** 异步读取单个文件（默认走注入的异步解压器）；不存在返回 null。 */
  async read(name: string, options?: ZipEncoding | ZipReadOptions): Promise<Uint8Array | string | null> {
    const e = this.byName.get(name);
    if (!e) return null;
    const raw = this.data.subarray(e.offset, e.offset + e.size);
    let bytes: Uint8Array;
    if (!e.compression) {
      bytes = raw;
    } else if (e.compression === 8) {
      const ai = getAsyncInflater();
      if (ai) {
        try { bytes = await ai(raw, {}); }
        catch (ex) { throw toFlateError(ex); }
      } else {
        try { bytes = inflateSync(raw, { out: new u8(e.originalSize) }); }
        catch (ex) { throw toFlateError(ex); }
      }
    } else {
      throw err(14, 'unknown compression type ' + e.compression);
    }
    return zipDecode(bytes, zipEncoding(options));
  }
}

// ── 公开异步 API ─────────────────────────────────────────────────

/** Compresses data into a raw DEFLATE stream. */
export function deflate(data: Uint8Array, opts?: AsyncDeflateOptions): Promise<Uint8Array>;
export function deflate(data: Uint8Array, cb: FlateCallback): void;
export function deflate(data: Uint8Array, opts: AsyncDeflateOptions, cb: FlateCallback): void;
export function deflate(data: Uint8Array, opts?: AsyncDeflateOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncDeflateOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncDeflateOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(deflateP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Expands a raw DEFLATE stream. */
export function inflate(data: Uint8Array, opts?: AsyncInflateOptions): Promise<Uint8Array>;
export function inflate(data: Uint8Array, cb: FlateCallback): void;
export function inflate(data: Uint8Array, opts: AsyncInflateOptions, cb: FlateCallback): void;
export function inflate(data: Uint8Array, opts?: AsyncInflateOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncInflateOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncInflateOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(inflateP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Compresses data into a GZIP stream. */
export function gzip(data: Uint8Array, opts?: AsyncGzipOptions): Promise<Uint8Array>;
export function gzip(data: Uint8Array, cb: FlateCallback): void;
export function gzip(data: Uint8Array, opts: AsyncGzipOptions, cb: FlateCallback): void;
export function gzip(data: Uint8Array, opts?: AsyncGzipOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncGzipOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncGzipOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(gzipP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Expands GZIP data. */
export function gunzip(data: Uint8Array, opts?: AsyncGunzipOptions): Promise<Uint8Array>;
export function gunzip(data: Uint8Array, cb: FlateCallback): void;
export function gunzip(data: Uint8Array, opts: AsyncGunzipOptions, cb: FlateCallback): void;
export function gunzip(data: Uint8Array, opts?: AsyncGunzipOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncGunzipOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncGunzipOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(gunzipP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Compresses data into a Zlib stream. */
export function zlib(data: Uint8Array, opts?: AsyncZlibOptions): Promise<Uint8Array>;
export function zlib(data: Uint8Array, cb: FlateCallback): void;
export function zlib(data: Uint8Array, opts: AsyncZlibOptions, cb: FlateCallback): void;
export function zlib(data: Uint8Array, opts?: AsyncZlibOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncZlibOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncZlibOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(zlibP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Expands Zlib data. */
export function unzlib(data: Uint8Array, opts?: AsyncUnzlibOptions): Promise<Uint8Array>;
export function unzlib(data: Uint8Array, cb: FlateCallback): void;
export function unzlib(data: Uint8Array, opts: AsyncUnzlibOptions, cb: FlateCallback): void;
export function unzlib(data: Uint8Array, opts?: AsyncUnzlibOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncUnzlibOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncUnzlibOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(unzlibP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Expands GZIP, Zlib, or raw DEFLATE data, automatically detecting the format. */
export function decompress(data: Uint8Array, opts?: AsyncInflateOptions): Promise<Uint8Array>;
export function decompress(data: Uint8Array, cb: FlateCallback): void;
export function decompress(data: Uint8Array, opts: AsyncInflateOptions, cb: FlateCallback): void;
export function decompress(data: Uint8Array, opts?: AsyncInflateOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncInflateOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncInflateOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(decompressP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Creates a ZIP archive from a directory structure. */
export function zip(data: AsyncZippable, opts?: AsyncZipOptions): Promise<Uint8Array>;
export function zip(data: AsyncZippable, cb: FlateCallback): void;
export function zip(data: AsyncZippable, opts: AsyncZipOptions, cb: FlateCallback): void;
export function zip(data: AsyncZippable, opts?: AsyncZipOptions | FlateCallback, cb?: FlateCallback): Promise<Uint8Array> | void {
  const [o, c] = splitArgs<AsyncZipOptions, Uint8Array<ArrayBuffer>>(
    opts as AsyncZipOptions | DataCallback<Uint8Array<ArrayBuffer>> | undefined,
    cb as DataCallback<Uint8Array<ArrayBuffer>> | undefined);
  return settle(zipP(data, o) as Promise<Uint8Array<ArrayBuffer>>, c);
}

/** Expands a ZIP archive. */
export function unzip(data: Uint8Array, opts?: AsyncUnzipOptions): Promise<Unzipped>;
export function unzip(data: Uint8Array, cb: UnzipCallback): void;
export function unzip(data: Uint8Array, opts: AsyncUnzipOptions, cb: UnzipCallback): void;
export function unzip(data: Uint8Array, opts?: AsyncUnzipOptions | UnzipCallback, cb?: UnzipCallback): Promise<Unzipped> | void {
  const [o, c] = splitArgs<AsyncUnzipOptions, Unzipped>(
    opts as AsyncUnzipOptions | DataCallback<Unzipped> | undefined,
    cb as DataCallback<Unzipped> | undefined);
  return settle(unzipP(data, o), c);
}

/** fflate-compatible alias: `compress` = `gzip`. */
export { gzip as compress };

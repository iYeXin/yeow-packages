// yeow-fflate 桥接验证（构建：npx esbuild verify.mjs --bundle --format=esm --platform=node
// --outfile=.verify-out.mjs --loader:.ts=ts --alias:yeow-api=./verify-shim.mjs && node .verify-out.mjs）
// 本包为 async-only：所有压缩/解压/ZIP 操作均为 Promise。
// 1) deflate/inflate round-trip（默认 Yeow 异步后端）与 node:zlib 标准兼容
// 2) gzip/gunzip、zlib/unzlib、decompress 自动识别
// 3) zip/unzip async round-trip + CRC 校验
// 4) useNativeCodecs()：fflate 原生纯 JS
// 5) configureCodecs()：自定义异步 codec
// 6) Zip 增量构建（中文名/子目录/level 0 与 9）与 ZipReader（list/stat/read/readRaw）
// 7) 内置 UTF-8：strToU8 / strFromU8（中文、emoji、组合字符）
import {
  deflate, inflate, zip, unzip, gzip, gunzip, zlib, unzlib, decompress,
  configureCodecs, useYeowCodecs, useNativeCodecs,
  strToU8, strFromU8, Zip, ZipReader,
} from './src/index.ts';
import {
  inflateRawSync, deflateRawSync, gunzipSync as zlibGunzipSync, crc32,
  deflateRaw as zlibDeflateRaw, inflateRaw as zlibInflateRaw,
} from 'node:zlib';

let failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`PASS ${name}`);
  else { failed++; console.error(`FAIL ${name} ${extra}`); }
};

const text = 'Yeow fflate bridge 桥接验证 '.repeat(6000);
const big = strToU8(text);
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// 1) 默认 Yeow 后端：异步 deflate/inflate + 标准兼容
{
  const packed = await deflate(big, { level: 9 });
  check('deflate/inflate async roundtrip', eq(await inflate(packed), big));
  check('deflate output decodable by zlib inflateRawSync', eq(inflateRawSync(packed), big));
  const z = deflateRawSync(big, { level: 6 });
  check('inflate decodes zlib deflateRawSync', eq(await inflate(z), big));
}

// 2) gzip / zlib / decompress 自动识别
{
  const gz = await gzip(big);
  check('gzip/gunzip async roundtrip', eq(await gunzip(gz), big));
  check('gzip decodable by zlib gunzipSync', eq(zlibGunzipSync(gz), big));
  const zl = await zlib(big);
  check('zlib/unzlib async roundtrip', eq(await unzlib(zl), big));
  check('decompress detects gzip', eq(await decompress(gz), big));
  check('decompress detects zlib', eq(await decompress(zl), big));
  check('decompress detects raw deflate', eq(await decompress(await deflate(big)), big));
}

// 3) ZIP async round-trip 与 CRC
{
  const zdata = {
    'a.txt': big,
    'dir/b.bin': new Uint8Array([1, 2, 3, 255]),
  };
  const buf = await zip(zdata, { level: 6 });
  const out = await unzip(buf);
  check('zip/unzip async roundtrip', eq(out['a.txt'], big) && out['dir/b.bin'][3] === 255);

  const b4 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
  let e = buf.length - 22;
  for (; b4(buf, e) != 0x6054B50; --e) { if (!e) break; }
  const cd = b4(buf, e + 16);
  const expected = b4(buf, cd + 16);
  const actual = crc32(out['a.txt']) >>> 0;
  check('zip header CRC32 matches decompressed content', actual === expected);
}

// 4) 原生模式：fflate 纯 JS（异步 API 仍返回 Promise）
{
  useNativeCodecs();
  check('native deflate/inflate async roundtrip', eq(await inflate(await deflate(big, { level: 6 })), big));
  check('native zip/unzip async roundtrip', eq((await unzip(await zip({ 'a.txt': big }, { level: 6 })))['a.txt'], big));
  check('native gzip/gunzip async roundtrip', eq(await gunzip(await gzip(big)), big));
}

// 5) configureCodecs：自定义异步 codec（node:zlib）
{
  const deflateAsync = (data, opts) => new Promise((resolve, reject) => {
    zlibDeflateRaw(data, { level: opts.level ?? 6 }, (err, buf) => err ? reject(err) : resolve(buf));
  });
  const inflateAsync = (data) => new Promise((resolve, reject) => {
    zlibInflateRaw(data, (err, buf) => err ? reject(err) : resolve(buf));
  });
  configureCodecs({ deflateAsync, inflateAsync });
  check('configureCodecs custom async roundtrip', eq(await inflate(await deflate(big, { level: 9 })), big));
  configureCodecs(null); // 等价 useNativeCodecs()
  check('configureCodecs(null) restores native', eq(await inflate(await deflate(big)), big));
  useYeowCodecs();
}

// 6) Zip 增量构建与 ZipReader
{
  const mtime = 1700000000000; // 固定 mtime，避免 DOS 时间戳跨秒差异
  const hello = strToU8('你好，Yeow');
  const bin = new Uint8Array([1, 2, 3, 255]);
  const z = new Zip();
  const p1 = z.add('hello.txt', hello, { mtime });
  check('Zip.add returns Promise', p1 instanceof Promise);
  await p1;
  await z.add('dir/data.bin', bin, { level: 0, mtime });
  await z.add('压缩/大文件.txt', big, { level: 9, mtime });
  const buf = z.finish();
  const out = await unzip(buf);
  check('Zip.add finish roundtrip (chinese names, subdir, level 0/9)',
    strFromU8(out['hello.txt']) === '你好，Yeow' &&
    out['dir/data.bin'][3] === 255 && eq(out['压缩/大文件.txt'], big));

  // finish 在 add 未 await 时拒绝：防止产出缺条目的损坏 ZIP
  const zp = new Zip();
  const inflight = zp.add('a.txt', big);
  let blocked = false;
  try { zp.finish(); } catch { blocked = true; }
  await inflight;
  check('finish throws while add is in flight', blocked);
  check('finish works after pending add resolves', eq((await unzip(zp.finish()))['a.txt'], big));

  const buf2 = await zip({
    'hello.txt': [hello, { mtime }],
    'dir/data.bin': [bin, { level: 0, mtime }],
    '压缩/大文件.txt': [big, { level: 9, mtime }],
  });
  check('Zip.add output equivalent to zip()', eq(buf2, buf));

  // ZipReader：list / stat / read / readRaw
  const reader = new ZipReader(buf);
  const list = reader.list();
  check('ZipReader.list metadata', list.length === 3
    && list[0].name === 'hello.txt'
    && list[1].name === 'dir/data.bin'
    && list[1].compression === 0
    && list[2].compression === 8
    && list[2].mtime === mtime);
  const st = reader.stat('dir/data.bin');
  check('ZipReader.stat metadata', st !== null && st.originalSize === bin.length
    && st.size === bin.length && st.compression === 0);
  check('ZipReader.read async binary', eq(await reader.read('压缩/大文件.txt'), big));
  check('ZipReader.read async utf8', await reader.read('hello.txt', 'utf8') === '你好，Yeow');
  const b64 = await reader.read('dir/data.bin', 'base64');
  check('ZipReader.read async base64', b64 === Buffer.from(bin).toString('base64'));
  check('ZipReader.read missing returns null', await reader.read('nope.txt') === null
    && reader.stat('nope.txt') === null && reader.has('nope.txt') === false);

  // 原始压缩数据（不解压）
  const rawDeflate = await reader.readRaw('压缩/大文件.txt');
  check('ZipReader.readRaw returns raw deflate', rawDeflate !== null
    && rawDeflate.length === reader.stat('压缩/大文件.txt').size && eq(inflateRawSync(rawDeflate), big));
  const rawStored = await reader.readRaw('dir/data.bin');
  check('ZipReader.readRaw stored bytes', eq(rawStored, bin));
  check('ZipReader.readRaw missing returns null', await reader.readRaw('nope.txt') === null);
}

// 7) UTF-8（纯本地转换）
{
  const s = '中文测试 — emoji 😀🚀 混合内容 + 组合字符 e\u0301';
  check('strToU8 chinese matches known UTF-8 bytes',
    eq(strToU8('中文'), new Uint8Array([0xE4, 0xB8, 0xAD, 0xE6, 0x96, 0x87])));
  check('strToU8 emoji matches known UTF-8 bytes',
    eq(strToU8('😀'), new Uint8Array([0xF0, 0x9F, 0x98, 0x80])));
  check('strToU8 combining char matches known UTF-8 bytes',
    eq(strToU8('e\u0301'), new Uint8Array([0x65, 0xCC, 0x81])));
  check('strFromU8 roundtrip', strFromU8(strToU8(s)) === s);
  useNativeCodecs();
  check('native chinese matches known UTF-8 bytes',
    eq(strToU8('中文'), new Uint8Array([0xE4, 0xB8, 0xAD, 0xE6, 0x96, 0x87])));
  check('native emoji matches known UTF-8 bytes',
    eq(strToU8('😀'), new Uint8Array([0xF0, 0x9F, 0x98, 0x80])));
  check('native strFromU8 roundtrip', strFromU8(strToU8(s)) === s);
  check('native latin1 mode', strFromU8(strToU8('abc', true), true) === 'abc');
  useYeowCodecs();
  check('reconfigured chinese matches known UTF-8 bytes',
    eq(strToU8('中文'), new Uint8Array([0xE4, 0xB8, 0xAD, 0xE6, 0x96, 0x87])));
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);

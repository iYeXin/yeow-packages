// 本地类型 stub：仅用于 yeow-fflate 自身的构建/验证（tsconfig paths 映射）。
// 发布后运行时与类型均使用真实的 yeow-api peer 包。
export interface GzipCompressOptions {
  level?: number;
  raw?: boolean;
}
export interface GzipDecompressOptions {
  raw?: boolean;
}
export const Gzip: {
  compress(data: Uint8Array, options?: GzipCompressOptions): Promise<Uint8Array>;
  decompress(data: Uint8Array, options?: GzipDecompressOptions): Promise<Uint8Array>;
};

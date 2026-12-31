# yeow-docs

Yeow 文档压缩包与截图资源。

## 内容

- **docs.zip**：文档站点全部 Markdown 源码打包（构建时由 `yeow-doc-website/scripts/build-docs-zip.mjs` 自动复制）
- **images/**：文档站点使用的截图与图片资源

## 构建

docs.zip 由文档站构建脚本自动生成并复制到此目录：

```bash
cd yeow-doc-website
node scripts/build-docs-zip.mjs   # → docs/cn/public/docs.zip + packages/yeow-docs/docs.zip
```
# Yeow companion packages

Independent packages that build on top of [`yeow-api`](https://www.npmjs.com/package/yeow-api) 0.9.x.

| Package | Version line | Purpose |
| --- | --- | --- |
| `yeow-command` | 0.3.x | Typed command builder (overloads, completers, permissions) |
| `yeow-server` | 0.3.x | HTTP server helper (routing, middleware, static mounts) |
| `yeow-fflate` | 0.4.x | fflate fork with pluggable raw DEFLATE/UTF-8 backends (async-only) |
| `yeow-docs` | 0.1.x | Documentation Markdown archive (`docs.zip`) and screenshot assets |

## Layout

```
.
  yeow-command/
  yeow-server/
  yeow-fflate/
  yeow-docs/
  .github/workflows/
    publish.yml
  README.md
```

(The local checkout under the main Yeow repo's ignored `packages/` directory is this repository's working copy; inside this repository the package directories are at the repo root.)

Each package is published independently to npm from this repository using **npm Trusted Publishing** (GitHub OIDC, no `NPM_TOKEN`).

## Publishing a package

1. Bump the version in the package's `package.json` and update its peer dependency range if needed.
2. Commit and push.
3. Create and push a package-scoped tag:

   ```bash
   git tag yeow-command-v0.3.1
   git push origin yeow-command-v0.3.1
   ```

   Tag prefixes: `yeow-command-v*`, `yeow-server-v*`, `yeow-fflate-v*`, `yeow-docs-v*`.
   The workflow verifies the tag matches the package version and skips an already-published version.

4. Alternatively trigger the workflow manually from the Actions tab (or `gh workflow run publish.yml --ref main -f package=yeow-command`) with `package` = `all` or one package name.

`yeow-fflate` needs Node 24 (npm ≥ 11.5.1); the workflow runs `npm ci` and the package's `prepublishOnly` (verify + build) before publishing.

## npm Trusted Publisher settings

All four packages share the same workflow file, so configure the same values on each package's npm settings page (Organization or user `iYeXin`, repository `yeow-packages`, workflow filename **`publish.yml`**, environment name **empty**, allowed action **npm publish**):

| npm package | Workflow filename |
| --- | --- |
| `yeow-command` | `publish.yml` |
| `yeow-server` | `publish.yml` |
| `yeow-fflate` | `publish.yml` |
| `yeow-docs` | `publish.yml` |

`yeow-docs`'s `docs.zip` is refreshed from the main Yeow repository's docs build (`yeow-doc-website/scripts/build-docs-zip.mjs`).

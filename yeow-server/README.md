# yeow-server

Yeow 插件的 **HTTP 服务器**：路由、洋葱模型中间件、静态文件挂载、自动 JSON 序列化。

基于 [yeow-api](https://www.npmjs.com/package/yeow-api) 的 `listen`/`respond`/`close` 封装——提供声明式路由与自动响应，无需手动管理连接。

## 安装

```bash
npm install yeow-server
```

环境应有 `yeow-api`（运行时已内置）。

## 快速开始

```ts
import { createServer } from 'yeow-server';

const app = await createServer(8080);

app.get('/api/hello', () => ({ message: 'Hello World' }));  // 自动 JSON
app.get('/users/:id', (req) => `User ${req.params.id}`);
app.post('/api/submit', (req) => {
    console.log('Received:', req.body);
    return { status: 201, body: 'Created' };
});

console.log(`Server on port ${app.port}`);
```

`createServer` 返回 `Promise<Server>`：`listen` 是异步控制请求，`await` 之后服务端才开始监听。

## 路由与返回值

| 返回 | 处理 |
|---|---|
| 字符串 | 文本响应（status 200，UTF-8） |
| `{ status, body, encoding?, headers }` | 响应选项，原样使用（`body` 为 `Uint8Array` 直接二进制；字符串 + `encoding: 'base64'` 为 base64 二进制） |
| **其他普通对象** | **自动 JSON 序列化**（`content-type: application/json`） |
| `undefined` | 不自动响应（可手动 `respond(...)`） |

- 路由路径支持 `:name` 变量（`req.params`）。
- handler 支持 **async**（Promise 自动 await 后响应）；抛错自动 500。

### 中间件（洋葱模型）

```ts
app.use(async (req, next) => {
    const t = Date.now();
    const result = await next();
    console.log(`${req.method} ${req.path} — ${Date.now() - t}ms`);
    return result;
});

app.use((req, next) => {
    if (!req.headers['x-token']) return { status: 401, body: 'Unauthorized' };
    return next();   // 短路：返回响应对象则不再进入后续层
});
```

### 静态文件挂载

```ts
app.mount('web/');                    // plugins/<插件名>/web/ → /index.html 等
app.mount('web/', '/static');         // 带 URL 前缀
app.mountAssets(getAssetsPath('web')); // 直接服务打包资源（.zip 内，无需提取）
```

路径穿越防护内置；Content-Type 按扩展名推断；**目录请求自动尝试 `index.html`**（`/` → `index.html`、`/a/` → `a/index.html`；`/a` 先按文件读，失败再试 `a/index.html`）。

## 二进制响应

```ts
import { assetsRead } from 'yeow-api';

app.get('/pack', async () => ({
    body: await assetsRead('pack/resourcepack.zip'),   // Uint8Array → 二进制响应（无需 base64 中转）
    headers: { 'content-type': 'application/zip' },
}));
```

## 权限

HTTP 通道**默认拒绝**——需在 `yeow.config.json` 的 `permissions` 中声明 `"http:*"`，或同时声明 `"http:listen"` 与 `"http:respond"`（缺 `http:respond` 时请求会挂起无响应）。详见 [HTTP 服务器文档](https://yexin.wiki/yeow/v1/api/http-server)。

## License

MIT

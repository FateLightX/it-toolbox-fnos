# IT Toolbox for fnOS

把 [IT Toolbox](https://github.com/Zoroaaa/it-toolbox) 打包成飞牛 fnOS 原生应用。应用内置 Node.js 26.15.0，保留上游 148 个开发者工具，并通过 fnOS 统一网关提供访问。

## 特性

- 148 个工具，12 个分类，保留上游搜索、收藏、历史和主题。
- 128 个纯本地工具可离线使用，不向外网上传输入。
- 8 个网络工具由 NAS 发起请求：IP、DNS、WHOIS、SSL、安全头、汇率、API Playground、JSON-RPC。
- 12 个 AI 工具支持 DeepSeek、OpenAI、Ollama 等 OpenAI 兼容服务。
- 同一个 fpk 注册 `iframe` 和 `url` 两个入口，默认在 fnOS 桌面窗口内打开。
- 统一网关 `/app/it-toolbox`，不暴露独立 TCP 端口，以 `ittoolbox` 包用户运行。
- Node.js 26.15.0 和 `libatomic.so.1` 随包内置，不依赖 fnOS 的 `nodejs_v22` / `nodejs_v24`。

## 构建

前置条件：Node.js 26、pnpm 9、`fnpack`、curl、tar、ar。

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm build:fnos
pnpm build:server

# x86
bash scripts/prepare-node-runtime.sh x86 fnos/app/server/runtime
node scripts/build-fpk.mjs x86

# ARM64
bash scripts/prepare-node-runtime.sh arm fnos/app/server/runtime
node scripts/build-fpk.mjs arm
```

生成的 fpk 位于 `dist-fpk/`。本地调试包默认 `--nosign`；上架或正式分发时需要配置开发者证书并签名。

## GitHub Actions

仓库提供 `.github/workflows/build-fpk.yml`，手动触发后同时构建 x86 和 ARM64 包。未配置签名 Secrets 时产物为无签名调试包。

签名构建需要：

- `FNPACK_PRIVATE_KEY`
- `FNPACK_CERT`

## fnOS 配置

安装后可在应用设置中配置：

- AI Base URL，例如 `http://127.0.0.1:11434/v1`
- 模型名，例如 `deepseek-chat` 或 `qwen2.5-coder`
- 可选 API Key
- AI 超时时间
- 是否允许管理员检测局域网目标

未配置 AI 时，12 个 AI 工具会提示配置方式，其他工具不受影响。

## 本地开发

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Vite 开发服务器需要单独启动本地 API：

```bash
ALLOW_LOCAL_SESSION=1 PORT=8788 pnpm build:server
ALLOW_LOCAL_SESSION=1 PORT=8788 node fnos/app/server/server.mjs
```

开发模式下前端代理 `/api` 到 `127.0.0.1:8788`。生产构建使用 `/app/it-toolbox/` 基路径。

## 目录

```text
server/                 Node.js 26 API 适配层
fnos/                   fnpack 应用包目录
scripts/                Node 运行时准备与 fpk 构建
src/                    上游前端与工具实现
PRD.md                  产品与技术需求
```

## 许可与上游

本项目基于 `Zoroaaa/it-toolbox` v1.6.0 修改，遵循 MIT License。上游版权与许可文本保留在 `LICENSE`。Node.js 和 Debian libatomic 的许可文件随内置运行时一起分发。

# IT Toolbox for fnOS 产品需求文档（PRD）

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v0.1 |
| 日期 | 2026-12-17 |
| 状态 | 已确认，开发中 |
| 目标仓库 | `it-toolbox-fnos` |
| 产品名称 | IT Toolbox for fnOS（应用包名：`it-toolbox`） |
| 上游代码基线 | `Zoroaaa/it-toolbox` @ `7ca9e49`（v1.6.0，2026-11-11） |
| fnOS 规范基线 | `ckcoding/fnnas-docs` @ `a233833`（2026-12-04） |

## 1. 背景与问题

`Zoroaaa/it-toolbox` 是面向开发者的在线工具箱，包含 148 个工具，其中约九成在浏览器本地运行。当前版本部署在 Cloudflare Workers 上，网络查询和 AI 能力依赖 Cloudflare Worker、KV 和 Workers AI。

把该项目直接搬到飞牛 fnOS 会遇到四类问题：

1. **离线能力不足**：在线站点依赖外网；部分工具和页面字体依赖外部 CDN。
2. **部署形态不匹配**：上游没有 fnOS 应用包、统一网关、生命周期脚本和 fnOS 用户上下文。
3. **后端能力不可复用**：Workers AI、KV 缓存、Cloudflare 请求头在 fnOS 上不存在。
4. **访问路径变化**：上游前端默认部署在域名根路径，而 fnOS 统一网关使用 `/app/it-toolbox` 子路径。

目标是把 IT Toolbox 做成一个真正运行在 fnOS 上的原生应用：本地工具不联网，网络工具从 NAS 发起，AI 能力可由用户接入自己的模型服务，并通过 fnOS 统一网关完成登录与访问。

## 2. 产品定位

**一句话定位**：飞牛 fnOS 原生开发者工具箱，内置 148 款本地优先工具，支持 NAS 侧网络诊断和可选的 OpenAI 兼容 AI 增强。

### 2.1 核心价值

- **本地优先**：128 个工具完全在浏览器端运行，输入内容不上传 NAS，更不依赖第三方网站。
- **NAS 原生**：通过 fnOS 统一网关访问，复用 fnOS 登录态，桌面、飞牛 App、FN Connect 共用同一入口。
- **双打开模式**：同一个 fpk 同时注册 fnOS 桌面窗口（`iframe`）和浏览器新标签页（`url`）两个入口，默认使用桌面窗口。
- **网络能力增强**：DNS、TLS 证书、安全响应头、API 调试等由 NAS 发起，能直接验证 NAS 所在网络和局域网服务。
- **AI 可控**：不再依赖 Cloudflare Workers AI；管理员可配置 DeepSeek、OpenAI、Ollama 等 OpenAI 兼容服务，也可不启用。
- **零额外端口**：只监听应用目录下的 Unix Socket，不向 NAS 外部暴露独立端口。

### 2.2 方案选择

| 方案 | 优点 | 问题 | 结论 |
| --- | --- | --- | --- |
| 在 fnOS 内嵌在线站点或反向代理 `ittool.wort.uk` | 改动最少 | 无法离线、依赖第三方、隐私不可控、上游不可用即失效 | 不采用 |
| 只打包前端静态文件 | 包小、启动快 | 丢失 8 个网络工具和 12 个 AI 工具，无法利用 NAS 网络能力 | 不采用 |
| 上游前端 + 内置 Node.js 26.15.0 适配层 + fnOS 统一网关 | 保留全部 148 个工具，可离线，可扩展 AI 和局域网诊断 | 需要维护适配层和上游同步，并随包携带 Node 26 运行时 | **采用** |

## 3. 目标与非目标

### 3.1 产品目标

1. 以 `it-toolbox` v1.6.0 为基线，完整保留 148 个工具、12 个分类、中英文界面、明暗主题、全局搜索、收藏、历史和最近使用。
2. 产出可安装、可升级、可卸载的 fnOS `.fpk`，分别提供 x86_64 与 ARM64 包（`platform=x86` / `platform=arm`），每个包内置对应架构的 Node.js 26.15.0。
3. 128 个纯本地工具在无外网环境下全部可用，且不产生任何外部网络请求。
4. 8 个网络工具由 NAS 侧 Node 服务提供，保持上游接口和结果字段兼容。
5. 12 个 AI 工具改为可选的 OpenAI 兼容服务，未配置时给出清晰引导，不影响其他工具。
6. 接入 fnOS 统一网关 `/app/it-toolbox`，使用 fnOS 登录态和用户 Header，以包用户身份运行，不申请 root。
7. 保持上游代码可同步：fnOS 适配逻辑集中在少量文件和独立目录，不重写工具实现。
8. 同一个 fpk 同时提供 `iframe` 和 `url` 两个入口，共用相同后端、网关、配置和用户数据；默认入口为 `iframe`。

### 3.2 非目标（v1.0）

- 不做团队协作、共享工作区、云端账号体系或跨设备收藏同步。
- 不在服务端保存用户输入、密码、密钥、代码片段、图片或 AI 对话正文。
- 不提供任意 Shell 执行、远程命令执行、端口扫描或漏洞扫描。
- 不保留 Cloudflare Workers、KV、Workers AI 部署链路。
- 不新增文件管理器右键打开、NAS 共享目录浏览等深度文件集成。
- 不把应用改造成完整 Postman 或独立网络扫描平台，工具范围以上游为准。
- 不暴露独立 HTTP 端口，不提供绕过 fnOS 登录态的访问方式。

## 4. 目标用户与核心场景

### 4.1 目标用户

- 在 fnOS 上运行 Docker、OpenWrt、自建服务或个人开发环境的 NAS 用户。
- 需要经常处理 JSON、编码、正则、JWT、证书、时间戳、哈希和图片的开发者和运维人员。
- 希望在手机、平板或局域网电脑上快速使用工具，但不想把敏感输入发到第三方网站的用户。
- 已在 NAS 或局域网部署 Ollama、DeepSeek 等模型，希望统一使用 AI 工具的用户。

### 4.2 核心场景

1. **本地格式化与编码**：用户在 fnOS 桌面或飞牛 App 中打开应用，格式化 JSON、解码 JWT、生成 UUID、处理图片。数据只在当前浏览器页面中处理。
2. **NAS 网络诊断**：管理员查询 DNS、检测公网证书、检查 HTTP 安全头，或调试 NAS 所在局域网内的服务。
3. **离线应急使用**：NAS 没有外网时，128 个本地工具仍可用；网络和 AI 工具明确提示不可用原因。
4. **接入自建 AI**：管理员在 fnOS 应用设置中填写 OpenAI 兼容地址、模型和可选 API Key，之后 12 个 AI 工具可用。
5. **多用户访问**：不同 fnOS 用户通过统一网关进入应用，各自拥有独立的收藏、历史和最近使用记录。

## 5. 范围与优先级

### 5.1 P0：v1.0 必须交付

- fnOS 原生 `.fpk` 包，统一网关入口 `/app/it-toolbox`，同一个包同时注册 `iframe` 与 `url` 两个入口。
- 上游 148 个工具完整迁移，12 个分类数量与上游一致。
- 128 个本地工具离线可用，无外部字体、CDN、埋点请求。
- 8 个网络工具服务端实现与安全防护。
- 12 个 AI 工具迁移到可配置的 OpenAI 兼容服务。
- fnOS 用户上下文、按 UID 隔离的浏览器本地偏好存储。
- fnOS 应用设置、生命周期脚本、日志、健康检查、升级和卸载清理策略。
- x86_64 与 ARM64 各自内置官方 Node.js 26.15.0 运行时和 `libatomic.so.1`，不依赖 fnOS 的 `nodejs_v22` / `nodejs_v24` 版本。
- x86_64 与 ARM64 真机验证，构建、测试、打包脚本和 GitHub Actions 工作流。
- 完整文档：README、打包说明、安全说明、上游同步清单、CHANGELOG。

### 5.2 P1：v1.0 之后评估

- 收藏、历史、最近使用的服务端跨设备同步。
- 局域网目标检测的独立开关页或更细粒度权限。
- AI 流式输出、对话历史、多模型切换。
- 文件管理器集成：从共享目录打开文本、JSON、证书或图片。
- fnOS 移动端自定义导航栏样式（`feature.app.navigationStyle=custom`）。
- 可选持久化汇率缓存，支持离线显示最近一次成功结果。

### 5.3 明确不做

- 多租户团队权限系统。
- 用户文件系统广泛访问权限。
- root 运行、系统级服务修改、任意端口监听。
- 第三方统计、广告、遥测或远程配置下发。

## 6. 功能需求

### 6.1 应用入口与 fnOS 集成

| 需求 | 说明 | 优先级 |
| --- | --- | --- |
| 桌面入口（`iframe`） | 注册 `it-toolbox.main`，标题 `IT Toolbox`，`type=iframe`，`allUsers=true`，在 fnOS 桌面窗口内打开，作为默认入口 | P0 |
| 外部入口（`url`） | 注册 `it-toolbox.browser`，标题 `IT Toolbox（浏览器）`，`type=url`，`allUsers=true`，在浏览器新标签页打开 | P0 |
| 融合方式 | 同一个 fpk 包含两个入口；`desktop_applaunchname=it-toolbox.main`，应用卡片默认打开 `iframe` 入口 | P0 |
| 兼容兜底 | 若目标 fnOS 版本只渲染一个桌面入口，再增加应用内“在浏览器打开”按钮；仍不可用时才构建双 fpk 变体 | P0（条件触发） |
| 统一网关 | `gatewayPrefix=/app/it-toolbox`，`gatewaySocket=app.sock`，`url=/app/it-toolbox` | P0 |
| 登录态复用 | 通过网关访问，不在应用内重复实现登录页 | P0 |
| 用户身份 | 服务端读取 `X-Trim-Userid`、`X-Trim-Username`、`X-Trim-Isadmin`，禁止信任客户端传入的 UID | P0 |
| 端口策略 | 不声明 `service_port`，不监听 TCP 端口，只监听 `${TRIM_APPDEST}/app.sock` | P0 |
| 移动端导航 | v1.0 保留 fnOS 默认导航栏，避免隐藏返回能力；P1 再评估自定义容器样式 | P0 |
| 图标 | 提供 `ICON.PNG`（64x64）、`ICON_256.PNG`（256x256）及入口图标 `icon_64.png`、`icon_256.png` | P0 |

### 6.2 工具中心与信息架构

保留上游信息架构和交互：

- 左侧导航：全部工具、收藏、最近使用、12 个分类。
- 顶栏：全局搜索、`Ctrl/Cmd + K` 命令面板、语言切换、主题切换。
- 首页：分类入口卡片、工具搜索、工具数量展示。
- 工具页：按路由懒加载，保持上游的输入、输出、复制、下载和错误提示。
- 响应式：桌面侧栏在窄屏收起为抽屉，适配 360px 手机到桌面窗口。

上游工具分类与数量作为唯一事实源，fnOS 版不维护第二份工具清单：

| 分类 | 数量 | 分类 | 数量 |
| --- | ---: | --- | ---: |
| 格式化 `format` | 15 | 编码解码 `encoding` | 11 |
| 加密安全 `crypto` | 11 | 文本处理 `text` | 16 |
| 颜色设计 `color` | 14 | 网络 HTTP `network` | 18 |
| 时间日期 `datetime` | 6 | 生成器 `generator` | 12 |
| 图片媒体 `image` | 9 | 开发规范 `devops` | 12 |
| 单位换算 `converter` | 12 | AI 增强 `ai` | 12 |
| **合计** | **148** | | |

按运行依赖划分：

| 类型 | 数量 | 运行位置 | 离线可用 |
| --- | ---: | --- | --- |
| 纯本地工具 | 128 | 浏览器 | 是 |
| 网络工具 | 8 | NAS Node 服务 | 否（DNS 查询 NAS 缓存或局域网解析除外） |
| AI 工具 | 12 | NAS 服务转发到用户配置的 AI 服务 | 取决于所配置服务 |

### 6.3 纯本地工具（128 个）

- 保持上游全部实现和工具元数据，不修改核心计算逻辑。
- 包括 JSON/YAML/XML/SQL/CSS/JS/TOML/CSV 格式化、Base64/URL/JWT 编解码、哈希/AES/RSA/HMAC/SSH 密钥、正则/文本 Diff、颜色与设计、时间日期、生成器、图片压缩/转换/EXIF/二维码、开发规范、单位换算等。
- 图片和文件处理继续使用浏览器 Canvas、Web Crypto、Web Worker，不把文件上传到 NAS。
- 密码、密钥、JWT、哈希输入等敏感工具不写入历史记录，沿用上游 `HISTORY_ENABLED` 白名单。
- 浏览器端不发起任何外部网络请求；CI 通过请求拦截测试验证本地工具零外联。

### 6.4 网络诊断工具（8 个）

服务端保持上游 `/api/*` 响应结构，前端只需替换 API 基路径。

| 工具 | 服务端能力 | 关键行为 |
| --- | --- | --- |
| IP 地址查询 `ip-lookup` | `GET /api/ip` | 默认查询 NAS 出口公网 IP，并明确标注为“NAS 出口 IP”；支持指定 IP；使用 HTTPS 数据源，1 小时内存缓存 |
| DNS 查询 `dns-lookup` | `GET /api/dns` | 优先使用 NAS 系统 DNS 解析，支持 A/AAAA/MX/TXT/CNAME/NS/SOA；失败时可回退 DoH；5 分钟缓存 |
| WHOIS 查询 `whois-lookup` | `GET /api/whois` | 域名走 IANA RDAP 引导和聚合器回退；IP 走地理/ASN 数据源；12 秒总预算 |
| SSL 证书检测 `ssl-checker` | `GET /api/ssl-check` | 由 NAS 直接建立 TLS 连接读取证书，返回颁发者、有效期、剩余天数、SAN、序列号、签名算法；允许管理员检测内网自签证书并明确标记“证书链不受信任” |
| HTTP 安全头检测 `headers-check` | `GET /api/headers-check` | 服务端发起 GET，手动跟随最多 2 次重定向，每次重定向重新校验目标；沿用上游 10 项安全头评分 |
| 汇率换算 `exchange-rate` | `GET /api/exchange`、`GET /api/exchange/rates` | HTTPS 数据源，1 小时缓存；上游不可用时返回明确错误，不阻塞其他工具 |
| HTTP API 测试 `api-playground` | `POST /api/proxy` | 支持 GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS；请求体上限 1 MB，响应上限 2 MB，超时 15 秒 |
| JSON-RPC 测试 `json-rpc-test` | `POST /api/proxy` | 复用代理能力，默认 POST，支持自定义 Headers 和 JSON Body |

统一行为要求：

- 所有网络错误归一化为可读错误码和中文提示：`INVALID_INPUT`、`BLOCKED_TARGET`、`FORBIDDEN`、`TIMEOUT`、`NETWORK_UNREACHABLE`、`UPSTREAM_ERROR`、`RATE_LIMITED`。
- 不自动后台扫描，不保存请求历史，不持久化用户 Header、Cookie、Token 或响应正文。
- 结果缓存仅使用有界内存 LRU，进程重启即清空。
- 服务端记录请求方法、路径、状态码和耗时，不记录查询参数、请求体、响应体或敏感 Header。

### 6.5 AI 增强工具（12 个）

覆盖上游全部 12 个 AI 工具：代码解释、代码 Review、提交信息、报错解释、JSON Schema、Mock 数据、命名助手、正则生成、Shell 命令、SQL 生成、结构化提取、翻译。

功能要求：

1. **可选启用**：未配置 AI 时，12 个 AI 工具仍展示入口，但页面显示“AI 服务未配置，请在 fnOS 应用设置中配置”，不返回 500 或空白页。
2. **OpenAI 兼容协议**：服务端调用 `{base_url}/chat/completions`，支持 DeepSeek、OpenAI、Ollama、LM Studio、vLLM 等兼容服务。
3. **配置项**：基础地址、模型名、API Key（可选）、请求超时。API Key 仅保存在 `${TRIM_PKGETC}/config.json`，权限 `600`，不返回前端、不写日志。
4. **预设示例**：设置页说明中给出 DeepSeek、OpenAI 和本机 Ollama 的配置示例，但不硬编码任何默认 Key 或供应商。
5. **输出兼容**：保留上游 `callAi()` 和各工具结果归一化逻辑，兼容模型返回的代码围栏、前后说明文字、轻微 JSON 格式偏差。
6. **资源保护**：单次输入上限 100 KB，输出上限 2048 tokens，单请求超时 60 秒，每用户最多 2 个并发 AI 请求。
7. **隐私提示**：首次使用 AI 工具时说明“输入将发送到你配置的 AI 服务”，不把 AI 输入写入日志或历史。
8. **无流式输出**：v1.0 沿用上游一次性返回，不实现 SSE 流式输出。

### 6.6 用户偏好与数据隔离

- 收藏、历史、最近使用记录按 fnOS `X-Trim-Userid` 分命名空间保存到浏览器 `localStorage`，避免同一浏览器切换 fnOS 用户时互相看到数据。
- 主题和界面语言作为设备偏好保存，不跨用户隔离。
- 首次打开时前端调用 `GET /api/session` 获取当前用户上下文；获取失败时使用临时本地状态，不阻塞工具使用。
- 服务端不保存收藏、历史和最近使用；v1.0 不提供跨设备同步。
- 卸载时默认保留浏览器本地数据（由浏览器管理）；服务端配置和运行数据是否删除由卸载向导决定。

### 6.7 fnOS 应用设置

使用 `wizard/config` 提供管理员配置，安装向导保持为空，不增加首次安装负担。

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `wizard_ai_base_url` | text | 空 | OpenAI 兼容服务基础地址，例如 `http://127.0.0.1:11434/v1` |
| `wizard_ai_model` | text | 空 | 模型名，例如 `deepseek-chat`、`qwen2.5-coder` |
| `wizard_ai_api_key` | password | 空 | API Key，本地模型可留空；不显示回显，不写日志 |
| `wizard_ai_timeout_seconds` | text | `60` | AI 请求超时，允许范围 10-180 秒 |
| `wizard_allow_lan_targets` | switch | `false` | 是否允许管理员会话检测局域网目标；普通用户始终不可用 |

配置保存流程：

1. `config_callback` 校验输入并原子写入 `${TRIM_PKGETC}/config.json`，权限设为 `600`。
2. 校验失败时写入 `TRIM_TEMP_LOGFILE` 并返回非零，不覆盖旧配置。
3. Node 服务根据配置文件 mtime 热加载，无需重启应用。
4. API Key 留空表示保留已有值；清空 AI Base URL 视为关闭 AI，并删除旧 Key。
5. 前端通过 `GET /api/config/public` 获取 `aiConfigured`、`aiModel`、`lanModeEnabled`、`canUseLanTargets` 等非敏感状态。

若配置回调以特权用户执行，写入后必须将文件和目录归属修正为 `TRIM_UID:TRIM_GID`，避免包用户无法读取配置。

卸载向导 `wizard/uninstall` 提供一个 `wizard_remove_data` 开关，默认 `false`；开启后卸载时删除服务端配置和运行数据。

### 6.8 生命周期与运维

| 脚本 | 行为 |
| --- | --- |
| `install_init` / `install_callback` | 幂等创建运行目录和默认配置；检查 `TRIM_SYS_ARCH` 与包架构一致、内置 Node 26.15.0、`libatomic.so.1`、静态目录和 Socket 目录可写；不联网 |
| `upgrade_init` / `upgrade_callback` | 保留 `${TRIM_PKGETC}` 与 `${TRIM_PKGVAR}`；按 schema 版本迁移配置；迁移失败保留旧配置并回滚 |
| `config_init` / `config_callback` | 校验并写入配置；不泄露密钥；触发服务热加载 |
| `uninstall_init` / `uninstall_callback` | 停止服务、清理 PID/Socket/临时文件；按 `wizard_remove_data` 决定是否删除配置和运行数据 |
| `cmd/main start` | 检查是否已运行；启动 Node 服务；轮询 Unix Socket `/api/health`，就绪后返回 0；失败写入可读错误并返回非零 |
| `cmd/main stop` | 发送 SIGTERM，等待最多 10 秒，超时 SIGKILL，清理 PID 和 Socket |
| `cmd/main status` | 进程存活且健康检查成功返回 0，否则返回 3 |

启动命令固定使用包内运行时，不搜索系统 Node：

```bash
export LD_LIBRARY_PATH="${TRIM_APPDEST}/server/runtime/lib${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
"${TRIM_APPDEST}/server/runtime/bin/node" "${TRIM_APPDEST}/server/server.mjs"
```

健康检查同样使用内置 Node，通过 Unix Socket 请求 `/api/health`。

运行数据约定：

- 日志：`${TRIM_PKGVAR}/app.log`，单文件 5 MB，保留 3 个轮转文件。
- PID：`${TRIM_PKGVAR}/app.pid`。
- 配置：`${TRIM_PKGETC}/config.json`，权限 `600`。
- 临时文件：`${TRIM_PKGTMP}`。
- 不声明 `data-share`，不申请用户文件授权目录。

## 7. 非功能需求

### 7.1 安全与权限

- **最小权限**：`config/privilege` 使用 `run-as=package`，专用用户和用户组均为 `ittoolbox`，不加入额外系统组。
- **网关鉴权**：生产环境除 `/api/health` 外，所有受保护的 `/api/*` 请求缺少 `X-Trim-Userid` 时一律返回 401；静态资源不因缺少该 Header 而阻断。
- **管理员权限**：`wizard_allow_lan_targets` 开启后，仅 `X-Trim-Isadmin=true` 的会话可访问局域网目标；普通用户始终按公网模式处理。
- **SSRF 防护**：默认只允许 http/https 公网目标；拒绝回环、RFC1918、链路本地、组播、保留地址、云元数据地址和非法协议；每次重定向重新校验。
- **DNS 重绑定防护**：解析域名得到的全部 A/AAAA 地址都必须通过校验，并绑定已校验 IP 建立连接；任一地址不合规即拒绝。
- **管理员局域网模式**：允许 RFC1918、IPv6 ULA 和回环目标，但始终拒绝 `169.254.0.0/16`、`fe80::/10`、`metadata.google.internal`、`fd00:ec2::254` 等元数据地址。
- **请求限制**：JSON 请求体上限 1 MB，代理响应上限 2 MB，网络请求超时 5-15 秒，AI 请求超时 10-180 秒。
- **CSRF 防护**：写接口校验 `Origin` 与外部访问 Host（优先使用网关转发的 Host / `X-Forwarded-Host`）同源；只接受 JSON Content-Type。
- **日志脱敏**：不记录 API Key、Authorization、Cookie、请求体、响应体和用户工具输入。
- **静态文件安全**：规范化路径，拒绝 `..` 和编码绕过；只允许读取 `www` 目录内文件；不设置会阻止 fnOS iframe 嵌入的 `X-Frame-Options: DENY`。

### 7.2 隐私

- 不接入任何统计、广告、遥测或远程配置。
- 移除 Google Fonts 等外部字体请求，使用本地字体或系统字体栈。
- 本地工具零外部请求，浏览器请求拦截测试作为发布门禁。
- 网络工具只在用户主动点击查询时发起请求。
- AI 工具只在用户主动提交时向管理员配置的服务发送内容。

### 7.3 性能与资源

| 指标 | 目标 |
| --- | --- |
| 局域网冷打开首页 | 小于 2 秒（不含首次下载大工具 chunk） |
| 单个工具 chunk 加载 | 局域网内小于 300 ms |
| Node 服务空闲内存 | 小于 100 MB RSS |
| 网络 API 本地处理开销 | 排除上游网络耗时后 P95 小于 50 ms |
| fpk 体积 | 目标小于 80 MB/架构（前端 `dist` 约 7.4 MB，加上 Node 26 运行时和 libatomic） |
| 并发 | 支持 20 个 fnOS 用户同时使用；AI 每用户最多 2 并发 |

### 7.4 兼容性

- fnOS：`os_min_version=1.1.3100`（统一网关要求）；发布前在目标 fnOS 版本实测内置 Node 26 可启动。
- 架构：分别提供 `platform=x86` 和 `platform=arm` 包；每个包内置对应架构的官方 Node.js 26.15.0，不打包另一架构二进制。
- 运行时：使用 fpk 内置官方 Node.js 26.15.0，不声明 `nodejs_v22`，也不假设 fnOS 存在 `nodejs_v26`；服务端构建目标为 Node 26。
- Node 26 官方二进制依赖 `libatomic.so.1`；启动脚本设置 `LD_LIBRARY_PATH`，安装和升级时检查该库存在且可加载。
- Node 26 官方包不带 Corepack；本应用只运行预构建的 `server.mjs`，不需要 npm、npx 或 corepack。
- 浏览器：当前版本 Chrome、Edge、Safari、Firefox；兼容 fnOS 桌面 iframe 与飞牛 App WebView。
- 上游：以 `it-toolbox` v1.6.0 为基线；后续按 Release Tag 同步。

### 7.5 可访问性与响应式

- 键盘可完成全局搜索、工具打开、表单输入和复制操作。
- 保留焦点陷阱、ARIA 标签、可见焦点状态和明暗主题对比度。
- 360px、768px、1280px 和 fnOS 桌面窗口尺寸下无横向溢出、按钮文字截断或内容遮挡。
- 文件选择和下载在 `iframe` 与 `url` 两个入口中分别验证；`iframe` 受宿主限制时，用户可从外部入口获得完整浏览器能力。

### 7.6 可观测性

- `GET /api/health` 仅返回：`ok`、`appVersion`、`upstreamVersion`、`nodeVersion`；AI 和局域网状态通过需鉴权的 `/api/config/public` 获取。
- 启动失败时，`cmd/main` 将可执行的原因写入 `TRIM_TEMP_LOGFILE`，例如“内置 Node.js 26 运行时缺失或不可执行”或“静态资源目录不完整”。
- 日志按大小轮转，保留最近 3 份，便于 fnOS 应用诊断。

## 8. 技术方案与约束

### 8.1 总体架构

```text
fnOS 桌面 / 飞牛 App / 浏览器
              │
              │ 同源访问 /app/it-toolbox
              ▼
       fnOS 统一网关
       - 校验 fnOS 登录态
       - 转发 X-Trim-Userid / X-Trim-Username / X-Trim-Isadmin
              │
              │ Unix Socket: ${TRIM_APPDEST}/app.sock
              ▼
    Node.js 26.15.0 内置运行时的适配服务（包用户 ittoolbox）
    ├── 静态资源：React SPA + 148 个工具
    ├── 本地 API：/api/session、/api/config/public、/api/health
    ├── 网络 API：IP、DNS、WHOIS、TLS、Headers、汇率、HTTP 代理
    ├── AI API：转发到管理员配置的 OpenAI 兼容服务
    └── 配置 / 日志 / PID / 内存缓存
              │
              ├── 公网目标（默认允许）
              ├── 局域网目标（仅管理员显式开启）
              └── 用户配置的 AI 服务（本机或远程）
```

### 8.2 推荐仓库结构

```text
it-toolbox-fnos/
├── src/                         # 上游前端源码，保留工具实现
├── packages/                    # 上游 core / types
├── server/                      # fnOS Node 26 适配层
│   ├── index.ts                 # Unix Socket + 静态服务 + 路由入口
│   ├── routes/                  # session、network、ai、config、health
│   └── lib/                     # ssrf、cache、config、static、logger
├── fnos/                        # fnpack 应用包目录
│   ├── manifest
│   ├── config/{privilege,resource}
│   ├── cmd/{main,install_callback,upgrade_callback,config_callback,uninstall_callback}
│   ├── wizard/{config,uninstall}
│   ├── app/ui/{config,images/icon_64.png,images/icon_256.png}
│   ├── app/www/                 # 构建时注入前端 dist
│   ├── app/server/server.mjs    # esbuild 单文件服务端
│   ├── app/server/runtime/bin/node          # 官方 Node.js 26.15.0
│   ├── app/server/runtime/lib/libatomic.so.1
│   ├── app/server/runtime/LICENSE
│   └── app/server/runtime/LIBATOMIC-LICENSE.txt
│   ├── ICON.PNG
│   └── ICON_256.PNG
├── scripts/                     # build-fpk、verify-fpk、prepare-node-runtime、upstream-sync
├── tests/                       # server、security、e2e
├── docs/                        # packaging、security、upstream-sync
├── .github/workflows/build-fpk.yml
├── PRD.md
└── CHANGELOG.md
```

### 8.3 上游同步策略

- 从 `Zoroaaa/it-toolbox` v1.6.0 初始化 fork，保留上游提交历史。
- 添加 `upstream` remote 指向 `https://github.com/Zoroaaa/it-toolbox.git`。
- 上游同步只合并 Release Tag，不同步未发布的 `main` 中间提交。
- fnOS 修改尽量限制在：`vite.config.ts`、`src/main.tsx`、`src/lib/api.ts`、`src/store/app.ts`、`index.html`、`server/`、`fnos/`、`scripts/`。
- 新增工具时不需要改 fnOS 代码；CI 校验 `src/tools/*/meta.ts` 数量、分类和可加载性。
- 维护 `docs/upstream-sync.md`，列出每次同步必须核对的路径、API 契约和测试项。

### 8.4 前端适配要求

1. **子路径部署**：Vite 使用 `BUILD_TARGET=fnos` 时设置 `base=/app/it-toolbox/`；TanStack Router 设置相同 `basepath`。
2. **API 基路径**：新增 `src/lib/api.ts`，统一返回 `${import.meta.env.BASE_URL}api/...`，替换所有硬编码 `/api/...`。
3. **PWA 处理**：fnOS 构建关闭 `vite-plugin-pwa`，避免 service worker 在统一网关子路径下缓存旧 chunk 或拦截 API。
4. **外部字体**：移除 Google Fonts 外链，使用本地字体或系统字体栈。
5. **资源路径**：`index.html` 中 favicon、manifest 等资源全部使用 Vite base 注入，不保留根路径硬编码。
6. **用户命名空间**：`src/store/app.ts` 的收藏、历史、最近使用按 `session.uid` 分 key；主题和语言保持设备级。
7. **AI 状态**：启动时读取 `/api/config/public`，AI 工具根据 `aiConfigured` 展示可用或未配置状态。
8. **错误展示**：网络工具将服务端错误码映射为简洁中文提示，保留用户输入和重试按钮。

### 8.5 Node 服务与 API 契约

服务端使用内置 Node.js 26.15.0 的标准 HTTP/HTTPS/TLS/DNS 能力，可用 Hono + Node adapter 复用上游路由风格；构建时用 esbuild 打包为单个 `server.mjs`，运行时不需要 `node_modules`。

服务端同时接受带网关前缀和不带前缀的路径，统一规范化到内部 `/api/*` 路由，避免网关转发路径差异导致 404。

| 方法与路径 | 鉴权 | 说明 |
| --- | --- | --- |
| `GET /api/health` | 否（仅最小状态） | 生命周期脚本健康检查 |
| `GET /api/session` | 是 | 返回当前 fnOS 用户 UID、用户名、是否管理员 |
| `GET /api/config/public` | 是 | 返回 AI 是否已配置、模型名、局域网模式开关及当前会话是否可使用局域网目标 |
| `GET /api/ip` | 是 | IP 查询 |
| `GET /api/dns` | 是 | DNS 查询 |
| `GET /api/whois` | 是 | RDAP / IP 归属查询 |
| `GET /api/ssl-check` | 是 | TLS 证书检测 |
| `GET /api/headers-check` | 是 | HTTP 安全头检测 |
| `GET /api/exchange`、`/api/exchange/rates` | 是 | 汇率查询与缓存 |
| `POST /api/proxy` | 是 | API Playground / JSON-RPC 代理 |
| `POST /api/ai/*` | 是 | 12 个 AI 工具，统一转发到配置的模型服务 |

接口兼容要求：

- 保持上游成功响应 `{ success: true, data: ... }` 和错误响应 `{ success: false, error: ... }` 结构；上游已有特殊字段的接口保持原字段。
- 新增错误码放在 `code` 字段，不破坏现有前端解析。
- 所有写接口和网络代理接口先校验会话，再校验输入和目标地址。
- 请求体使用流式读取并限制上限，不能一次性无限读入内存。

### 8.6 网络请求安全设计

1. **协议白名单**：仅允许 `http:`、`https:`；拒绝 `file:`、`ftp:`、`gopher:`、`data:`、`javascript:`。
2. **主机解析**：先解析域名全部 A/AAAA 地址，再按当前会话权限校验；连接时绑定已校验 IP，保留原始 Host 与 TLS SNI。
3. **默认拒绝列表**：`localhost`、`.localhost`、`.local`、`.internal`、`.home.arpa`、回环、RFC1918、链路本地、组播、未指定、保留地址、云元数据域名和地址。
4. **管理员局域网模式**：只放开 RFC1918、IPv6 ULA 和回环；云元数据地址仍永久禁止。
5. **重定向**：最多 2 次，每一跳重新执行上述校验；禁止从公网跳转到被禁止地址。
6. **请求头**：禁止用户覆盖 `Host`、`Content-Length`、`Transfer-Encoding`、`Connection`、`Upgrade`、`Proxy-*` 等逐跳 Header。
7. **TLS**：除 SSL 证书检测工具外，默认验证证书链；证书错误返回可读错误，不静默忽略。
8. **超时与体积**：连接/首字节超时、总超时和响应体上限分别限制；超限主动断开连接。
9. **速率限制**：每用户网络 API 60 次/分钟，AI API 10 次/分钟且最多 2 并发；超限返回 429。
10. **AI 配置地址例外**：管理员通过 fnOS 应用设置配置的 AI Base URL 允许指向本机或局域网模型服务，不受用户输入目标的公网限制；仍只允许 http/https，且不得由普通用户修改。

### 8.7 fnOS 包配置基线

`manifest` 基线：

```ini
appname=it-toolbox
version=1.6.0
display_name=IT Toolbox
desc=飞牛 fnOS 原生开发者工具箱，内置 Node.js 26.15.0 与 148 款本地优先工具，支持统一网关与可选 AI 增强
changelog=v1.6.0: 首次发布 fnOS 原生版，完整迁移 148 个工具，内置 Node.js 26.15.0 并接入统一网关
source=thirdparty
platform=x86
maintainer=FateLightX
maintainer_url=https://github.com/FateLightX
distributor=FateLightX
distributor_url=https://github.com/FateLightX/it-toolbox-fnos
os_min_version=1.1.3100
desktop_uidir=ui
desktop_applaunchname=it-toolbox.main
ctl_stop=true
checkport=false
disable_authorization_path=true
```

单包基线使用 `desktop_applaunchname=it-toolbox.main`；仅当多入口兼容测试失败、需要生成双变体兜底包时，才把 `url` 变体的默认入口改为 `it-toolbox.browser`。

`platform` 由构建目标写入：x86_64 包为 `platform=x86`，ARM64 包为 `platform=arm`。不声明 `install_dep_apps`，Node 26.15.0 和 `libatomic.so.1` 随 fpk 内置。

`config/privilege`：

```json
{
  "defaults": {
    "run-as": "package"
  },
  "username": "ittoolbox",
  "groupname": "ittoolbox"
}
```

`config/resource`：

```json
{}
```

`app/ui/config` 在同一个 fpk 中同时注册两个入口：

```json
{
  ".url": {
    "it-toolbox.main": {
      "title": "IT Toolbox",
      "icon": "images/icon_{0}.png",
      "type": "iframe",
      "protocol": "",
      "gatewayPrefix": "/app/it-toolbox",
      "gatewaySocket": "app.sock",
      "url": "/app/it-toolbox",
      "allUsers": true
    },
    "it-toolbox.browser": {
      "title": "IT Toolbox",
      "icon": "images/icon_{0}.png",
      "type": "url",
      "protocol": "",
      "gatewayPrefix": "/app/it-toolbox",
      "gatewaySocket": "app.sock",
      "url": "/app/it-toolbox",
      "allUsers": true
    }
  }
}
```

- `manifest.desktop_applaunchname=it-toolbox.main`，应用卡片默认打开桌面窗口入口。
- `it-toolbox.browser` 作为外部入口，目标 fnOS 版本支持多入口时显示为浏览器新标签页入口。
- 两个入口共用同一个 `gatewayPrefix` 和 `gatewaySocket`，不需要额外端口或第二套服务。
- 如果目标 fnOS 版本只显示默认入口，则在应用顶栏增加“在浏览器打开”按钮，直接打开同一个 `/app/it-toolbox` 地址；该按钮需要真机验证 iframe 的弹窗权限。

版本策略：

- 版本号采用可被 fnpack 接受的纯数字递增版本，如 `1.6.0`、`1.6.1`、`1.6.2`；上游升级时对齐新的上游版本号。
- 每次重新打包必须递增版本号，避免 fnOS 将同版本包视为“已安装”而静默跳过。
- 上游升级时对齐上游版本并清零构建段；README 和 `CHANGELOG.md` 同时记录 fnOS 版本与上游版本。
- 每次重打包都必须通过 fnpack 校验，并保证版本号严格递增。

### 8.8 构建与发布

构建流程：

1. `pnpm install --frozen-lockfile`。
2. 执行类型检查、Lint、单元测试、API 测试。
3. `BUILD_TARGET=fnos pnpm build` 生成前端静态资源，关闭 PWA，设置 base `/app/it-toolbox/`。
4. 使用 esbuild 打包 `server/index.ts` 为 `fnos/app/server/server.mjs`，Node 内置模块保持 external，不携带 `node_modules`。
5. 按目标架构下载并校验官方 Node.js 26.15.0（x86_64 或 ARM64）及 Debian `libatomic.so.1`，放入 `fnos/app/server/runtime/`，同时写入 Node LICENSE 和 libatomic 许可文件。
6. 将前端 `dist/` 复制到 `fnos/app/www/`，检查 fpk 目录内无 symlink。
7. 校验 manifest、`config/*.json`、图标尺寸、Socket 配置、网关前缀、Node 26 版本、`libatomic` 和 `platform` 字段。
8. 生成包含 `iframe` 与 `url` 两个入口的 fnpack 目录；本地调试使用 `--nosign`，正式发布使用开发者证书签名。
9. 分别产出 `it-toolbox-<version>-x86.fpk`、`it-toolbox-<version>-arm.fpk`、`SHA256SUMS` 和 `release-notes.md`；仅在多入口兼容测试失败时追加双变体兜底包。

CI 要求：

- Pull Request：typecheck、lint、unit、server tests、Playwright e2e、x86/ARM fpk 构建与静态校验。
- Release Tag：签名构建，上传 x86/ARM fpk 和校验和；私钥与证书只放 GitHub Secrets，绝不进入仓库或构建产物。
- 每次发布至少在 x86_64 与 ARM64 各一台 fnOS 设备完成安装、升级、卸载和内置 Node 26 启动测试。

## 9. 验收标准

### 9.1 安装与入口

- 在 fnOS `>= 1.1.3100` 的 x86_64 和 ARM64 设备上均可通过应用中心安装对应架构的 `.fpk`。
- 安装后内置运行时执行 `node --version` 必须返回 `v26.15.0`，启动不依赖 fnOS 的 `nodejs_v22` / `nodejs_v24`。
- 安装单个 fpk 后，应用卡片显示 `IT Toolbox`，点击后在 fnOS 桌面窗口内打开 `/app/it-toolbox`，页面无 404、白屏或资源加载错误。
- 目标 fnOS 版本支持多入口时，外部入口在浏览器新标签页打开 `/app/it-toolbox`，页面无 404、白屏或资源加载错误。
- 目标 fnOS 版本只显示一个入口时，“在浏览器打开”按钮可打开同一地址；该兜底行为在真机测试记录中明确标注。
- 应用运行在 `ittoolbox` 包用户下，不监听 TCP 端口，只存在 `${TRIM_APPDEST}/app.sock`。
- 未携带 `X-Trim-Userid` 访问受保护 API 返回 401；通过统一网关访问正常。

### 9.2 功能完整性

- 工具注册表数量为 148，12 个分类数量与上游 v1.6.0 一致。
- 断网状态下，128 个本地工具全部可打开并完成核心操作。
- 断网时，网络工具显示明确网络错误，页面不崩溃、不丢失输入。
- 联网时，8 个网络工具均能返回正确结果；DNS 至少支持 A/AAAA/MX/TXT/CNAME/NS/SOA。
- AI 未配置时 12 个 AI 工具显示统一引导；配置 OpenAI 兼容服务后，12 个工具均能完成一次请求。
- 收藏、历史、最近使用在刷新后保留；同一浏览器切换 fnOS 用户后数据互不混淆。
- 主题、语言、全局搜索、`Ctrl/Cmd + K`、移动端抽屉导航正常。

### 9.3 网络与安全

- 普通用户访问 `127.0.0.1`、RFC1918、`.local`、云元数据地址均被拒绝。
- 管理员开启局域网模式后可访问 NAS 局域网 HTTP/TLS 服务，但云元数据地址仍被拒绝。
- 重定向到内网地址、DNS 解析到混合公网/内网地址、超大响应、超时请求均按预期拒绝或截断。
- 静态资源目录穿越、API 路径穿越、伪造 UID Header、跨站写请求均无法成功。
- 静态包、日志、API 响应和错误信息中不存在 AI API Key。
- 本地工具运行期间浏览器网络面板无外部请求。

### 9.4 生命周期与升级

- `start` 幂等，重复启动不会产生双进程；启动失败会写入可读错误。
- `stop` 后进程、PID 和 Socket 清理干净；残留 PID 或 Socket 时可自恢复。
- `status` 在运行和停止状态下分别返回 0 和 3。
- 升级后配置、收藏、历史和最近使用保留；配置 schema 迁移可重复执行。
- 卸载默认保留配置；勾选删除数据后清理配置和运行数据。

### 9.5 质量门禁

- 类型检查、Lint、单元测试、服务端 API 测试、Playwright e2e 全部通过。
- x86 与 ARM 包均校验 Node 26.15.0 版本、`libatomic.so.1` 可加载和应用健康检查通过。
- x86_64 与 ARM64 真机测试记录写入 `test log.md`。
- 签名包与源码 tag、`manifest.version`、`CHANGELOG.md` 一致。

## 10. 测试计划

| 层级 | 范围 | 关键用例 |
| --- | --- | --- |
| 单元测试 | 上游 core、SSRF 校验、配置解析、缓存、错误归一化 | 公私网地址、IPv4/IPv6 映射、重定向、配置迁移 |
| 服务端集成测试 | 全部 `/api/*` 路由 | 正常响应、参数错误、超时、上游 5xx、无 Header 401、普通用户 403；内置 Node 26 启动 |
| 浏览器 e2e | 子路径部署、搜索、分类、本地工具、收藏历史 | `/app/it-toolbox/` 下无 404；本地工具零外联；AI 未配置状态 |
| 安全测试 | 代理、Headers、SSL、DNS 重绑定 | 内网/回环/元数据拒绝、管理员模式边界、Header 注入、路径穿越 |
| 兼容测试 | fnOS 桌面、飞牛 App、Chrome/Safari/Firefox | 单包双入口、`iframe` 桌面窗口、`url` 新标签页、文件选择、下载、移动端布局 |
| 真机生命周期 | 安装、启动、停止、配置、升级、卸载 | 幂等、失败回滚、日志轮转、数据保留 |

## 11. 里程碑

| 阶段 | 交付物 | 完成标准 |
| --- | --- | --- |
| M0 基线冻结 | 上游 fork、PRD、安全边界、版本策略 | 仓库可构建上游前端，确定适配清单 |
| M1 fnOS 骨架 | `fnos/` 包目录、内置 Node 26 运行时、统一网关、静态资源子路径、单包双入口骨架 | 本机与 fnOS 真机可通过两种方式打开首页，运行时为 Node 26.15.0 |
| M2 工具完整迁移 | 148 个工具、搜索、主题、语言、用户命名空间 | 128 个本地工具离线通过 |
| M3 网络与安全 | 8 个网络工具、SSRF、LAN 模式、缓存、限流 | 安全用例与网络工具验收通过 |
| M4 AI 与配置 | 12 个 AI 工具、OpenAI 兼容配置、热加载 | 未配置和已配置两种路径均通过 |
| M5 打包发布 | 生命周期、CI、x86/ARM 单包双入口签名包、Node 26 运行时校验、文档、双架构真机报告 | 可发布 signed `.fpk` 和完整测试记录 |

## 12. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 上游工具或路由改动导致适配失效 | 工具 404 或 API 不兼容 | 按 Release Tag 同步；集中 API 基路径；CI 校验 148 工具和 API 契约 |
| 统一网关子路径导致资源或路由错误 | 页面白屏、API 404 | 从 M1 起只在 `/app/it-toolbox/` 下测试；禁止根路径硬编码 |
| 外部网络服务在部分地区不可达 | IP、WHOIS、汇率等失败 | 系统 DNS 优先、HTTPS 主备数据源、明确超时和错误提示、内存缓存 |
| AI 供应商协议差异 | 部分模型返回格式异常 | 保持上游宽松解析；不强制 JSON Mode；配置页提供兼容示例 |
| 局域网模式扩大攻击面 | 普通用户探测内网 | 默认关闭；服务端按会话管理员身份校验；云元数据永久封禁；DNS 重绑定防护 |
| 内置 Node 26 运行时或 `libatomic` 缺失 | 应用启动失败 | 安装和启动时校验 `v26.15.0` 与 `LD_LIBRARY_PATH`；CI 校验二进制、许可文件和依赖库；x86/ARM 真机测试 |
| fnpack 版本或版本号差异 | 安装失败或同版本跳过 | CI 固定 fnpack 版本；版本号严格递增；x86/ARM 分别打包并真机验证 |
| 目标 fnOS 只渲染一个桌面入口 | 外部入口不可直接点击 | 单包保留双入口配置；优先增加应用内“在浏览器打开”按钮，仍不可用时构建双变体兜底 |
| `iframe` 限制文件下载或选择 | 图片/文件类工具体验下降 | 提供 `url` 外部入口作为完整浏览器能力入口，并在真机分别验证 |
| 本地存储跨用户串数据 | 用户看到他人的收藏/历史 | localStorage 按 fnOS UID 命名空间隔离 |

## 13. 待确认项（不阻塞开发）

1. 应用图标是否需要专门设计一个 fnOS 商店版本。
2. 首发是仅提供签名 `.fpk` 手动安装，还是同步提交 fnOS 应用商店审核。
3. P1 是否需要把收藏、历史和最近使用做服务端跨设备同步。

默认决策：应用显示名使用 `IT Toolbox`；先产出签名 `.fpk` 并完成真机验收；v1.0 不做服务端状态同步。

## 14. 参考依据

- 上游项目：<https://github.com/Zoroaaa/it-toolbox>
- 上游架构与 API：`docs/ARCHITECTURE.md`、`docs/API.md`、`src/registry.ts`、`functions/app.ts`
- fnOS 开发文档镜像：<https://github.com/ckcoding/fnnas-docs>
- fnOS 关键规范：`docs/core-concepts/manifest.md`、`runtime.md`、`app-entry.md`、`gateway-registration.md`、`privilege.md`、`resource.md`、`wizard.md`、`framework.md`、`environment-variables.md`
- fnOS 打包与发布：`docs/examples/native.md`、`docs/cli/fnpack.md`、`docs/cli/appcentercli.md`、`docs/quick-started/app-signing.md`、`docs/quick-started/publish-application.md`

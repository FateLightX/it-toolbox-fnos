# IT Toolbox for fnOS v1.6.0

首个 fnOS 原生版本，基于上游 IT Toolbox v1.6.0，保留 148 个开发者工具。

## 本次内容

- 内置 Node.js 26.15.0 与 `libatomic.so.1`，不依赖 fnOS Node.js 应用。
- 桌面只注册一个 `IT Toolbox` iframe 图标，应用内提供“在浏览器打开”。
- 统一网关 `/app/it-toolbox`，通过 Unix Socket 与 fnOS 登录态对接。
- 支持 AI OpenAI 兼容配置、管理员局域网模式和 NAS 侧网络工具。
- 修复 IPv6 SSRF 绕过、fnOS 用户状态刷新丢失、静态资源异常回退和 PID 复用风险。
- 同时提供 x86_64 与 ARM64 构建，并附带合并后的 `SHA256SUMS`。

## 安装说明

下载与 NAS 架构匹配的 `.fpk`，在 fnOS 应用中心手动安装。当前产物为 `--nosign` 调试包；正式上架需要配置开发者证书并签名。

## 校验

下载 `it-toolbox-1.6.0-<arch>.fpk` 与 `SHA256SUMS` 后，在同一目录执行：

```bash
sha256sum -c SHA256SUMS
```

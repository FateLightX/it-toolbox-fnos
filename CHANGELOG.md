# Changelog

## v1.6.0

- 首次发布 IT Toolbox for fnOS。
- 完整迁移上游 v1.6.0 的 148 个工具。
- 新增 fnOS 统一网关、单个 `iframe` 桌面入口、应用内浏览器打开按钮和 Node.js 26.15.0 内置运行时。
- 将 Cloudflare Worker API 迁移为 NAS 侧 Node API。
- 新增 AI OpenAI 兼容配置、局域网管理员模式、SSRF 和 DNS 重绑定防护。
- 新增 x86_64 / ARM64 GitHub Actions fpk 构建。
- 加固 IPv6 SSRF、静态资源、AI 调用、汇率参数与 fnOS 进程生命周期，并修复用户收藏/历史刷新丢失。
- GitHub Actions 在双架构构建完成后自动创建或更新 GitHub Release，并上传 fpk 与合并校验和。

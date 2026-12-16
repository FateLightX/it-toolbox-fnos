# 安全说明

- 服务只监听 `${TRIM_APPDEST}/app.sock`，不暴露独立 TCP 端口。
- 受保护 API 依赖 fnOS 网关注入的 `X-Trim-Userid` 等 Header。
- 默认只允许公网 HTTP/HTTPS 目标，阻止回环、RFC1918、链路本地、组播和云元数据地址。
- 管理员可在应用设置中开启局域网检测，服务端仍按每个请求校验 `X-Trim-Isadmin`。
- 每次重定向都会重新解析和校验目标，域名解析结果绑定到实际连接地址。
- API Key 只写入 `${TRIM_PKGETC}/config.json`，权限 600，不返回前端，不写日志。
- 日志记录请求方法、路径、状态和耗时，不记录请求体、响应体、Cookie 或 Authorization。

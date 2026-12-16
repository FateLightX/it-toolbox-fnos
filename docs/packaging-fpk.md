# fnOS FPK 打包说明

## 产物

- `it-toolbox-<version>-x86.fpk`
- `it-toolbox-<version>-arm.fpk`

每个架构包都内置对应架构的 Node.js 26.15.0 运行时、`libatomic.so.1` 和单个 `iframe` 桌面入口，应用内提供“在浏览器打开”按钮，不需要安装 fnOS Node.js 依赖应用。

## 本地构建

```bash
pnpm install --frozen-lockfile
node scripts/build-fpk.mjs x86
```

脚本会依次完成前端构建、服务端单文件打包、Node 26 运行时下载校验、静态资源复制、fnpack 打包和 SHA-256 生成。

## 签名

本地调试使用无签名包：

```bash
FNPACK_SIGN=0 node scripts/build-fpk.mjs x86
```

正式发布前导入开发者证书，然后使用：

```bash
FNPACK_SIGN=1 node scripts/build-fpk.mjs x86
```

私钥和证书不得提交到仓库。

## 验证

```bash
LD_LIBRARY_PATH=fnos/app/server/runtime/lib fnos/app/server/runtime/bin/node --version
bash -n fnos/cmd/*
node --check scripts/build-fpk.mjs
```

安装后在 fnOS 应用中心或使用 `appcenter-cli install-fpk` 验证安装、启动、停止、升级和卸载。

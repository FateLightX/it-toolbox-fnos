# 上游同步

上游为 `Zoroaaa/it-toolbox`。当前基线是 v1.6.0（`7ca9e49`）。

同步步骤：

1. `git fetch upstream`
2. 合并目标 Release Tag，不直接合并未发布 main。
3. 重点检查 `vite.config.ts`、`src/main.tsx`、`src/lib/api.ts`、`src/store/app.ts`、`index.html`。
4. 运行 `pnpm check` 和 `pnpm build:fnos`。
5. 检查工具总数仍为 148，网络 API 和 AI API 契约未变。
6. 更新 `CHANGELOG.md` 和本文件的基线 commit。

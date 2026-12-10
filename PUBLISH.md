# 发布到 dsh-market —— 已迁移

> ⚠️ 本文件是早期速记，内容已过期（例如“包名未被占用”“必须 bypass-2FA token”等结论
> 与实际情况不符）。**请以 [`docs/PUBLISHING.md`](docs/PUBLISHING.md) 为准。**

最新清单覆盖：构建与自测、npm 真终端发布与 `0.0.0-stage` 暂存发布机制、2FA 通行密钥、
GitHub Release、首次收录进 dsh-market 的条目模板与 PR 流程、CI 排队/审批节奏、
发布后核验与踩坑速查表。

一句话现状（2026-12-10）：

- npm：`dsh-inventor-mcp@1.3.0` 已发布，`latest` 指向 1.3.0；
- 市场：条目已合并，详情页 <https://awesome-dsh-plugin.com/p/mikou2005/inventor-mcp/> 可访问；
- 后续版本只需升 `version` 后重新 publish，市场自动同步，无需再提 PR。

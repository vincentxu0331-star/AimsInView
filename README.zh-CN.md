# AimsInView

[English](README.md) · 简体中文

AimsInView 是一款本地优先的个人成长应用，用来安排任务、记录想法和回顾进度。它可以在浏览器里使用，也可以安装为渐进式网页应用（PWA）。

**[在线体验 AimsInView](https://personal-growth-vx.pages.dev/)** · [报告问题或提出建议](https://github.com/vincentxu0331-star/AimsInView/issues)

## 主要功能

- **规划每天的任务。** 添加任务、分配分类和跟踪状态。可切换到过去或未来的日期补记或提前安排。「长期任务」列出即将到来的已安排任务。
- **设置重复计划。** 支持每日、自选星期、每月指定日期或固定天数间隔。编辑时可以同时更新后续任务。删除时可以只删本次或删除整个系列。删除整个系列会永久移除其历史记录，包括已完成的记录和由延期产生的任务。
- **记录想法和截止时间。** 保存随手记、把笔记转成任务、添加截止倒计时，也可以使用任务模板。
- **回顾进度。** 查看完成率、分类统计和完成热力图。已跳过、已移除的任务及延期前的原记录不计入完成率。
- **离线使用和备份。** 首次在线加载后，只要应用缓存仍在，已安装的应用就能离线打开。可在设置中导出或恢复 JSON 备份。配置同步后，也可通过同一账号在不同设备之间同步记录。

## 安装应用

在要使用的设备上打开[在线应用](https://personal-growth-vx.pages.dev/)。

| 设备 | 安装方式 |
| --- | --- |
| Mac · Safari | 在 macOS Sonoma 14 或更新版本上，选择「文件 → 添加到程序坞」。 |
| Mac · Chrome | 点击地址栏的安装图标，或在 Chrome 菜单中选择安装应用。 |
| iPad 或 iPhone · Safari | 选择「分享 → 添加到主屏幕」。如果出现「作为网页 App 打开」，请开启。 |

安装后先在线打开一次。正式网站和本地预览各自保存浏览器数据。要迁移数据，请在原地址导出 JSON 备份，再到目标地址恢复。备份以明文保存个人记录，请妥善保管。

## 在本地运行

需要 Node.js 22.12 或更新版本。在仓库根目录执行：

```bash
npm ci
npm run build
npm run preview
```

打开 [http://localhost:4173](http://localhost:4173/)。这是本机预览地址。开发时如需自动更新页面，执行 `npm run dev` 并打开 [http://localhost:5173](http://localhost:5173/)。两个端口分别存储数据。按 **Ctrl+C** 可停止服务器。

## 测试

```bash
npm test -- tests/*.test.ts
npm run build
npx playwright install webkit
npm run test:e2e
```

端到端测试使用本机 Chrome 和 Playwright WebKit。测试前请停止占用 4173 端口的预览，让 Playwright 启动自己的服务器。

## 部署与同步

- **网站托管。** 运行 `npm run build`，将生成的 `dist/` 目录发布到 Cloudflare Pages 等支持 HTTPS 的静态托管服务。保持正式地址稳定，已有用户就能继续从原地址访问浏览器里的记录。
- **可选的 Supabase 同步。** 应用 [`supabase/migrations/`](supabase/migrations/) 中的基础迁移，配置登录账号，然后参照 [`.env.example`](.env.example) 设置项目地址和公开密钥再构建。管理员凭据留在服务端。在各设备打开「设置 → 跨设备同步」，查看同步预览后再启用。
- **增量同步。** 第三份 Supabase 迁移加入了增量协议。按账号启用和回退的步骤见[增量同步指南](docs/incremental-sync.md)。

更多日常操作、备份细节和隔离同步测试步骤，见[详细使用指南](docs/user-guide.zh-CN.md)。

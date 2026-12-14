# Agent-Work-Hub 项目规则与长期记忆

## 项目定位

AWH 是本地优先的插件化个人智能体桌面工作台。产品规划见 [项目规划书](docs/Project%20Plan.md)。

## 目录结构

```text
Agent-Work-Hub/
├─ frontend/        # Vue 工作台、应用市场和标签页
├─ backend/         # Electron 主进程、预加载脚本与本地服务
├─ apps/            # 官方独立应用源码，每个应用一个子目录
├─ packages/        # AWH SDK、共享类型、应用规范与公共组件
├─ resources/       # 软件图标和安装包资源
├─ scripts/         # 构建与自动化脚本
├─ tests/           # 集成测试与端到端测试
├─ docs/            # 项目规划、架构设计与接口说明
│  └─ images/       # 文档配图
├─ AGENTS.md        # Codex 项目级规则与长期记忆
├─ README.md        # 项目入口说明
└─ .gitignore       # Git 忽略规则
```

## 技术架构（长期记忆）

- **桌面与交付**。采用 Electron + TypeScript。pnpm workspace 管理模块，electron-vite 构建，electron-builder 打包。首版通过 GitHub Releases 分发 Windows x64 安装包，核心功能离线可用。
- **模块边界**。`frontend/` 使用 Vue 3 + Pinia 构建工作台。`backend/` 管理 Electron 主进程、预加载脚本和 Node.js 本地服务（`utilityProcess`），通过受限的 Electron IPC 通信。
- **官方独立应用**。源码统一放在仓库的 `apps/<id>/`，通过 `packages/` 中的 SDK 使用平台能力，业务页面和逻辑随应用独立构建。打包时将构建产物放入安装目录的 `resources/builtin-apps/<id>/`。
- **工作空间**。每次打开一个本地目录。其 `.awh/` 下的 `config/` 存 JSON 配置，`apps/` 存用户应用，`data/<id>/` 存各应用的 SQLite 数据。软件升级不覆盖用户数据。
- **应用市场**。统一扫描 `resources/builtin-apps/` 和 `.awh/apps/`。官方、自建和智能体生成的应用遵守相同的 `manifest.json`、`main.js` 和 AWH SDK 规范。扫描只校验和登记，不执行脚本。
- **运行与卸载**。首次加载或代码、来源、权限变化时须由用户授权。应用在隔离的 WebContentsView 中运行，仅通过 SDK 访问授权能力。卸载时停止任务、撤销授权、移除入口，保留市场条目、应用文件和数据。
- **智能体与密钥**。本地服务统一调用模型。应用不得直接访问 Node.js、原始 IPC、数据库或密钥。设备信任记录和密钥独立于工作空间，跨应用写入须获目标应用授权和用户确认。

## 文档与配置

- 项目设计、接口说明和架构决策放在 `docs/`，配图统一放在 `docs/images/`，使用相对路径引用。
- 环境变量应放在对应目录的本地 `.env` 文件中，不提交真实密钥。

## 开发工作流

- 开始任务前阅读本文件，完成架构变更后同步更新本文件。
- 首版在仓库根目录执行 `pnpm dev`。内置应用由 `scripts/apps.mjs` 独立构建到 `build/builtin-apps/`，修改后运行 `pnpm apps` 并重启客户端。
- 验证顺序为 `pnpm check`、`pnpm test`、`pnpm build`、`pnpm e2e`。桌面回归测试使用独立临时工作空间。通过 `pnpm release:win` 生成本地安装包，默认不发布。
- 默认开发分支为 `main`。
- 功能开发优先使用短生命周期的 `feature/*` 分支，并通过 Pull Request 合并。
- 使用清晰的 Conventional Commits 提交信息。

## 仓库信息

- GitHub 远程仓库：`https://github.com/huqiwei123/Agent-Work-Hub.git`

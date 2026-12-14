# Agent-Work-Hub 项目规则与长期记忆

## 项目定位

这是一个采用前后端分离架构开发的个人智能体工作台。

## 目录结构

```text
Agent-Work-Hub/
├─ frontend/        # 前端应用，负责用户界面与交互
├─ backend/         # 后端应用，负责 API、业务逻辑和数据访问
├─ docs/            # 项目文档与接口说明
├─ AGENTS.md        # Codex 项目级规则与长期记忆
├─ README.md        # 项目入口说明
└─ .gitignore       # Git 忽略规则
```

## 架构约定

- 仓库采用 Monorepo 形式，但 `frontend/` 与 `backend/` 是两个独立应用。
- 前后端通过 HTTP API 或 WebSocket 通信。
- 前端、后端可以分别安装依赖、运行、测试、构建和部署。
- 前端代码只放在 `frontend/`，后端代码只放在 `backend/`。
- 项目设计、接口说明和架构决策放在 `docs/`。
- 环境变量应放在对应目录的本地 `.env` 文件中，不提交真实密钥。

## 开发工作流

- 开始任务前阅读本文件，完成架构变更后同步更新本文件。
- 默认开发分支为 `main`。
- 功能开发优先使用短生命周期的 `feature/*` 分支，并通过 Pull Request 合并。
- 使用清晰的 Conventional Commits 提交信息。

## 仓库信息

- GitHub 远程仓库：`https://github.com/huqiwei123/Agent-Work-Hub.git`

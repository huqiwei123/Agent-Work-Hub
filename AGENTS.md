# Agent-Work-Hub 项目规则

## 项目定位

这是一个采用前后端分离架构开发的个人智能体工作台。

## 目录结构

```text
Agent-Work-Hub/
├─ frontend/        # 前端应用
├─ backend/         # 后端 API 与服务
├─ docs/            # 项目文档与长期记忆
├─ .gitignore
├─ AGENTS.md        # Codex 每次处理本项目时优先读取的规则文件
└─ README.md
```

## 开发约定

- 前端代码只放在 `frontend/`。
- 后端代码只放在 `backend/`。
- 项目设计、接口说明和决策记录放在 `docs/`。
- 不要把密钥、令牌或本地环境配置提交到 Git。
- 开始开发任务前，先阅读 `docs/PROJECT_MEMORY.md`。
- 完成结构或架构变更后，同步更新 `docs/PROJECT_MEMORY.md`。

## Git 约定

- 默认开发分支为 `main`。
- 使用清晰的 Conventional Commits 提交信息。
- 功能开发优先使用短生命周期的 `feature/*` 分支，并通过 Pull Request 合并。

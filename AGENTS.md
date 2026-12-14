# Agent-Work-Hub 项目规则

## 项目定位

这是一个采用前后端分离架构开发的个人智能体工作台。

## 目录结构

```text
Agent-Work-Hub/
├─ frontend/        # 前端应用
├─ backend/         # 后端 API 与服务
├─ docs/            # 项目文档
├─ .gitignore
├─ AGENTS.md        # Codex 每次处理本项目时优先读取的规则文件
└─ README.md
```

## 开发约定

- 前端代码只放在 `frontend/`。
- 后端代码只放在 `backend/`。
- 项目设计、接口说明和决策记录放在 `docs/`。
- 不要把密钥、令牌或本地环境配置提交到 Git。
- 开始开发任务前，先阅读本文件中的项目长期记忆与架构约定。
- 完成结构或架构变更后，同步更新本文件中的项目长期记忆与架构约定。

## 项目长期记忆

### 当前项目结构

项目采用单仓库管理前后端，前后端分离开发与部署：

```text
Agent-Work-Hub/
├─ frontend/        # 前端应用，负责用户界面与交互
├─ backend/         # 后端应用，负责 API、业务逻辑和数据访问
├─ docs/            # 项目文档与接口说明
├─ AGENTS.md        # Codex 项目级规则与长期记忆
├─ README.md        # 项目入口说明
└─ .gitignore       # Git 忽略规则
```

### 架构约定

- 仓库采用 Monorepo 形式，但 `frontend/` 与 `backend/` 是两个独立应用。
- 前后端通过 HTTP API 或 WebSocket 通信。
- 前端、后端可以分别安装依赖、运行、测试、构建和部署。
- 环境变量应分别放在对应目录的本地 `.env` 文件中，不提交真实密钥。
- GitHub 远程仓库为 `https://github.com/huqiwei123/Agent-Work-Hub.git`。

## Git 约定

- 默认开发分支为 `main`。
- 使用清晰的 Conventional Commits 提交信息。
- 功能开发优先使用短生命周期的 `feature/*` 分支，并通过 Pull Request 合并。

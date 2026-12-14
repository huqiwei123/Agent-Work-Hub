# Agent-Work-Hub 项目长期记忆

> 本文件记录稳定的项目背景、目录约定和重要架构决策，供后续开发任务持续参考。

## 当前项目结构

项目采用单仓库管理前后端，前后端分离开发与部署：

```text
Agent-Work-Hub/
├─ frontend/        # 前端应用，负责用户界面与交互
├─ backend/         # 后端应用，负责 API、业务逻辑和数据访问
├─ docs/            # 项目文档、接口说明和长期记忆
├─ AGENTS.md        # Codex 项目级指引
├─ README.md        # 项目入口说明
└─ .gitignore       # Git 忽略规则
```

## 架构约定

- 仓库采用 Monorepo 形式，但 `frontend/` 与 `backend/` 是两个独立应用。
- 前后端通过 HTTP API 或 WebSocket 通信。
- 前端、后端可以分别安装依赖、运行、测试、构建和部署。
- 环境变量应分别放在对应目录的本地 `.env` 文件中，不提交真实密钥。

## 当前状态

- GitHub 远程仓库：`https://github.com/huqiwei123/Agent-Work-Hub.git`
- 默认分支：`main`
- 前后端目录已创建，等待具体技术栈初始化。

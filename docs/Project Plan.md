# Agent Work Hub 项目规划书

### 项目概述

descriptiong: A workspace for people and AI agents to work together.

Agent Work Hub（AWH）是一个Local-first（本地优先）的插件化桌面应用，是一个可扩展个人智能体办公平台。平台提供统一的应用运行环境、应用开发规范、智能体服务和应用市场。
由用户在本地部署、数据由用户自己掌握、支持第三方应用自由扩展的个人智能体工作平台
用户可以根据自身需求，从应用市场中安装、使用、配置、更新和卸载独立应用，也可以按照平台提供的统一开发规范，自行开发应用并打包上传至应用市场，供自己或其他用户使用。
平台通过标准的应用接口，使不同应用能够共享平台公共能力，并借助智能体实现跨应用协作与办公自动化。

![AWH 本地应用发现、加载与卸载流程](images/技术架构图.png)

软件目录：
```text
C:\Program Files\Agent Work Hub\
│
├── Agent Work Hub.exe
├── resources/
│   ├── app.asar
│   └── builtin-apps/                 # 官方内置应用
│       ├── work-planner/
│       ├── smart-notes/
│       ├── file-manager/
│       └── ai-assistant/
│
└── ...
```
资源目录：
```text
MyWorkspace/
│
├── .awh/                              # AWH 核心工作空间
│   │
│   ├── config/                        # 平台配置
│   │   ├── settings.json              # 系统设置
│   │   ├── workspace.json             # 工作空间配置
│   │   ├── layout.json                # 工作台布局
│   │   ├── hotkeys.json               # 快捷键配置
│   │   └── enabled-apps.json          # 已加载应用列表
│   │
│   ├── apps/                          # 用户自行添加的应用
│   │   ├── personal-finance/
│   │   │   ├── manifest.json
│   │   │   ├── main.js
│   │   │   ├── styles.css
│   │   │   └── icon.svg
│   │   │
│   │   └── my-custom-app/
│   │       ├── manifest.json
│   │       ├── main.js
│   │       └── icon.svg
│   │
│   ├── data/                          # 应用业务数据
│   │   ├── work-planner/
│   │   │   ├── data.db
│   │   │   └── settings.json
│   │   │
│   │   ├── smart-notes/
│   │   │   └── data.db
│   │   │
│   │   └── personal-finance/
│   │       └── data.db
│   │
│   ├── agents/                        # 智能体
│   ├── skills/                        # 智能体技能
│   ├── mcp/                           # MCP 服务配置
│   ├── themes/                        # 主题
│   ├── permissions/                   # 权限记录
│   ├── cache/                         # 缓存
│   └── logs/                          # 日志
│
├── Documents/                         # 用户文档
├── Projects/                          # 用户项目
└── Attachments/                       # 用户附件
```

### 项目定位（项目愿景、核心价值）

产品方向：一个多功能和借助智能体实现自动化和高效办公的个人平台，目前定位为个人使用，后续考虑扩展到一个团队使用的智能体工作平台，当前仅考虑个人用户使用，该平台具备一个应用市场，独立用户可以从这个应用市场上加载独立的应用，并安装到这个个人平台上，在工作期间可以使用这个平台上的所有独立的应用进行办公，一个用户可以自由组合自己的办公环境。

- 我为什么突然想做这个项目？
- 目前的工作方式存在哪些让我不满意的地方？
- 现有的软件为什么无法满足我的需求？
- 这个项目最核心的价值是什么？
- 它是一个个人使用的工具，还是未来希望对外提供的产品？
- 如果半年后这个项目开发成功了，我的工作方式会发生什么变化？
- 如果只能保留一个功能，我会保留什么？

### 需求分析（用户画像、使用场景）

1. 平台支持在应用市场上上传用户自己的应用脚本（应用脚本必须符合平台对应用的统一规范），用户将自己的应用脚本打包好之前上传到平台上，平台就能根据统一的规范在平台的市场上进行注册和安装，然后出现在平台的市场上，之后提供给用户加载到平台上并使用

2. 内置一个开发智能体，智能体配置了本软件的编程和接口规范，用户只需要提出新的应用需求，智能体就能够为用户开发一个适配本软件的独立应用，并加载到市场中，提供给用户加载和使用

### 产品规划（功能清单、MVP范围）

### 交互设计（页面原型、操作流程）

- 主页（欢迎总览界面）

### 技术架构（技术选型、系统架构）

首版采用本地优先的插件化桌面架构。AWH 主程序管理工作空间、应用市场和权限，独立应用负责具体业务。用户安装一个桌面软件即可离线使用核心功能。

| 模块 | 技术选型 | 职责 |
| --- | --- | --- |
| 桌面与界面 | Electron、TypeScript、Vue 3、Pinia | 管理窗口、工作台和应用标签页 |
| 本地服务 | Node.js、utilityProcess、SQLite、JSON | 读写业务数据和配置，统一调用模型 |
| 应用市场 | Chokidar、JSON Schema、Ajv | 扫描内置目录和 `.awh/apps/`，校验清单并登记应用 |
| 运行隔离 | WebContentsView、preload、contextBridge、Electron IPC | 隔离应用视图，通过 AWH SDK 提供授权能力 |
| 构建发布 | pnpm workspace、electron-vite、electron-builder | 打包 Windows x64 安装程序，通过 GitHub Releases 分发 |

- **工作空间**。一次打开一个目录，`.awh/config/` 保存配置，`.awh/apps/` 存放用户应用，`.awh/data/<id>/` 分应用保存数据。
- **应用加载**。官方、用户自建和智能体生成的应用共用 `manifest.json`、`main.js` 和 AWH SDK。发现时只登记，用户授权后才能运行。代码或权限变化需重新确认。
- **应用卸载**。停止任务、撤销授权并移除工作台入口。市场条目、应用文件和业务数据默认保留，可重新加载。

### 工程规划（开发规范、测试与部署方案）

### 开发计划（版本规划、里程碑）

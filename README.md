<div align="center">
  <img src="docs/images/awh-logo.png" width="100" height="100" alt="AWH">
  <h1>Agent Work Hub</h1>
  <p><strong>本地优先的个人智能体工作台</strong></p>
  <p>把待办拖进日历，把常用工具放在手边。需要帮忙时，让助手先拟一份计划。</p>
  <p>
    <a href="package.json"><img src="https://img.shields.io/badge/preview-0.1.0-305BEC" alt="预览版 0.1.0"></a>
    <img src="https://img.shields.io/badge/Electron-45-334155?logo=electron" alt="Electron 45">
    <img src="https://img.shields.io/badge/Vue-3-237A57?logo=vuedotjs&amp;logoColor=white" alt="Vue 3">
    <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript">
  </p>
  <p>
    <a href="#快速开始"><strong>快速开始</strong></a> ·
    <a href="#内置应用">内置应用</a> ·
    <a href="#智能体与文件中心">智能体</a> ·
    <a href="#本地应用">本地应用</a> ·
    <a href="https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md">使用指南</a> ·
    <a href="#开发与贡献">参与开发</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/awh-home-dark.jpg">
  <img src="docs/images/awh-home-light.jpg" width="100%" alt="AWH 工作台。左侧时间轴正在进行「绘制首页原型」，右侧待办按紧急、重要、一般分组。">
</picture>

<p align="center"><sub>开发预览 · 截图使用示例数据。下文介绍的部分功能尚未合入 develop 分支。</sub></p>

## 快速开始

AWH 在桌面上运行，任务、笔记和应用数据保存在你选择的本地工作空间。**管理待办、写笔记和安排日程都可以离线完成**，无需配置模型或单独部署数据库。

从源码运行前，请准备好 Git 和 pnpm 11.25.0。推荐使用 Node.js 26，首次安装依赖需要联网。

```bash
git clone --branch develop https://github.com/huqiwei123/Agent-Work-Hub.git
cd Agent-Work-Hub
pnpm install --frozen-lockfile
pnpm dev
```

看到左下角的「开发预览」就可以开始了。默认工作空间是系统「文档」目录下的 `AWH Dev Workspace`，可在「设置 → 工作空间」中切换。

**试着安排一件事。** 在「待办清单」点「添加待办」，写下「整理用户反馈」。把它拖到左侧下午两点，再把任务块下边缘拖到三点。临时有事？把它拖回清单，任务还在，时间就空出来了。

## 内置应用

当前开发预览包含 **11 款官方应用**，从左侧「我的应用」直接打开。点击应用名称可跳到下方的功能介绍。

| 应用名称 | 主要功能 | 试一试 |
| :---: | --- | --- |
| <img src="docs/images/apps/plan.png" width="36" alt=""><br>[工作规划](#工作规划) | 切换日、周、月视图，按优先级整理待办，拖动任务调整时间。 | 打开周历，在右侧「待安排」中点击「智能排程」，预览本周安排后确认。 |
| <img src="docs/images/apps/routine.png" width="36" alt=""><br>[习惯打卡](#习惯打卡) | 按指定日期或每周次数设定目标，用打卡、计数或计时记录进度，回顾达标情况。 | 设定每周阅读三天、每次 20 分钟的目标，从组件台开始计时。 |
| <img src="docs/images/apps/notebook.png" width="36" alt=""><br>[笔记本](#笔记本) | 用分块编辑器写每日笔记，插入图片、清单和子页面，通过反向引用查找关联文档。 | 在会议纪要里输入 `/白板`，插入一张会后还能继续编辑的流程图。 |
| <img src="docs/images/apps/ideas.png" width="36" alt=""><br>[灵感收集](#灵感收集) | 收藏网页、图片、文字和代码片段，用标签和收藏夹整理，支持导入浏览器书签。 | 粘贴一篇文章的链接，提取正文并加上标签，离线时也能搜索。 |
| <img src="docs/images/apps/reader.png" width="36" alt=""><br>[信息订阅](#信息订阅) | 聚合 RSS、Atom 和 JSON Feed，分组阅读，收藏文章或加入稍后阅读。 | 选中一段文字，点击「划线摘录」，写下批注后导出为 Markdown。 |
| <img src="docs/images/apps/whiteboard.png" width="36" alt=""><br>[灵感白板](#灵感白板) | 用便签、形状、图片和连线绘制思维导图或流程图，可导出 PNG、SVG 或可编辑的 JSON。 | 打开「流程图」模板，拖动「执行步骤」节点，连线会跟着移动。 |
| <img src="docs/images/apps/projects.png" width="36" alt=""><br>[项目管理](#项目管理) | 在看板、列表、时间线和概览中跟踪任务，管理负责人、里程碑与前置任务。 | 在时间线上拖动任务调整日期，留意提示排期冲突的橙色虚线。 |
| <img src="docs/images/apps/devtools.png" width="36" alt=""><br>[开发工具箱](#开发工具箱) | 在本机格式化 JSON 和 SQL、对比文本、测试正则表达式、转换时间戳或生成二维码。 | 粘贴一段 JSON，在树形视图中找到嵌套字段，复制它的路径。 |
| <img src="docs/images/apps/ledger.png" width="36" alt=""><br>[个人记账](#个人记账) | 在多个账户间记录收支和转账，按分类设置月度预算，管理周期账单并对账。 | 导入 CSV 或 XLSX 账单，核对重复项，再把一笔消费分摊到多个分类。 |
| <img src="docs/images/apps/browser.png" width="36" alt=""><br>[浏览器](#浏览器) | 在工作台内浏览网页或使用必应搜索。网站允许时，登录状态按工作空间保留在本机。 | 提交受支持的 HTTPS 登录表单后，选择「在密码箱中查看」，核对账号再保存。 |
| <img src="docs/images/apps/vault.png" width="36" alt=""><br>[密码箱](#密码箱) | 用独立主密码加密保存账号和密码，支持生成密码、搜索和复制。切走或闲置五分钟后自动锁定。 | 点击「新建账号」生成密码。请妥善保管主密码，忘记后无法找回。 |

从「我的应用」把常用图标拖到时钟下方。想直接看到月历、日程或打卡进度，打开「组件台 → 添加组件」，勾选后一起添加。[查看工作台操作指南 →](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#工作台与组件台)

### 工作规划

- **整理待办**　展开右侧「待安排」，可以看到尚未完成、也没有安排时间的任务。用「紧急、重要、一般」区分先后，再按分类筛选出这次要安排的事项。分类可在「设置 → 应用配置 → 工作规划」中增删。
- **调整日历**　在日视图或周视图中双击空白时段新建日程。拖动任务块可以改时间或移到另一天，拖动上下边缘可以调整时长。时间还没定时，把任务拖回「待安排」即可保留事项并清空时间。
- **批量排程**　切到想安排的日、周或月，点击「智能排程」。AWH 在本机按优先级安排筛选后的待办，避开已有日程和设置的午休时段。确认预览后，工作台、组件台和工作规划会显示同一份安排。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#日程与待办) · [返回应用列表](#内置应用)

### 习惯打卡

- **设定目标**　从模板开始或自定义习惯。早起可以直接打卡，喝水可以按杯计数，阅读可以按分钟计时。频率可选每天、指定星期几或每周任选几天。
- **记录进度**　在应用或「今日打卡」组件里记录。计时可以暂停、继续，完成后点「结束并记录」。忘记打卡时，在「记录」里选中日期补记，也能修改或删除单条记录。
- **回顾与调整**　在「统计」中按 7 天、30 天或全年查看完成情况。每周目标按达标天数计算，同一天多次记录只算一天。可以暂停或归档习惯，提醒仅在 AWH 运行时显示在窗口内。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#习惯打卡) · [返回应用列表](#内置应用)

### 笔记本

- **分块写作**　在正文中输入 `/` 插入标题、任务、引用、代码块、图片或子页面，拖动块左侧的手柄调整顺序。通过右上角的画笔切换封面、纸张和字体。
- **串联资料**　把已有文档插入笔记后，可以从被引用文档的「引用此文档」找到相关笔记。输入 `/白板` 可嵌入当前工作空间的画布，点「打开白板」编辑原图，保存后回到笔记就能看到更新。
- **回顾记录**　「每日笔记」按日期打开当天的文档。「任务」汇总各篇笔记里的清单，勾选后会更新原文，和工作规划的待办分开管理。误删的文档可从「最近删除」恢复。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#笔记本) · [返回应用列表](#内置应用)

### 灵感收集

- **随手保存**　在空白处粘贴文字、链接或图片，也可以直接拖入图片，或导入浏览器导出的 HTML 书签。文字、代码、链接和图片都可以单独做成卡片。
- **离线查找**　对支持的 HTTPS 网页，可提取标题和正文，保存后能离线检索。需要登录或依赖脚本加载的页面，有时只能保留链接。
- **批量整理**　用收藏夹按项目归类，用标签跨项目查找。切换瀑布流或列表后，可以按类型筛选、多选归档，或把选中的卡片和图片一起备份为 JSON。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#灵感收集) · [返回应用列表](#内置应用)

### 信息订阅

- **管理来源**　添加 RSS、Atom 或 JSON Feed 地址，也可以输入网页地址查找订阅源。已有订阅列表可通过 OPML 批量导入，预览时能排除不需要的来源。
- **集中阅读**　按分组浏览未读文章，按 `J` / `K` 切换文章，按 `L` 留到稍后阅读，按 `S` 收藏。打开「全屏阅读」可隐藏导航和列表，离线时可阅读已缓存的正文。
- **保留摘录**　选中文字后点击「划线摘录」，写下自己的想法。可搜索文章与批注，或将摘录和批注导出为 Markdown。取消订阅后，收藏、稍后阅读和有批注的文章仍会保留。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#信息订阅) · [返回应用列表](#内置应用)

### 灵感白板

- **选择起点**　从空白画布开始，或选用思维导图、流程图、头脑风暴和项目复盘模板。比如做复盘时，可把便签分到「继续保持」「遇到的阻力」「下次试试」三栏。
- **整理画面**　双击图形编辑文字，从一个图形拖到另一个图形即可绑定连线。框选多个元素后可以对齐、组合或锁定。按住空格拖动画布，点击小地图可快速跳转。
- **分享和复用**　导出 PNG 或 SVG 用于展示，导出 JSON 可保留图片和连线关系，方便再次编辑。笔记本可以直接引用原画布，移除笔记中的引用会保留白板。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#灵感白板) · [返回应用列表](#内置应用)

### 项目管理

- **拆解项目**　选择产品研发、内容创作等项目模板，设置看板列、每列的任务上限和里程碑。任务可以填写负责人、截止日期和优先级，再用检查清单拆分步骤。
- **跟踪进度**　在看板上拖动任务切换阶段，在列表中批量更新状态。把「设计评审」设为「开发」的前置任务后，时间线会用连线显示先后关系，日期冲突时会出现橙色虚线。
- **检查交付**　在概览中查看逾期和受阻任务、里程碑及负责人工作量。导出 CSV 可分享当前筛选结果，完整项目备份则用 JSON，包含归档任务、讨论记录和依赖关系。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#项目管理) · [返回应用列表](#内置应用)

### 开发工具箱

- **处理结构化数据**　用树形视图查看 JSON、复制字段路径，从样例生成 TypeScript 类型，或在 JSON 与 YAML、TOML、CSV 之间转换。SQL 和 XML 也有独立的格式化工具。
- **检查文本变化**　按行、按词或逐字符对比两段文本。正则工具会高亮匹配内容，显示捕获组和替换预览，方便在批量修改前核对结果。
- **更多工具**　工具箱提供 30 项在本机运行的工具，按 `/` 即可搜索。你可以转换时间戳、预览 Cron 执行时间、生成二维码、压缩图片或检查颜色对比度。应用只保存常用和最近使用的工具记录，所需结果请及时复制或导出。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#开发工具箱) · [返回应用列表](#内置应用)

### 个人记账

- **记录多账户流水**　分别管理现金、银行卡、信用卡和电子钱包。账户之间的转账不计入收支。一笔超市消费可以分摊到食品和日用品两个分类，分摊金额合计须与总额一致。
- **跟踪预算**　按分类设置月度预算，可沿用上月金额。在报表中查看收支趋势和分类占比。房租、订阅费等周期账单到期后，可手动确认入账或跳过。
- **导入与对账**　导入 CSV 或 XLSX 账单时，可以匹配字段和账户、检查重复项并排除个别记录。对账时填写账单截止日期和期末余额，逐笔勾选，差额为零后确认。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/六款内置应用.md#个人记账) · [返回应用列表](#内置应用)

### 浏览器

- **浏览网页**　在地址栏输入域名或完整网址，输入关键词会使用必应搜索。可以前进、后退、刷新或返回主页。普通新窗口链接会在当前视图打开。
- **保留登录状态**　网站允许持久登录时，下次打开同一工作空间可以继续访问。不同工作空间分别保存站点数据。退出 AWH 或锁定密码箱后，网站仍可能保持登录。
- **管理网站数据**　提交支持的 HTTPS 登录表单时，可以选择「在密码箱中查看」，核对网站和账号后再保存。地址栏右侧的「清除浏览数据」会清除当前工作空间在本机的全部网站登录状态、缓存和站点数据，密码箱中的账号会保留。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/浏览器与密码箱.md#访问网站) · [返回应用列表](#内置应用)

### 密码箱

- **设置主密码**　首次使用需要设置至少 12 个字符的独立主密码，用于加密当前工作空间的账号记录。**忘记主密码后无法通过 AWH 找回。**
- **新增与更新**　点击「新建账号」填写网站和用户名，手动输入密码或点「生成」。从浏览器保存登录信息时，如果网站和账号已存在，确认「更新密码」后才会替换原密码，原有名称和备注会保留。
- **查找与锁定**　按名称、网站或账号搜索，也可以只看收藏。查看已保存的密码时，15 秒后会自动隐藏。切换到其他应用、锁屏、休眠或闲置五分钟后，密码箱会自动锁定。

[操作指南](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/浏览器与密码箱.md#管理与保护) · [返回应用列表](#内置应用)

## 智能体与文件中心

**不接模型也能排程。** 在「工作规划」右侧栏打开「AI 助手」，选择「本地排程」。AWH 会根据你的工作时段、午休和已有日程生成草稿，确认后才会写入日历。

在「设置 → 模型连接」中可以接入 Codex、Claude Code 或兼容 Chat Completions 的 API。试试在对应的应用里提问。

| 入口 | 可以这样说 |
| --- | --- |
| 工作规划 → AI 助手 | 把今天的设计评审改到下午三点。 |
| 习惯打卡 → 智能创建 | 每周一、三、五练吉他 20 分钟，晚上八点半提醒我。 |
| 智能体 → 输入 `@` 选择访谈记录 | 按问题归纳这段反馈，每一条附上对应的原话。 |

文件中心把上传的文件保存在当前工作空间。引用文件或选中片段并发送消息后，所选内容会交给模型。**本机运行的 CLI 也可能连接远程服务**，发送前请核对引用范围。[模型连接与文件引用 →](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#智能体与文件中心)

## 本地应用

自己上传或创建的本地应用可以单独安装、卸载和移除。只需一个 JavaScript 文件，就能给工作台添加便签应用。

1. 在「应用市场 → 上传应用」中选择仓库里的 [我的便签.js](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/examples/我的便签.js)。
2. 在「本地应用」找到新卡片，点击「安装」，核对权限后确认。
3. 从「我的应用」打开便签，写一句话并保存。关闭标签再打开，就能看到刚才写的内容。

[开发自己的应用](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/Local%20Apps.md) · [让助手调用应用工具](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/Local%20Apps.md#接入-awh-智能体) · [单独安装 X 订阅](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/使用指南.md#用-x-订阅公开推文)

## 开发与贡献

工作台用 Vue 3 和 Pinia 构建。Electron 主进程负责窗口和权限，本地服务负责 SQLite 存储和模型调用。应用在独立视图中运行，通过 AWH SDK 访问获准的能力。

| 路径 | 内容 |
| --- | --- |
| [frontend/](frontend/) · [backend/](backend/) | 工作台界面、主进程、预加载脚本和本地服务 |
| [apps/](apps/) · [local-apps/](https://github.com/huqiwei123/Agent-Work-Hub/tree/0f054213261c9063f5001db0994b1a941a6c200b/local-apps/) | 官方应用和单独构建的本地应用 |
| [packages/](packages/) | SDK、共享类型、交互组件和清单模板 |
| [scripts/](scripts/) · [resources/](resources/) · [tests/](tests/) | 构建脚本、打包资源和自动化测试 |

<details>
<summary><strong>热更新、测试与 Windows x64 打包</strong></summary>

运行 `pnpm dev` 后保持窗口开启。Windows 上也可以在安装依赖后双击 [dev.cmd](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/dev.cmd)。

- 修改 `frontend/` 会触发工作台热更新。修改 `backend/` 会重启对应进程或重载页面，请先保存表单。
- 修改 `apps/`、`local-apps/` 或 `packages/` 会重新构建应用包和模板。工作规划刷新时可能重置临时状态。X 的改动需重新上传并确认安装，模板改动只影响之后创建的清单。
- 安装版默认使用「文档」下的 `AWH Workspace`，与开发预览分开。验证安装流程前请先退出预览。

| 命令 | 用途 |
| --- | --- |
| `pnpm check` | 检查 TypeScript 和 Vue 类型 |
| `pnpm test` | 运行单元和集成测试 |
| `pnpm build` | 构建应用包、工作台和本地服务 |
| `pnpm e2e` | 构建后在隔离工作空间运行桌面回归测试 |
| `pnpm start` | 运行本地构建产物 |
| `pnpm release:win` | 在 `release/` 生成 Windows x64 安装包和 `win-unpacked/`，仅保存在本机 |

</details>

从最新的 `develop` 创建 `feature/<名称>` 或 `fix/<名称>` 分支，向 `develop` 提交 PR。请说明改动和验证结果，界面改动可附上截图。提交规范见 [AGENTS.md](AGENTS.md)。

[项目规划](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/Project%20Plan.md) · [应用框架](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/AWH应用框架设计.md) · [工作台设计](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/工作台设计.md) · [智能体设计](https://github.com/huqiwei123/Agent-Work-Hub/blob/0f054213261c9063f5001db0994b1a941a6c200b/docs/design/智能体设计.md)

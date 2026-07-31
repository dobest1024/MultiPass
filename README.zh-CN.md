<div align="center">

<img src="assets/banner.svg" alt="MultiPass" width="720">

# MultiPass · 多账号浏览器

**同一个网站，多个账号——每个账号都在自己独立、持久化的 Cookie 分区里，一键切换。**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Built with Electron](https://img.shields.io/badge/Built%20with-Electron-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](#-安装)
[![CI](https://github.com/dobest1024/MultiPass/actions/workflows/ci.yml/badge.svg)](https://github.com/dobest1024/MultiPass/actions/workflows/ci.yml)
[![Build](https://github.com/dobest1024/MultiPass/actions/workflows/release.yml/badge.svg)](https://github.com/dobest1024/MultiPass/actions/workflows/release.yml)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[English](README.md) · 简体中文

</div>

---

MultiPass 是一个 Electron 桌面应用，核心能力是**在同一个网站上管理并快速切换多个账号**。适合需要在同一站点维护多个身份的人：多个工作/个人账号、需要轮换使用的一批账号、团队共享账号等。不用无痕窗口、不用装第二个浏览器、也不用反复登录登出——每个账号活在**自己独立的 Cookie 罐**里，瞬间切换。

这是**真实的隔离，不是模拟**：每个账号都绑定一个独立、持久化的 Electron [`session` 分区](https://www.electronjs.org/docs/latest/api/session)（`persist:mp_<账号ID>`），分区间的 Cookie / localStorage 完全隔离。

## 目录

- [为什么用 MultiPass](#-为什么用-multipass)
- [功能特性](#-功能特性)
- [工作原理](#-工作原理)
- [安装](#-安装)
- [从源码构建](#-从源码构建)
- [使用](#-使用)
- [键盘快捷键](#-键盘快捷键)
- [数据与隐私](#-数据与隐私)
- [文件结构](#-文件结构)
- [路线图](#-路线图)
- [参与贡献](#-参与贡献)
- [许可证](#-许可证)

## ✨ 为什么用 MultiPass

| 与其… | 不如用 MultiPass… |
| --- | --- |
| 无痕窗口每次都忘记你 | 持久化、可命名的账号，始终保持登录 |
| 一个账号开一个浏览器 | 所有账号在同一窗口，切换只差一次点击 |
| 反复登录登出 | 瞬间切换分区，还保留当前页面路径 |
| 猜哪个账号还有效 | 直接从 Cookie 读出真实登录状态徽标 |

## 🚀 功能特性

- **真正的按账号隔离**——每个账号是独立的持久化 `session` 分区，Cookie / 存储完全沙箱化。
- **内置多标签浏览器（阅读模式）**——真实 `<webview>` 标签 + 地址栏 + 前进后退 + 网站图标 + 加载动画；页面里点开的新窗口会变成新标签而非弹窗。
- **切换账号保持路径**——在同一网站切换账号时，保留当前页面路径，以新账号身份重新加载。
- **真实登录抓取**——通过在真实站点登录来添加账号；MultiPass 通过（导航事件 + 轮询双保险）检测到 Cookie 后保存到该账号分区。
- **刷新 / 重新登录**——对已有账号在**同一分区**内重新登录刷新 Cookie，不会新建重复账号。
- **切换策略**——手动、随机、按使用次数（少的优先）、按使用时间（久未用优先），并支持每账号**使用上限**与**冷却时间**，超限或冷却中的账号自动跳过。
- **使用统计与操作日志**——查看各账号调用分布，以及切换/登录的实时日志。
- **多目标网站**——默认仅内置极客时间和得到，可从侧栏自行添加。
- **状态全记忆**——策略、上限、冷却、当前网站、侧栏状态、窗口大小/位置都会记住，下次启动自动恢复。

> **截图：** _欢迎把三个视图（账号管理 / 阅读模式 / 使用统计）的截图放入 `assets/` 并在此引用。_

## 🔍 工作原理

```
┌─────────────────────────────────────────────────────────────┐
│  主进程 (main.js)                                            │
│  • 持有持久化数据（网站、账号、日志）                          │
│  • 创建 / 清除 session 分区                                   │
│  • 读取分区 Cookie 以判断登录状态                             │
└───────────────▲──────────────────────────┬──────────────────┘
                │  contextBridge (preload)  │  IPC
┌───────────────┴──────────────────────────▼──────────────────┐
│  渲染进程 (app.js)                                           │
│  • 渲染 账号管理 / 阅读 / 统计 视图                           │
│  • 每个标签一个 <webview>，绑定账号分区                       │
│    → 页面即以「那个账号」的身份登录                            │
└──────────────────────────────────────────────────────────────┘
```

切换账号，本质上就是切换 `<webview>` 加载的分区。当一个账号的分区里存有会发往该站点的 Cookie 时，它就被视为**已登录**——MultiPass 通过 `session.cookies.get` 直接读取，所以状态徽标反映的是真实情况，而非猜测。

安全设计：开启 `contextIsolation`、关闭 `nodeIntegration`；内嵌 `<webview>` 无 preload、无 Node 权限；渲染进程与主进程之间只有 `preload.js` 里那套小而明确的 `mp` API。

## 📦 安装

预编译安装包由[发布工作流](.github/workflows/release.yml)产出并附在每个 GitHub Release 上：`.dmg`/`.zip`（macOS）、`.exe`/`.zip`（Windows）、`.AppImage`/`.deb`（Linux）。

> **macOS 提示：** 作为开源项目，构建产物未签名/为 ad-hoc 签名。若 Gatekeeper 报警，右键 App → **打开**，或执行 `xattr -cr /Applications/MultiPass.app`。

## 🛠 从源码构建

**环境要求：** Node.js ≥ 22.12 与 npm。

```bash
git clone https://github.com/dobest1024/MultiPass.git
cd multipass
npm install
npm start
```

打包为各平台安装包：

```bash
npm run dist         # 当前平台
npm run dist:mac     # macOS  (.dmg + .zip)
npm run dist:win     # Windows (.exe + .zip)
npm run dist:linux   # Linux  (.AppImage + .deb)
npm run pack         # 未打包目录（快速冒烟测试）
```

产物输出到 `dist/`。

<details>
<summary>macOS 提示「Electron.app 已损坏 / 包含恶意软件」怎么办</summary>

这是**误报**。npm 下载的 Electron 二进制没有 Apple 签名/公证，又带着「从网上下载」的隔离标记（`com.apple.quarantine`），macOS Sequoia 的 Gatekeeper 会拦截。Electron 是 VS Code、Slack、Discord 都在用的正规框架。

`npm start` 已内置跨平台的 `prestart`：自动下载二进制，并在 macOS 上清除隔离标记。若仍遇到：

```bash
npm run fix-electron   # 重新下载 + 清除隔离标记 + ad-hoc 签名
```
</details>

## 📖 使用

1. 在侧栏**选择目标网站**（或用 **+** 添加）。
2. **添加账号** → 弹出真实登录页 → 正常登录。MultiPass 检测到该网站 Cookie 后，提示你填备注并保存。
3. 在内置多标签浏览器里以该身份**阅读**，或点「下一个账号」按所选策略轮换。
4. 在账号管理视图调整**切换策略**、**使用上限**、**冷却时间**；在**统计**视图查看分布与日志。

## ⌨️ 键盘快捷键

| 快捷键 | 作用 |
| --- | --- |
| `⌘/Ctrl + T` | 新建标签 |
| `⌘/Ctrl + W` | 关闭当前标签（仅剩一个时关闭窗口） |
| `⌘/Ctrl + R` | 刷新当前页面 |
| `⌘/Ctrl + L` | 聚焦地址栏 |
| `⌘/Ctrl + [` / `]` | 后退 / 前进 |
| `⌘/Ctrl + Shift + A` | 下一个账号（按当前策略） |
| `⌘/Ctrl + Shift + N` | 添加账号 |

## 🔒 数据与隐私

- 账号元数据（备注、使用次数、当前选择、日志）保存在本地 Electron 的 `userData/multipass-data.json`。
- Cookie 本身由各分区自行持久化在磁盘上，**不会**落进这个 JSON。
- 一切都在你本机。无遥测、无自动化、无规避检测脚本——所有登录都在真实页面里手动完成。

## 🗂 文件结构

| 文件 | 作用 |
| --- | --- |
| `main.js` | 主进程：窗口、分区管理、Cookie 读取、数据持久化、IPC |
| `preload.js` | `contextBridge` 暴露的安全 IPC 接口 |
| `index.html` | 渲染进程外壳（标题栏 / 侧栏 / 主区 / 弹窗容器） |
| `app.js` | 渲染进程：UI 渲染、webview 生命周期、事件 |
| `styles.css` | 全局与结构样式、webview 宿主 |
| `electron-builder.yml` | 各平台打包配置 |

## 🧭 路线图

以下是设想而非承诺，欢迎[提 issue](https://github.com/dobest1024/MultiPass/issues) 讨论或投票。

- [ ] 账号在多台机器间导入/导出
- [ ] 本地数据可选的静态加密
- [ ] 按账号配置代理
- [ ] 深色模式
- [ ] i18n 国际化框架（当前 UI 文案为 zh-CN）

## 🤝 参与贡献

欢迎贡献！请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与[行为准则](CODE_OF_CONDUCT.md)。上手命令：

```bash
npm run lint      # ESLint
npm run check     # 语法检查所有入口文件
```

## 📄 许可证

[MIT](LICENSE) © MultiPass contributors.

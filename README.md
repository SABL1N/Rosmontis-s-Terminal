<h1 align="center">Rosmontis’s Terminal · 记忆终端</h1>

<p align="center">
  <strong>贴在 Windows 屏幕边缘的备忘录与桌面互动角色</strong><br>
  展开管理待办、写草稿或编辑 Markdown；收起后，让龙泡泡从屏幕边缘探头、沿任务栏散步。
</p>

<p align="center">
  <a href="https://github.com/SABL1N/Rosmontis-s-Terminal/releases"><strong>下载 Windows 版</strong></a>
  · <a href="#快速开始">快速开始</a>
  · <a href="#桌面互动">桌面互动</a>
  · <a href="#个性化设置">个性化设置</a>
  · <a href="https://github.com/AncientPot/DangoMemo">上游项目</a>
</p>

<p align="center">
  <img src="docs/images/dragon.gif" width="512" alt="龙泡泡从屏幕左侧、右侧和顶部探头，并演示互动动作">
</p>

<p align="center"><sub>龙泡泡角色及相关素材版权归鹰角网络所有；丰川祥子角色及相关素材版权归 Bushiroad 所有。</sub></p>

## 软件功能

- **贴边备忘录**：用项目整理待办，在草稿区快速记录，或打开 Markdown 文档继续编辑。
- **窗口贴边与快捷键**：拖动窗口顶部横条停靠到屏幕边缘；按 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 收起或展开，快捷键可在侧栏调整。
- **桌面角色互动**：窗口收起后显示龙泡泡，支持跟随鼠标、悬停招手、右键动作切换和底边散步。
- **自定义角色**：可导入 Spine 3.8 小人模型，在左、右、上边缘显示所选角色。
- **角色设置**：分别调整龙泡泡与小人的大小、待机动画和目标帧率。
- **本地数据**：备忘录保存在本机，可在「数据与备份」中查看位置并管理备份。

## 快速开始

**运行环境**：Windows、.NET Framework 4.8、[Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

1. 打开 [Releases](https://github.com/SABL1N/Rosmontis-s-Terminal/releases)，在版本的 **Assets** 中下载 `-Windows.zip` 运行包。
2. 解压到有写入权限的文件夹，运行 `记忆终端.exe`。程序未签名，Windows 可能显示下载或运行提示。
3. 拖动窗口顶部横条靠近屏幕边缘后松开，或使用 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 收起窗口。

如果 Releases 中还没有 Windows 运行包，请稍后再查看。GitHub 自动生成的 **Source code** 压缩包是源码归档，不是可直接运行的程序。

## 桌面互动

在 **主题与悬浮 → 收起样式** 中选择龙泡泡或小人。左键点击角色可展开备忘录；按住拖动可移动窗口。

| 操作 | 反应 |
| --- | --- |
| 靠左侧或右侧收起 | 龙泡泡从边缘探头，视线跟随鼠标；选择小人时显示所选角色 |
| 靠顶部收起 | 角色从屏幕上沿探出并向下看 |
| 拖到底边后移开鼠标 | 龙泡泡沿任务栏上方散步，鼠标靠近时停下 |
| 鼠标移到龙泡泡身上 | 抬手打招呼；长时间无人靠近时会打盹 |
| 右键点击龙泡泡 | 交替播放「抱椒打盹」和「喷火喷嚏」 |
| 关闭待机动画 | 关闭自动走动、打盹与悬停招手；保留视线跟随和右键互动 |

## 个性化设置

在 **主题与悬浮 → 收起样式** 中分别调整龙泡泡和小人的大小、目标帧率与待机动画。大小有小、中、大三档；目标帧率可选 30、60、90 或 120 FPS，默认 60 FPS。目标值不代表实际帧率，播放速度会受设备负载、刷新率和系统缩放影响。

可从 **小人管理 → 导入 Spine 小人** 导入 Spine 3.8 模型（不含 3.8.75）。模型可调整动作、速度、过渡、选段、角度和镜像。模型文件保存在本地模型库，不包含在备忘录 JSON 备份中。

## 数据与升级

默认数据文件为程序目录旁的 `data.json`。使用前建议备份；若更改过保存路径，请在「数据与备份」中确认当前路径。模型、图片原件和独立 Markdown 文件也需要单独备份。

从旧版升级前，请先退出旧程序并备份数据。与旧版《需求备忘录 1.9.0》迁移时，保存数据不会保留旧版 `rich`、`draftRich` 中的富文本与内嵌图片字段；不要让两个版本交替写入同一份数据。

## 来源与许可

本项目由 [@SABL1N](https://github.com/SABL1N) 独立维护，基于 [AncientPot / DangoMemo](https://github.com/AncientPot/DangoMemo) 改版，沿用其备忘录与文档编辑功能并另行维护桌面角色互动。上游代码采用 [MIT 许可](LICENSE)，原版权声明为 `Copyright (c) 2026 AncientPot`。第三方组件和美术素材分别适用其自身许可或授权；请查看 [第三方声明](THIRD_PARTY_NOTICES.md) 与 [licenses](licenses/)。

使用说明见[文档](docs/使用说明.md)，开发与构建方法见[开发说明](docs/开发说明.md)。反馈问题时请附版本号、Windows 版本、显示缩放、停靠方向及复现步骤；提交前请移除真实备忘录、个人路径和账号信息。

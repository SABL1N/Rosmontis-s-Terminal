<h1 align="center">Rosmontis’s Terminal · 记忆终端</h1>

<p align="center">Windows 贴边备忘录。展开记待办，收起后龙泡泡从屏幕边缘探出头。</p>

<p align="center">
  <a href="https://github.com/SABL1N/Rosmontis-s-Terminal/releases"><strong>下载 Windows 版</strong></a> ·
  <a href="#下载与运行">运行说明</a> ·
  <a href="#桌面互动">桌面互动</a> ·
  <a href="#数据与迁移">数据与迁移</a> ·
  <a href="https://github.com/AncientPot/DangoMemo">上游项目</a>
</p>

<p align="center">基于 <a href="https://github.com/AncientPot/DangoMemo">AncientPot / DangoMemo</a> 的独立改版，由 <a href="https://github.com/SABL1N">@SABL1N</a> 维护。</p>

<p align="center">
  <img src="docs/images/dragon.gif" width="512" alt="龙泡泡从左、右和顶部探头，下方展示抱椒打盹和喷火喷嚏">
</p>

<p align="center"><sub>龙泡泡角色及相关素材版权归鹰角网络所有。</sub></p>

用项目管理待办，在临时草稿里随手记，或打开 Markdown 文档继续写。窗口收起后，可以让龙泡泡沿底边散步，也可以在左、右和顶部显示自己导入的小人。

## 下载与运行

适用于 Windows，需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

1. 打开本仓库的 [**Releases**](https://github.com/SABL1N/Rosmontis-s-Terminal/releases)，在相应版本的 **Assets** 中选择名称以 `-Windows.zip` 结尾的运行包。若尚未列出运行包，请等待发布。
2. 解压到有写入权限的文件夹，双击「记忆终端.exe」。首次切换版本，请先备份数据并彻底退出旧程序。
3. 按 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 展开或收起。快捷键冲突时可在侧栏修改。

## 桌面互动

拖动窗口顶部横条，靠近屏幕边缘后松开。打开 **主题与悬浮 → 收起样式**，可切换龙泡泡与小人。

| 操作 | 龙泡泡的反应 |
| --- | --- |
| 靠左或靠右收起 | 从边缘探头，眼睛跟随鼠标 |
| 靠顶部收起 | 斜着身子向下看 |
| 拖到底边后移开鼠标 | 沿底边散步，鼠标靠近时停下 |
| 鼠标移入 | 抬手打招呼 |
| 右键点击 | 交替播放「抱椒打盹」和「喷火喷嚏」 |
| 左键点击 | 直接展开备忘录 |

选择小人后，左侧、右侧和顶部显示所选角色，底边仍由龙泡泡行走。可导入本地 Spine 3.8 模型。两种样式分别保存大小、待机开关和目标帧率。

- 大小可选小、中、大，默认中号。
- 目标帧率可选 30、60、90、120 FPS，默认 60 FPS。实际帧率取决于设备和负载。
- 关闭待机动画后，龙泡泡的视线仍会跟随鼠标，也能响应右键。

## 数据与迁移

默认数据文件为程序旁的 `data.json`。若改过保存位置，请在「数据与备份」中确认当前路径。备份时请另存本地模型、图片原件及独立 Markdown 文件。

> **旧版用户请先备份。** 本版可能沿用旧程序记住的数据路径。若从「需求备忘录 1.9.0」迁移，请用副本试用，保存时不会保留旧版 `rich` 和 `draftRich` 的富文本与内嵌图片。不要让两个版本轮流写入同一份文件。

## 来源与致谢

感谢 [AncientPot](https://github.com/AncientPot) 开发[团子备忘录 DangoMemo](https://github.com/AncientPot/DangoMemo)。

[Rosmontis’s Terminal](https://github.com/SABL1N/Rosmontis-s-Terminal) 由 [@SABL1N](https://github.com/SABL1N) 独立维护。本版沿用了原作的备忘录和文档编辑功能，另行维护桌面角色与互动。反馈时请注明记忆终端的版本号。

上游代码采用 [MIT 许可](https://github.com/AncientPot/DangoMemo/blob/main/LICENSE)，原版权声明为 `Copyright (c) 2026 AncientPot`。第三方组件、角色、贴图、图标和动画的使用范围依各自许可或授权确定。

龙泡泡角色及相关素材版权归鹰角网络所有。

[使用说明](docs/使用说明.md) · [开发说明](docs/开发说明.md) · [第三方许可](THIRD_PARTY_NOTICES.md)

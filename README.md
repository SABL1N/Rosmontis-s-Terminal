<h1 align="center">记忆终端<br><sub>Rosmontis’s Terminal</sub></h1>

<p align="center">
  <strong>贴在 Windows 屏幕边缘的备忘录</strong><br>
  按下 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 记一条待办，写一段草稿，或接着改 Markdown 文档。<br>
  收起窗口，龙泡泡或丰川祥子就会从屏幕边缘探出头。
</p>

<p align="center">
  <a href="https://github.com/SABL1N/Rosmontis-s-Terminal/releases/download/v0.1.1/Rosmontis-Terminal-v0.1.1-Windows.zip"><strong>下载 Windows 版 · v0.1.1 预览版 ↓</strong></a>
  &nbsp;·&nbsp; <a href="#快速开始">快速开始</a>
  &nbsp;·&nbsp; <a href="#桌面互动">桌面互动</a>
  &nbsp;·&nbsp; <a href="#备份与升级">备份与升级</a>
  &nbsp;·&nbsp; <a href="docs/使用说明.md">使用说明</a>
</p>

<p align="center">
  <img src="docs/images/dragon.gif" width="512" alt="龙泡泡从左侧、右侧和顶部探头，随后演示抱椒打盹和喷火喷嚏"><br>
  <sub>龙泡泡角色及相关素材版权归鹰角网络所有。</sub>
</p>

## 展开窗口，记下手头的事

| 想做什么 | 在记忆终端里怎么做 |
| :--- | :--- |
| 整理待办 | 按项目记录任务，批量标记完成。查找时可以只搜当前视图，也可以搜全部项目。 |
| 把草稿变成待办 | 在「临时草稿」里写下会议记录，选中要跟进的一段，右键点「存为待办」。 |
| 留下常用内容 | 选中文字存入「文本存储」，方便复用。账号和密码可在「账密存储」中单独管理。 |
| 编辑 Markdown | 从侧栏打开「Markdown 文件」，用标签切换文档，插入本地图片，或把 Excel 区域粘贴到表格中。 |

## 快速开始

**运行环境**　Windows · .NET Framework 4.8 · [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)

1. **下载并解压**　在 [Releases](https://github.com/SABL1N/Rosmontis-s-Terminal/releases) 的 **Assets** 中下载 `Rosmontis-Terminal-v0.1.1-Windows.zip`，完整解压到可写文件夹。GitHub 的 **Source code** 供开发者使用。
2. **启动**　双击 `记忆终端.exe`。v0.1.1 是未签名的预览版。升级前请先[备份数据](#备份与升级)。
3. **贴边**　拖动窗口顶部横条，靠近屏幕边缘后松开。点击窗口外部收起，再点角色展开。全局快捷键可在侧栏「快捷键」中修改。

## 桌面互动

在 **主题与悬浮 → 收起样式** 选择 **龙泡泡** 或 **小人**。按住角色拖动就能换位置。

### 龙泡泡

| 操作 | 你会看到 |
| :--- | :--- |
| 靠左、靠右或靠顶部收起 | 龙泡泡从两侧探头，或从上沿俯身向下看，目光跟随鼠标。 |
| 拖到任务栏上方，再移开鼠标 | 龙泡泡沿底边散步，鼠标靠近时停下。选择小人时，底边也由龙泡泡散步。 |
| 把鼠标移到龙泡泡身上 | 它会抬手打招呼。长时间无人靠近时，它会打盹。 |
| 右键单击龙泡泡 | 交替播放「抱椒打盹」和「喷火喷嚏」。 |

### 丰川祥子

选中 **小人** 后，挑一套服装，开启待机动画。将鼠标移到祥子身上，她会抬手打招呼。移开鼠标，她就回到待机动作。

<table align="center">
  <thead><tr><th>联动皮</th><th>校服</th><th>常服</th></tr></thead>
  <tbody><tr>
    <td align="center" width="33%"><img src="docs/images/sakiko-collab.gif" width="224" alt="丰川祥子穿联动皮时的待机与抬手动作"></td>
    <td align="center" width="33%"><img src="docs/images/sakiko-school.gif" width="224" alt="丰川祥子穿校服时的待机与抬手动作"></td>
    <td align="center" width="33%"><img src="docs/images/sakiko-casual.gif" width="224" alt="丰川祥子穿常服时的待机与抬手动作"></td>
  </tr></tbody>
</table>

<p align="center"><sub>丰川祥子角色及相关素材版权归 Bushiroad 所有。</sub></p>

<details>
<summary><strong>查看左侧、顶部和右侧的贴边效果</strong></summary>

<p align="center">
  <img src="docs/images/sakiko-edges.gif" width="588" alt="左侧联动皮、顶部校服和右侧常服依次响应鼠标悬停">
</p>

图中并列展示了三个停靠方向。实际使用时，窗口只显示你选中的一套服装。

</details>

<details>
<summary><strong>调整大小、待机动画和帧率，或导入自己的 Spine 模型</strong></summary>

龙泡泡和小人分别保存设置。大小有小、中、大三档，默认中号。目标帧率可选 30、60、90 或 120 FPS，默认 60 FPS，实际帧率取决于设备和负载。

关闭待机动画后，龙泡泡会停止自动散步、打盹和悬停招手，仍会跟随鼠标看向不同方向，也会响应右键。

在 **小人管理 → 导入 Spine 小人** 中选择 ZIP 或一组骨骼、图集和贴图。支持 Spine 3.8（不含 3.8.75），原始模型文件总计不超过 32 MB。详见[自定义角色](docs/使用说明.md#自定义角色)。

</details>

## 备份与升级

默认数据文件是程序旁的 `data.json`。在 **数据与备份** 中查看当前路径、导出备份或开启自动备份。自动备份默认关闭，开启后每天首次保存时备份，保留最近 7 份。

升级前请备份数据，并从侧栏退出旧程序。**本地模型、图片原件和独立 Markdown 文档需要另外备份。**

<details>
<summary>从《需求备忘录》1.9.0 迁移</summary>

请先复制旧版 JSON，在记忆终端中打开副本。新版保存时不会保留旧版 `rich` 和 `draftRich` 字段里的富文本与内嵌图片。请避免两个版本交替写入同一个文件。

</details>

## 来源与许可

记忆终端由 [@SABL1N](https://github.com/SABL1N) 基于 [AncientPot / DangoMemo](https://github.com/AncientPot/DangoMemo) 独立维护。感谢原作者提供备忘录和文档编辑功能。

上游代码采用 [MIT 许可](LICENSE)，保留 `Copyright (c) 2026 AncientPot`。第三方组件与美术素材适用各自的许可，详见[第三方声明](THIRD_PARTY_NOTICES.md)和[许可原文](licenses/)。

[使用说明](docs/使用说明.md) · [开发与构建](docs/开发说明.md) · [版本对照](docs/版本对照.md) · [所有发布版本](https://github.com/SABL1N/Rosmontis-s-Terminal/releases)

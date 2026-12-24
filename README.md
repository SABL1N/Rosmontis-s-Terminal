<h1 align="center">记忆终端 · Rosmontis’s Terminal</h1>

<p align="center">Windows 贴边备忘录。展开记待办、写草稿、编辑 Markdown，收起后由龙泡泡或丰川祥子陪在屏幕边缘。</p>

<p align="center">
  <a href="https://github.com/SABL1N/Rosmontis-s-Terminal/releases/download/v0.1.5/Rosmontis-Terminal-v0.1.5-Windows.zip"><strong>下载 Windows 版 · v0.1.5</strong></a>
  &nbsp;·&nbsp; <a href="https://github.com/SABL1N/Rosmontis-s-Terminal/releases">版本记录</a>
  &nbsp;·&nbsp; <a href="docs/使用说明.md">使用说明</a>
</p>

## 下载与运行

将 ZIP 完整解压到可写文件夹，双击 `记忆终端.exe`。运行需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

拖动顶部横条，把窗口贴到屏幕边缘。点击窗口外部收起，点击角色展开。也可以按 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 随时切换。

## 备忘录与 Markdown

- **项目待办**　按优先级和分组整理任务，拖动排序，跨项目搜索。
- **临时草稿**　输入时自动保存。选中一段文字，右键可存为待办或常用文本。
- **文本与账密**　分类保存常用模板，一键复制。账密可设置二级密码保护。
- **Markdown 编辑器**　用标签页切换文档，按大纲跳转，编辑表格或插入本地图片。

## 桌面互动

在 **主题与悬浮 → 收起样式** 中选择「龙泡泡」或「小人」。开启待机动画后，悬停在角色上就能看到招手动作。

<table>
  <tr>
    <th width="50%"><a name="龙泡泡"></a>龙泡泡</th>
    <th width="50%"><a name="丰川祥子"></a>丰川祥子</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/dragon.gif" width="400" alt="龙泡泡贴边探头、抱椒打盹和喷火喷嚏"></td>
    <td align="center"><img src="docs/images/sakiko-edges.gif" width="400" alt="丰川祥子穿三套服装在左侧、顶部和右侧探头"></td>
  </tr>
  <tr>
    <td valign="top">目光跟随鼠标。右键点击，交替播放「抱椒打盹」和「喷火喷嚏」。</td>
    <td valign="top">选择「小人」后可换上联动皮、校服或常服，从左侧、顶部或右侧探头。</td>
  </tr>
</table>

拖动小人时，角色会从贴边姿势转正。将它放在任务栏上方，角色会沿底边来回走动。鼠标移到丰川祥子身上，她会停步抬手，稍后自动继续走。选用龙泡泡时，移开鼠标即可让它散步。

<details>
<summary>查看丰川祥子的三套服装</summary>

<p align="center">
  <img src="docs/images/sakiko-collab.gif" width="30%" alt="丰川祥子 · 联动皮">
  <img src="docs/images/sakiko-school.gif" width="30%" alt="丰川祥子 · 校服">
  <img src="docs/images/sakiko-casual.gif" width="30%" alt="丰川祥子 · 常服">
</p>

</details>

**导入《明日方舟》小人**　打开 **小人管理 → 导入 Spine 小人**，选择本地 ZIP，或同时选中同一组骨骼、图集和贴图。预览动作后点 **保存并使用**。小人会在左、右和顶部探头，在底部播放 `Move` 行走。没有这个动作的模型会在底部待机。

<details>
<summary>查看「黍」的导入与贴边演示（旧版界面）</summary>

示例使用 `.skel`、`.atlas` 和 `.webp` 三个文件。支持 Spine 3.8（不含 3.8.75），每组素材不超过 32 MB。[查看完整导入说明](docs/使用说明.md#自定义角色)

<p align="center">
  <img src="docs/images/arknights-shu-import.gif" width="420" alt="从小人管理导入明日方舟角色黍，预览待机和悬停动作，保存并使用">
</p>

</details>

<sub>龙泡泡、黍及相关素材版权归鹰角网络所有。丰川祥子及相关素材版权归 Bushiroad 所有。</sub>

## 数据与备份

数据默认保存在程序旁的 `data.json`。可在侧栏「数据与备份」中更改路径或开启每日自动备份。升级前请先导出备份并退出旧程序。模型、原图和独立的 Markdown 文件需要另行备份。

[开发说明](docs/开发说明.md) · [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 贡献者

<table align="center">
  <tr>
    <td align="center" width="200">
      <a href="https://github.com/SABL1N"><img src="https://avatars.githubusercontent.com/u/186798980?v=4" width="64" height="64" alt="SABL1N"><br><strong>@SABL1N</strong></a><br>
      <sub>记忆终端 · 改版与维护</sub>
    </td>
    <td align="center" width="200">
      <a href="https://github.com/AncientPot"><img src="https://avatars.githubusercontent.com/u/163557476?v=4" width="64" height="64" alt="AncientPot"><br><strong>@AncientPot</strong></a><br>
      <sub><a href="https://github.com/AncientPot/DangoMemo">DangoMemo</a> · 原作者</sub>
    </td>
  </tr>
</table>

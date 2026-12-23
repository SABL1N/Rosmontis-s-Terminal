<h1 align="center"><img src="docs/images/dango.svg" width="40" alt=""> 团子备忘录 · DangoMemo</h1>

<p align="center">一款可贴在屏幕边缘的 Windows 备忘录，支持多项目待办、临时草稿、常用文本和 Markdown 编辑。</p>

## 下载与运行

在仓库的 **Releases** 页面展开 **Assets**，下载 `团子备忘录.exe`。将程序放在有写入权限的文件夹中，双击运行。

运行需要 Windows、.NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

## 备忘录

拖动顶部横条可将窗口贴到屏幕左侧、右侧或顶部。点击窗口外部，窗口会收起，只显示悬浮团子。点击团子可再次展开，也可按 <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> 展开或收起。

- **待办**支持 P0～P9 优先级、自定义分组、拖动排序和多选复制。
- **临时草稿**自动保存，选中文字可转为待办或存入「文本存储」。
- **文本存储**用于分类保存常用提示词和文本模板，支持一键复制。
- **账密存储**可记录网址、账号和密码，支持二级密码保护。

待办按项目独立保存，草稿、文本和账密由所有项目共用。

<p align="center"><img src="docs/images/memo.png" width="320" alt="周末徒步项目中的待办分组"></p>

## Markdown 编辑器

用团子备忘录打开 `.md` 文件时，只启动文档窗口。支持多标签页、大纲跳转、全文查找、表格编辑和图片缩放。按 <kbd>Ctrl</kbd> + <kbd>S</kbd> 保存到原文件。

![Markdown 编辑器中的文档标签、大纲和表格](docs/images/markdown.png)

## 数据与备份

备忘录默认将数据保存在 EXE 同目录的 `data.json`。在侧栏「数据与备份」中可更改保存位置、导出备份或开启每日自动备份。

**分享程序时只需发送 EXE。** 数据文件和备份含私人内容。图片仅保存路径，原图和独立的 Markdown 文件需另行备份。账密与当前 Windows 账户绑定，详见[换机注意事项](docs/使用说明.md#换机与迁移)。

[使用说明](docs/使用说明.md) · [编译说明](docs/开发说明.md) · [MIT 许可](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md)

<p align="center">AncientPot × ChatGPT · 共同设计与开发</p>

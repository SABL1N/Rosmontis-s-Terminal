# 第三方组件与许可

## Markdown 编辑器

[编辑器脚本](src/codemirror.min.js) 的文件头列出了以下 12 个模块，均采用 MIT 许可。[版权声明与许可原文](licenses/CodeMirror-bundle.txt) 按脚本中的顺序保留。

| 上游模块 | 版本 |
| --- | --- |
| [@codemirror/commands](https://www.npmjs.com/package/@codemirror/commands/v/6.11.2) | 6.11.2 |
| [@codemirror/language](https://www.npmjs.com/package/@codemirror/language/v/6.13.1) | 6.13.1 |
| [@codemirror/state](https://www.npmjs.com/package/@codemirror/state/v/6.7.6) | 6.7.6 |
| [@codemirror/streamparser](https://www.npmjs.com/package/@codemirror/streamparser/v/6.0.0) | 6.0.0 |
| [@codemirror/view](https://www.npmjs.com/package/@codemirror/view/v/6.44.3) | 6.44.3 |
| [@lezer/common](https://www.npmjs.com/package/@lezer/common/v/1.5.7) | 1.5.7 |
| [@lezer/highlight](https://www.npmjs.com/package/@lezer/highlight/v/1.2.5) | 1.2.5 |
| [@lezer/markdown](https://www.npmjs.com/package/@lezer/markdown/v/1.8.3) | 1.8.3 |
| [@marijn/find-cluster-break](https://www.npmjs.com/package/@marijn/find-cluster-break/v/1.0.4) | 1.0.4 |
| [crelt](https://www.npmjs.com/package/crelt/v/1.0.7) | 1.0.7 |
| [style-mod](https://www.npmjs.com/package/style-mod/v/4.1.5) | 4.1.5 |
| [w3c-keyname](https://www.npmjs.com/package/w3c-keyname/v/2.2.8) | 2.2.8 |

该脚本由 [esbuild 0.27.7](https://www.npmjs.com/package/esbuild/v/0.27.7) 打包。构建应用时直接使用仓库中的脚本。

## Windows 桌面组件

[Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) 采用 BSD 三条款许可。[构建脚本](src/构建独立版.ps1) 将 SDK 的 Core、WinForms 程序集和对应架构的加载器嵌入 EXE，同时保留 SDK 的[许可原文](licenses/WebView2-LICENSE.txt)和[第三方声明](licenses/WebView2-NOTICE.txt)。

[WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 由系统提供或单独安装。

## 图标

[备忘录](src/团子备忘录.html)和 [Markdown 窗口](src/文档.html)的按钮图标使用内联 SVG。应用图标由[团子绘制代码](src/团子绘制.cs)生成。

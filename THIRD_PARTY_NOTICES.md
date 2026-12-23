# 第三方组件与许可

根目录 [LICENSE](LICENSE) 是上游 DangoMemo 的 MIT 许可，原版权声明为 `Copyright (c) 2026 AncientPot`。下列第三方组件按其各自许可使用；角色、贴图、图标与动画等美术素材不包含在该 MIT 许可中。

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

[Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) 采用 BSD 三条款许可。[构建脚本](src/构建独立版.ps1) 将 SDK 的 Core、WinForms 程序集和对应架构的加载器嵌入 EXE，同时保留 SDK 的[许可原文](licenses/WebView2-LICENSE.txt)和[第三方声明](licenses/WebView2-NOTICE.txt)。仓库的 `依赖/WebView2-1.0.4402.50` 目录保存同一版本的 SDK 与许可文件，构建脚本会优先使用它；缺失时按固定版本从 NuGet 下载并校验 SHA-256。

[WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 由系统提供或单独安装。

## Spine 角色运行库

[模型引擎.js](src/模型引擎.js) 内置以下 npm 发行包的代码，版本记录于 [小人/package.json](src/小人/package.json)。

| 组件 | 版本 | 项目来源 | 许可 |
| --- | --- | --- | --- |
| @pixi-spine/runtime-3.8 | 4.0.6 | [pixijs/pixi-spine](https://github.com/pixijs/pixi-spine) | SEE SPINE-LICENSE |
| @pixi-spine/base | 4.0.6 | [pixijs/pixi-spine](https://github.com/pixijs/pixi-spine) | SEE SPINE-LICENSE |
| @pixi/math | 7.4.3 | [pixijs/pixijs](https://github.com/pixijs/pixijs) | MIT |

`@pixi-spine/runtime-3.8` 和 `@pixi-spine/base` 的 npm 元数据标注 `SEE SPINE-LICENSE`，版权声明为 `Copyright 2025, Ivan Igorevich Popelyshev <ivan.popelyshev@gmail.com>, All Rights Reserved`；随包声明见 [导入器 NOTICE](src/小人/导入器/NOTICE.txt) 和 [licenses/pixi-spine-NOTICE.txt](licenses/pixi-spine-NOTICE.txt)。它们适用 [Spine Runtimes License Agreement](https://esotericsoftware.com/spine-runtimes-license)，交付的许可原文见 [licenses/Spine-Runtimes-LICENSE.txt](licenses/Spine-Runtimes-LICENSE.txt)（2020-01-01 版，即 pixi-spine 发行提交 `1c2ee012f0595301d232c0ad560a25346aae07ed` 所带版本）。该协议要求每个 Products 的用户自行取得 Spine Editor 许可，任何形式的再分发必须包含该许可和版权声明；本软件不是用于创建或编辑骨骼、动画的 Spine Editor 的替代品。

`@pixi/math` 7.4.3 采用 MIT 许可，版权声明为 `Copyright (c) 2013-2023 Mathew Groves, Chad Engler`，许可原文见 [licenses/pixi-math-LICENSE.txt](licenses/pixi-math-LICENSE.txt)。

## 角色、图标与美术素材

[LICENSE](LICENSE) 及上文的 MIT、BSD 等许可是就对应代码与第三方运行库而言，不包含仓库中的角色、贴图、图标及动画素材。这些素材不进入公有领域，也不随上述代码许可授权提取或再利用。

- 龙泡泡角色及相关素材（`src/龙泡泡/`、程序内嵌的龙泡泡动画与贴图、[README 动图](docs/images/dragon.gif)）的版权归鹰角网络所有。
- 《明日方舟》角色黍及相关素材（`src/小人/黍/原素材/`、[小人导入演示](docs/images/arknights-shu-import.gif)）的版权归鹰角网络所有。
- 丰川祥子角色及相关素材（内置小人模型及[首页展示动图](README.md#丰川祥子)）的版权归 Bushiroad 所有。
- `src/小人/` 中的内置演示角色与示例模型（包括 `build_char_4182_oblvns_avemujica#1.*` 等）以及 `src/图标/` 中的界面插画与图标，权利归各自权利人所有。
- `src/悬浮窗.ico`、界面内联 SVG 与由[生成预览脚本](src/龙泡泡/生成预览.cjs)导出的缩略图随程序展示；第三方如需另行提取、修改或再利用，应自行向权利人取得许可。

本改版是 [AncientPot/DangoMemo](https://github.com/AncientPot/DangoMemo) 的独立改版，不是上游官方发布。本改版与鹰角网络、Bushiroad、Esoteric Software 或其他权利人之间不存在官方隶属或背书关系。

## 图标

[记忆终端](src/记忆终端.html)和 [Markdown 窗口](src/文档.html)的按钮图标使用内联 SVG；应用图标和主题缩略图的生成说明见[开发说明](docs/开发说明.md)。

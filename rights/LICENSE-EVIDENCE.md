# 上游组件与许可证

Blender On Toy 的浏览器启动、文件读写和打包代码采用 [GPL-3.0-or-later](../LICENSE)。各上游文件沿用各自的许可证和版权声明。

| 组件 | 源码及许可 |
| --- | --- |
| Blender 编辑器 | [固定源码版本](https://github.com/HeyPuter/blender/tree/fe16888d9e1e5eee3070535a221dd9ae2d671a77)以 GPL-3.0-or-later 发布，具体文件的许可随源码提供。此处保留[第三方版权说明](../shared/licenses/Blender-THIRD_PARTY_NOTICES.txt)。 |
| 原生构建工具 | 构建输入来自 [Blender WASM 工具链](https://github.com/HeyPuter/blender-wasm/tree/e73ddff77079dc96b2a7af6e7b843a7ecfbbb11a)。宿主构建脚本沿用 [GPL-2.0](../build-inputs/Puter-build-tools-GPL-v2.txt)。 |
| Firefox-wasm 资源挂载 | 取自[固定版本](https://github.com/HeyPuter/firefox-wasm/tree/bc69aaa5e2c5388bcf93a43b975b490bb940f4c0)，按 MPL-2.0 提供，并按该许可第 3.3 节同时以 GPL-3.0-or-later 提供对应文件。[源码与通知](../native/input/NOTICE.txt) |
| Mesa/Wink 与 Dawn/Tint | 固定提交及补丁见[构建输入](../build-inputs/RESOURCE-BUILD.md)。[Mesa 许可](../shared/licenses/Mesa-Wink-license.rst) · [Dawn 许可](../shared/licenses/Dawn-LICENSE.txt) |
| Zstandard 解码器 | 由附带的 [Zstandard 1.5.6 源码](../build-inputs/zstd-1.5.6.tar.gz)构建，采用 BSD-3-Clause。 |
| 简体中文词库 | 来自 [Blender 官方界面翻译项目](https://projects.blender.org/blender/blender-ui-translations)，附带 [PO 源文件](../build-inputs/official/zh_HANS.po)。 |
| 字体与资源 | CJK 字形子集基于 Noto CJK。字体版权及修改见[字体说明](FONT-NOTICES.txt)，其余资源沿用 Blender 随附的版权说明。 |

运行时的其他第三方条款见 [shared/licenses](../shared/licenses)。

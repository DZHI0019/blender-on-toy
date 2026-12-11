# 固定源码与资源归档

保留工作区中已核对的 Blender、Mesa/Wink、两套 Dawn、Shaderc、EMSDK 及依赖原始归档，并按 `previous-native-source-index.json` 中的提交、路径和摘要复原原生输入。这个索引是此前构建树的来源记录，Zstandard 解码器和网页启动器以本仓库的新实现为准。`link-inputs.json` 记录这次重新链接实际使用的文件路径，构建根目录使用 `$BLENDER_ROOT` 等占位符标注。[许可证与保留的组件](../rights/LICENSE-EVIDENCE.md)

`blender.patch` 是官方简体中文词库与 WASM 默认语言选择等原生改动。`wink.patch` 和两份 `dawn-*.patch` 对应已编译在当前引擎里的渲染支持。`harness-config.patch` 只记录产生原生目标文件所需的 CMake 配置差异。构建宿主工具仍可用原固定版本的源码和许可。新的 `native/relink_blender.py` 执行最终链接。原先的 Puter 链接结果和 Vite 启动器不进入候选包。

`Puter-build-tools-GPL-v2.txt` 对应单独归档的上游宿主构建脚本和它们的配置差异。其适用范围与本项目新写的 GPL-3.0-or-later 浏览器适配代码分别记录。实际参与新运行时链接的来源在 `link-inputs.json` 中列出。

官方 `zh_HANS.po`、语言表和本版使用的 gzip 外部归档校验值随源码提供。在带 Emscripten 工具链的 Linux 构建环境中，为 Blender 配置 `WITH_INTERNATIONAL=ON` 和 `BLENDER_WEB_PRECOMPILED_LOCALES=ON`，从官方译文生成 MO 并安装到 `5.3/datafiles/locale/zh_HANS/LC_MESSAGES/blender.mo`。安装后的 `5.3` 与 Python `lib` 作为源资源树，保留原有笔刷、灯光、字体和软件许可。[Blender UI 翻译项目](https://projects.blender.org/blender/blender-ui-translations)

精简资源使用 `prepare-small-runtime.py` 的 `--compact-fallbacks --omit-splash --compact-lighting --level 21`。须提供原始 Noto CJK OFL、固定正常格式的输入资源、从新构建生成的去调试符号 WASM，以及 Python 的 FontTools 4.69.1 和 Brotli 1.2.1。默认森林环境光维持原分辨率。详见该脚本的 `--help`。本次复用的已核对资源压缩包 SHA-256 为 `0166cc165147cf2aa77b49b1d13b37b2a1f1d7f5ac54425136577bd3f9a267c6`，解压后 61,706,240 字节。[字体版权检查](../rights/FONT-NOTICES.txt)

# Blender 浏览器构建的链接记录

本目录的链接程序从已配置的 Blender `build-blender-gl` 提取 `blender` 目标的编译产物列表，用标准 Emscripten、Mesa/Wink 和 Firefox-wasm 的接口形成新的浏览器二进制。运行时由新的网页启动器初始化。脚本将生成文件和 Emscripten 缓存写入独立目录。

```sh
python3 relink_blender.py /path/to/configured-build /path/to/new-native-output
```

`configured-build` 需要具备对应的 Ninja 构建、Emscripten 6.0.1、Wink/Wasm sysroot 和待发布版本的原生构建输入。该命令是重新链接步骤，以此替换原构建的 Web 链接阶段。完整源码重建依赖另行记录的固定提交、补丁和构建日志。输出包括生成的 `blender.js`、WASM、Zstandard 压缩包、解压长度和构建校验值。

## 运行时依赖来源

文件系统通过 Firefox-wasm 的 ProviderBackend 挂载浏览器内的 Blender 资源。附带的两份源码与 Firefox-wasm 固定提交 `bc69aaa5e2c5388bcf93a43b975b490bb940f4c0` 的 `gecko.js/emsdk-patches/provider_backend.h`、`gecko.js/lib/provider-fs.js` 分别逐字节一致。链接前脚本验证两份文件的 Git blob。MPL-2.0 文本随源码附带。[Firefox-wasm 源码与许可](https://github.com/HeyPuter/firefox-wasm/tree/bc69aaa5e2c5388bcf93a43b975b490bb940f4c0)

Blender 的 Web 构建、Mesa/Wink、图形库与本项目链接附加代码分别适用其随附的许可。`link-inputs.json` 记录实际输入列表，构建后还需要保留各输入的对应源码、许可证和版本记录。列表中的 `$BLENDER_ROOT`、`$RELINK_SOURCE` 和 `$OUTPUT` 分别代表原生构建根目录、本脚本目录和生成目录。

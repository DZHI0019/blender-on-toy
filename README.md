# Blender On Toy

把 Blender 编辑器通过 WebAssembly 运行在浏览器里，适配 B 站 Toy。

- 使用 Blender 官方简体中文译文。
- 支持触控导航，在浏览器中打开、保存和下载 `.blend` 文件。
- 加载页显示下载与初始化进度，内置可自动运行的贪吃蛇。

## 构建

在 Linux 中准备 Blender GL/Wink 的 Ninja 构建树、Emscripten 6.0.1、Python 3 和 Node.js 24。[原生构建输入](build-inputs/RESOURCE-BUILD.md)记录固定版本、补丁、资源归档和校验值。以下命令重新链接已编译的原生目标文件，生成解码器，再打包 Toy ZIP。

```sh
python3 native/relink_blender.py /path/to/configured-build ./native/relinked
bash decoder/build.sh build-inputs/zstd-1.5.6.tar.gz /path/to/emsdk
node packaging/package-toy.mjs ./native/relinked /path/to/compact/assets.tar.zst ./out
```

打包结果写入 `out/`，文件名含内容哈希，大小上限为 50 MB。[链接步骤](native/README.md) · [资源和简体中文词库](build-inputs/RESOURCE-BUILD.md)

## 许可证

适配层采用 [GPL-3.0-or-later](LICENSE)。[上游组件与许可证](rights/LICENSE-EVIDENCE.md)列出所用组件、源码版本和随附版权说明。

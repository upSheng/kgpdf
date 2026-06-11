# KG PDF

![KG PDF demo](assets/demo.gif)

KG PDF 是一个基于 Tauri 的桌面 PDF 阅读器，主打简洁、低干扰和透明浮层阅读。窗口使用透明背景并关闭原生标题栏，PDF 内容可以以可调强度浮在桌面或其他应用背景之上。

## 核心功能

- 开箱即用：内置 `kk.pdf` 示例，运行后自动加载。
- 本地阅读：点击“打开 PDF”选择任意本地 PDF 文件。
- 真实透明窗口：应用背景透明，可看到窗口后方的桌面或其他应用。
- 白底透明化：渲染 PDF 后抠除纸张白底，只保留内容。
- 页码导航：顶部栏支持上一页、下一页、输入页码跳转，并会根据滚动位置同步当前页。
- 缩放阅读：支持适宽、手动放大缩小和一键还原 100%，缩放或窗口变化后保留当前阅读页。
- 内容强度：控制 PDF 内容可见强度，不会重新渲染或重置滚动位置。
- 内容颜色：可将 PDF 文字/线条改成接近桌面背景的颜色。
- 内容对比度：配合透明度和颜色调节文字可读性。
- 设置记忆：内容强度、颜色、控件透明度、对比度和缩放模式会自动保存。
- 边缘呼出控件：顶部栏和底部控制区默认隐藏，鼠标移到窗口边缘时显示。
- 顶部栏拖动：呼出顶部栏后，按住非按钮区域可拖动窗口。

## 使用说明

1. 启动应用后会自动显示示例 `kk.pdf`。
2. 将鼠标移到窗口上边缘，呼出顶部栏。
3. 点击“打开 PDF”，选择需要阅读的 PDF 文件。
4. 在顶部栏使用页码和缩放控件定位内容，也可以直接输入页码跳转。
5. 将鼠标移到窗口下边缘，使用底部滑块和色板调节内容效果。
6. 按住顶部栏左侧品牌区域或其他非按钮区域，可拖动窗口。

## 快捷键

- `ArrowUp`：提高内容强度。
- `ArrowDown`：降低内容强度。
- `PageUp` / `PageDown`：上一页 / 下一页。
- `Home` / `End`：跳转到第一页 / 最后一页。
- `Ctrl+O`：打开 PDF。
- `Ctrl++` / `Ctrl+-`：放大 / 缩小。
- `Ctrl+0`：还原到 100%。

## 开发运行

本项目是 Tauri 2 + 原生 HTML/CSS/JavaScript 模板，没有额外前端构建步骤。

```bash
cd src-tauri
cargo tauri dev
```

如果本机未安装 Tauri CLI，可先安装：

```bash
cargo install tauri-cli --version "^2"
```

## 打包

```bash
cd src-tauri
cargo tauri build
```

打包产物会生成在 `src-tauri/target/release/bundle` 目录下。

## 项目结构

- `src/index.html`：阅读器页面结构。
- `src/styles.css`：透明窗口、PDF 画布和边缘呼出控件样式。
- `src/main.js`：PDF 加载、渲染、页码导航、缩放、白底透明化、颜色重染、设置记忆和窗口拖动逻辑。
- `src/vendor/pdfjs/`：本地 PDF.js 运行文件。
- `src/kk.pdf`：内置示例 PDF。
- `assets/demo.gif`：README 演示动图。
- `assets/kgpdf-icon.svg`：应用打包图标源文件，可用 `cargo tauri icon` 重新导出。
- `src-tauri/`：Tauri 桌面应用配置和 Rust 入口。

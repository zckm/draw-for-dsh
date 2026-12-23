# dsh-plugin-draw

DeepSeek Harness 的「画图」面板插件：侧栏面板导航栏新增「画图」入口，中央面板连接 ComfyUI 做文生图。

## 功能

- 侧栏图标（调色盘）+ 中央画图页，布局参照 LocModel 画图页：左栏 340px 参数表单（提示词、宽/高/步数、种子），右栏结果网格（缩略图、点击放大、下载、移除、耗时）。
- ComfyUI 对接：内置 txt2img 工作流模板，`POST /prompt` 提交，轮询 `/history/{prompt_id}` 出图，`/view` 取图；生成中显示转圈与已用时。
- 颜色走 `--dsw-alias-*` 主题 token，与 LocModel 暖色主题自然一致。

## 可调参数（插件 Config，volatile 即改即生效）

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| `serverUrl` | `http://192.168.3.31:8188` | ComfyUI 地址 |
| `checkpoint` | 空 | 非空时覆盖工作流的底模文件名（ckpt_name） |

## 安装

- DSH 界面：**Plugins → Add plugin**，选本目录。
- 或 `plugin_manager` 的 `install_bundle`，`target` 为本目录绝对路径。

## 已知限制

- 生成结果只存在面板内存里，刷新即失（二期：落盘 outputDir + 历史）。
- 工作流为内置 txt2img 模板；自定义工作流导入、img2img、视频、对话内画图、agent 工具为后续迭代。
- 浏览器直连 ComfyUI 依赖其 CORS（新版默认开启）；若被拦，后续在 Host 半部加转发代理。
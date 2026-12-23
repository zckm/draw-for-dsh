# 画图（dsh-plugin-draw）详解

## 结构

- `index.js`：Host 半部，仅声明 Config（`serverUrl`、`checkpoint`，均 volatile）。
- `client.js`：Client 半部，注册两个槽：
  - `sidebar.panellist`（id `drawing`，label「画图」）→ 侧栏面板导航图标；
  - `main`（key `drawing`）→ 中央画图面板。
- 视觉参照 LocModel 画图页样式（见 dsh-theme-locmodel/docs/locmodel-styles.css 的 `.img-*`、`.comfy-*` 段），类名加 `dp-` 前缀，颜色用主题 token。

## ComfyUI 流程

1. `POST {server}/prompt`，body 为内置 txt2img 工作流（节点 3 KSampler / 4 CheckpointLoaderSimple / 5 EmptyLatentImage / 6·7 CLIPTextEncode / 8 VAEDecode / 9 SaveImage），参数注入对应节点。
2. 每 800ms 轮询 `GET {server}/history/{prompt_id}`，直到 `outputs.*.images[0]` 出现或 10 分钟超时。
3. 取图 `GET {server}/view?filename=&subfolder=&type=output`。

## 后续迭代候选

- 生成图落盘（outputDir）与历史记录；
- 工作流列表弹窗（导入/保存 ComfyUI workflow，参照 LocModel `.comfy-list`）；
- img2img（参考图上传 → LoadImage 节点）；
- 对话内画图卡片与 agent 工具 `comfy_draw`；
- Host 侧 CORS 代理；
- 无限画布模式（LocModel `.cv-*` 样式）。
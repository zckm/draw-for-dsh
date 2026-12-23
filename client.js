// 画图插件 Client 半部：侧栏面板图标 + 中央「画图」面板 + ComfyUI 客户端。
// 视觉对齐 LocModel 画图页截图：头部（标题+表单/画布切换+右侧按钮）、
// 左栏表单（模型、描述、反向词折叠、比例/清晰度 chips、张数/种子、工作流说明折叠、全宽生成按钮）、
// 右栏空状态与结果网格、查看器。类名加 dp- 前缀，颜色走 --dsw-alias-* token。
// 画布模式为二期，切换按钮暂为禁用占位。
window.__ModuleLoader__.load({
  id: '@local/dsh-plugin-draw',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    // ---------------------------------------------------------- ComfyUI 客户端
    // 三套内置工作流，匹配常见安装：checkpoint 文生图 / Qwen-Image 文生图 / WAN 2.2 文生视频。
    const WORKFLOWS = {
      'txt2img': {
        label: 'txt2img（内置）',
        build(o) {
          return {
            '3': { class_type: 'KSampler', inputs: { seed: o.seed, steps: o.steps, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
            '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: o.checkpoint || '' } },
            '5': { class_type: 'EmptyLatentImage', inputs: { width: o.width, height: o.height, batch_size: o.count } },
            '6': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['4', 1] } },
            '7': { class_type: 'CLIPTextEncode', inputs: { text: o.negative, clip: ['4', 1] } },
            '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
            '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'dsh_draw', images: ['8', 0] } },
          };
        },
      },
      'qwen_image': {
        label: 'Qwen-Image 文生图',
        build(o) {
          return {
            '3': { class_type: 'KSampler', inputs: { seed: o.seed, steps: o.steps, cfg: 4, sampler_name: 'euler', scheduler: 'simple', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
            '4': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen_image_2.1_bf16.safetensors', weight_dtype: 'default' } },
            '5': { class_type: 'EmptyLatentImage', inputs: { width: o.width, height: o.height, batch_size: o.count } },
            '6': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['8', 0] } },
            '7': { class_type: 'CLIPTextEncode', inputs: { text: o.negative, clip: ['8', 0] } },
            '8': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors', type: 'qwen_image' } },
            '9': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' } },
            '10': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['9', 0] } },
            '11': { class_type: 'SaveImage', inputs: { filename_prefix: 'dsh_draw', images: ['10', 0] } },
          };
        },
      },
      'wan22_t2v': {
        label: 'WAN 2.2 文生视频',
        build(o) {
          return {
            '3': { class_type: 'KSampler', inputs: { seed: o.seed, steps: o.steps, cfg: 6, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1, model: ['4', 0], positive: ['8', 0], negative: ['9', 0], latent_image: ['10', 0] } },
            '4': { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors', weight_dtype: 'default' } },
            '5': { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors', weight_dtype: 'default' } },
            '6': { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan' } },
            '7': { class_type: 'VAELoader', inputs: { vae_name: 'wan_2.1_vae.safetensors' } },
            '8': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['6', 0] } },
            '9': { class_type: 'CLIPTextEncode', inputs: { text: o.negative, clip: ['6', 0] } },
            '10': { class_type: 'EmptyHunyuanLatentVideo', inputs: { width: o.width, height: o.height, length: o.length, batch_size: 1 } },
            '11': { class_type: 'KSampler', inputs: { seed: o.seed + 1, steps: o.steps, cfg: 6, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1, model: ['5', 0], positive: ['8', 0], negative: ['9', 0], latent_image: ['3', 0] } },
            '12': { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['7', 0] } },
            '13': { class_type: 'CreateVideo', inputs: { images: ['12', 0], fps: 16 } },
            '14': { class_type: 'SaveVideo', inputs: { video: ['13', 0], filename_prefix: 'dsh_draw', format: 'auto' } },
          };
        },
      },
    };

    function buildWorkflow(kind, opts) {
      const wf = (WORKFLOWS[kind] || WORKFLOWS['txt2img']).build(opts);
      return wf;
    }

    // 模块级活动任务：切面板卸载组件后，重新挂载时据此恢复轮询。
    let activeJob = null;

    // Electron 窗口里 location.origin 是 dsh-app:// 自定义 scheme，WebSocket 不认；按 host 重建 http origin。
    const httpOrigin = () => (/^https?:$/.test(location.protocol) ? location.origin : 'http://' + location.host);

    // 提交工作流，返回 prompt_id。载体只放行 GET/HEAD：POST 语义用 m/b 参数带给代理，由 Host 代为发起。
    async function submitJob(server, workflow, signal) {
      const payload = JSON.stringify({ prompt: workflow, client_id: 'dsh-plugin-draw' });
      const res = await fetch(proxied(server, '/prompt') + '&m=POST&b=' + encodeURIComponent(payload), { signal });
      if (!res.ok) throw new Error('POST /prompt ' + res.status + ': ' + (await res.text()).slice(0, 200));
      return (await res.json()).prompt_id;
    }

    // 轮询 /history 直到出图或超时；进度由 Host 持有的 ComfyUI WS 喂给 /dsh-draw/progress。
    async function pollJob(server, prompt_id, onTick, signal, onProgress) {
      const started = Date.now();
      for (;;) {
        if (signal && signal.aborted) throw new Error('已取消');
          const hist = await fetch(proxied(server, '/history/' + prompt_id), { signal }).then((r) => r.json());
          const entry = hist[prompt_id];
          if (entry) {
            const outputs = entry.outputs || {};
            for (const key of Object.keys(outputs)) {
              const imgs = outputs[key].images || outputs[key].videos || outputs[key].gifs;
              if (imgs && imgs.length) {
                return imgs.map((img) => ({
                  filename: img.filename,
                  subfolder: img.subfolder || '',
                  type: img.type || 'output',
                  ms: Date.now() - started,
                }));
              }
            }
            if (entry.status && entry.status.completed) throw new Error('生成结束但没有图片输出');
          }
          if (onProgress) {
            try {
              const pr = await fetch('/dsh-draw/progress?pid=' + prompt_id, { signal }).then((r) => r.json());
              if (pr && pr.v != null) onProgress(pr.v, pr.max);
            } catch { /* 进度缺省不影响出图 */ }
          }
          onTick(Date.now() - started);
          await new Promise((r) => setTimeout(r, 800));
        if (Date.now() - started > 10 * 60 * 1000) throw new Error('超时（10 分钟）');
      }
    }

    // 同源代理：浏览器不直连 ComfyUI（CORS），一律走 Host 的 /dsh-draw/proxy。
    function proxied(server, path) {
      return '/dsh-draw/proxy?url=' + encodeURIComponent(server + path);
    }

    function viewUrl(server, img) {
      const q = new URLSearchParams({ filename: img.filename, type: img.type });
      if (img.subfolder) q.set('subfolder', img.subfolder);
      return proxied(server, '/view?' + q.toString());
    }

    // 拉取可用底模列表（CheckpointLoaderSimple 的 ckpt_name 选项）。
    async function listCheckpoints(server) {
      const info = await fetch(proxied(server, '/object_info/CheckpointLoaderSimple')).then((r) => r.json());
      const names = info && info.CheckpointLoaderSimple && info.CheckpointLoaderSimple.input
        && info.CheckpointLoaderSimple.input.required && info.CheckpointLoaderSimple.input.required.ckpt_name;
      return Array.isArray(names) ? names[0] : [];
    }

    // ---------------------------------------------------------- 样式
    const CSS = [
      '.dp-page { display: flex; flex-direction: column; height: 100%; overflow-y: auto; }',
      '.dp-head { display: flex; align-items: center; gap: 14px; padding: 14px 24px 0; flex-wrap: wrap; }',
      '.dp-title { font-size: 17px; font-weight: 700; color: var(--dsw-alias-label-primary); }',
      '.dp-seg { display: inline-flex; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; padding: 2px; background: var(--dsw-alias-bg-layer-2); }',
      '.dp-seg button { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); padding: 5px 14px; border-radius: 7px; font: inherit; font-size: 13px; cursor: pointer; }',
      '.dp-seg button.on { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }',
      '.dp-seg button:disabled { opacity: .5; cursor: default; }',
      '.dp-head-acts { margin-left: auto; display: flex; gap: 8px; flex-wrap: wrap; }',
      '.dp-hbtn { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; padding: 7px 14px; font: inherit; font-size: 13px; cursor: pointer; }',
      '.dp-hbtn:hover { background: var(--dsw-alias-bg-layer-2); }',
      '.dp-wrap { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: 18px; align-items: start; padding: 14px 24px 24px; max-width: 1320px; }',
      '@media (max-width: 980px) { .dp-wrap { grid-template-columns: 1fr; } }',
      '.dp-form { position: sticky; top: 0; display: flex; flex-direction: column; gap: 14px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; padding: 18px; }',
      '.dp-lbl { font-size: 13.5px; font-weight: 700; color: var(--dsw-alias-label-primary); }',
      '.dp-field { display: flex; flex-direction: column; gap: 6px; }',
      '.dp-input { box-sizing: border-box; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px 10px; font: inherit; font-size: 13px; width: 100%; min-width: 0; }',
      '.dp-form textarea { resize: vertical; line-height: 1.6; min-height: 96px; }',
      '.dp-help { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-idle-primary); }',
      '.dp-sum { font-size: 13px; color: var(--dsw-alias-label-secondary); cursor: pointer; }',
      '.dp-chips { display: flex; flex-wrap: wrap; gap: 8px; }',
      '.dp-chip { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); border-radius: 999px; padding: 6px 14px; font: inherit; font-size: 12.5px; cursor: pointer; }',
      '.dp-chip.on { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }',
      '.dp-row2 { display: grid; grid-template-columns: 1fr 1.3fr; gap: 10px; }',
      '.dp-btn { background: var(--dsw-alias-brand-primary); color: #fff; border: 0; border-radius: 10px; padding: 12px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; width: 100%; }',
      '.dp-btn:hover:not(:disabled) { filter: brightness(.92); }',
      '.dp-btn:disabled { opacity: .55; cursor: default; }',
      '.dp-err { font-size: 12.5px; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); border-radius: 8px; padding: 8px 10px; white-space: pre-wrap; word-break: break-word; }',
      '.dp-status { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dsw-alias-label-secondary); }',
      '.dp-spin { width: 14px; height: 14px; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); border-radius: 50%; animation: dp-rot 1s linear infinite; }',
      '@keyframes dp-rot { to { transform: rotate(360deg); } }',
      '.dp-empty { border: 1.5px dashed var(--dsw-alias-border-l2); border-radius: 14px; min-height: 360px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--dsw-alias-label-secondary); }',
      '.dp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }',
      '.dp-card { margin: 0; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; overflow: hidden; }',
      '.dp-thumb { position: relative; background: var(--dsw-alias-bg-layer-2); cursor: zoom-in; overflow: hidden; aspect-ratio: 1; }',
      '.dp-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }',
      '.dp-thumb video { width: 100%; height: 100%; object-fit: cover; display: block; }',
      '.dp-card figcaption { padding: 9px 11px 10px; }',
      '.dp-p { font-size: 13px; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--dsw-alias-label-primary); }',
      '.dp-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; font-size: 11.5px; color: var(--dsw-alias-state-idle-primary); flex-wrap: wrap; }',
      '.dp-acts { display: flex; gap: 10px; }',
      '.dp-acts a, .dp-acts button { color: var(--dsw-alias-state-idle-primary); background: none; border: 0; padding: 0; font: inherit; font-size: 11.5px; cursor: pointer; text-decoration: none; }',
      '.dp-acts a:hover, .dp-acts button:hover { color: var(--dsw-alias-brand-primary); }',
      '.dp-viewer { position: fixed; inset: 0; background: rgba(10, 10, 10, .88); z-index: 90; display: flex; align-items: center; justify-content: center; }',
      '.dp-viewer img { max-width: 92vw; max-height: 84vh; border-radius: 10px; background: #000; transition: transform .15s; }',
      '.dp-vw-btns { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; }',
      '.dp-vw-btns button { background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .14); color: #F2F0EB; border-radius: 8px; padding: 6px 12px; font-size: 12.5px; cursor: pointer; }',
      '.dp-vw-btns button:hover { background: rgba(255, 255, 255, .2); }',
      '.dp-vw-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 46px; height: 64px; border: 0; border-radius: 10px; background: rgba(255, 255, 255, .08); color: #fff; font-size: 34px; line-height: 1; cursor: pointer; }',
      '.dp-vw-nav:hover { background: rgba(255, 255, 255, .18); }',
      '.dp-vw-nav.prev { left: 16px; }',
      '.dp-vw-nav.next { right: 16px; }',
      '.dp-vw-zoom { position: absolute; bottom: 22px; left: 50%; transform: translateX(-50%); background: rgba(0, 0, 0, .6); color: #fff; font-size: 12.5px; padding: 4px 12px; border-radius: 20px; font-variant-numeric: tabular-nums; }',
    ].join('\n');

    // ---------------------------------------------------------- 图标
    function PanelIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block' },
      },
        h('path', { d: 'M12 21a9 9 0 1 1 9-9c0 2-1.3 3.2-3 3.2h-2.2a2.3 2.3 0 0 0-1.6 3.9c.5.6.2 1.9-1 1.9z' }),
        h('circle', { cx: 7.5, cy: 10.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 11, cy: 7, r: 1.1, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 15.5, cy: 8.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
      );
    }

    // ---------------------------------------------------------- 查看器
    function Viewer({ items, index, onIndex, onClose }) {
      const [zoom, setZoom] = React.useState(1);
      const it = items[index];
      React.useEffect(() => { setZoom(1); }, [index]);
      React.useEffect(() => {
        const onKey = (e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
          if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [index, items.length]);
      return h(
        'div',
        { className: 'dp-viewer', onClick: onClose },
        /\.(mp4|webm|mov)$/i.test(it.filename)
          ? h('video', { src: it.url, controls: true, autoPlay: true, loop: true, style: { transform: 'scale(' + zoom + ')' }, onClick: (e) => e.stopPropagation() })
          : h('img', { src: it.url, alt: it.prompt, style: { transform: 'scale(' + zoom + ')' }, onClick: (e) => e.stopPropagation() }),
        h(
          'div',
          { className: 'dp-vw-btns', onClick: (e) => e.stopPropagation() },
          h('button', { type: 'button', onClick: () => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2))) }, '−'),
          h('button', { type: 'button', onClick: () => setZoom(1) }, '100%'),
          h('button', { type: 'button', onClick: () => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))) }, '+'),
          h('button', { type: 'button', onClick: onClose }, '关闭'),
        ),
        index > 0 ? h('button', { className: 'dp-vw-nav prev', type: 'button', onClick: (e) => { e.stopPropagation(); onIndex(index - 1); } }, '‹') : null,
        index < items.length - 1 ? h('button', { className: 'dp-vw-nav next', type: 'button', onClick: (e) => { e.stopPropagation(); onIndex(index + 1); } }, '›') : null,
        zoom !== 1 ? h('div', { className: 'dp-vw-zoom' }, Math.round(zoom * 100) + '%') : null,
      );
    }

    // 比例 chips → 1K 基准尺寸；清晰度 chips 为倍率。
    const RATIOS = [['1:1', 1024, 1024], ['3:4', 768, 1024], ['4:3', 1024, 768], ['9:16', 576, 1024], ['16:9', 1024, 576]];
    const RES = [['1K', 1], ['2K', 2], ['4K', 4]];

    // ---------------------------------------------------------- 画图页
    function DrawPage({ server, remote }) {
      const [prompt, setPrompt] = React.useState('');
      const [negative, setNegative] = React.useState('');
      const [ratio, setRatio] = React.useState('1:1');
      const [res, setRes] = React.useState('4K');
      const [custom, setCustom] = React.useState(null); // 自定义时的 [w, h]
      const [count, setCount] = React.useState(1);
      const [seed, setSeed] = React.useState('');
      const [steps, setSteps] = React.useState(20);
      const [ckpt, setCkpt] = React.useState('');
      const [ckpts, setCkpts] = React.useState([]);
      const [busy, setBusy] = React.useState(false);
      const [elapsed, setElapsed] = React.useState(0);
      const [step, setStep] = React.useState(null);
      const [error, setError] = React.useState('');
      const [items, setItems] = React.useState([]);
      const [viewerIdx, setViewerIdx] = React.useState(-1);
      const [srvDraft, setSrvDraft] = React.useState(server);
      const [connecting, setConnecting] = React.useState(false);
      const [workflow, setWorkflow] = React.useState('txt2img');
      const [dur, setDur] = React.useState(5);
      const abortRef = React.useRef(null);

      // 历史持久化：按服务地址存 localStorage，刷新不丢。
      const STORE_KEY = 'dsh-plugin-draw:items';
      React.useEffect(() => {
        try {
          const raw = localStorage.getItem(STORE_KEY);
          if (raw) setItems(JSON.parse(raw));
        } catch { /* 损坏则忽略 */ }
      }, []);
      React.useEffect(() => {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(items)); } catch { /* 满则忽略 */ }
      }, [items]);

      React.useEffect(() => {
        let on = true;
        listCheckpoints(server).then((list) => { if (on) { setCkpts(list); if (list.length) setCkpt((c) => c || list[0]); } }).catch(() => {});
        return () => { on = false; };
      }, [server]);

      const base = RATIOS.find((r) => r[0] === ratio) || RATIOS[0];
      const mult = (RES.find((r) => r[0] === res) || RES[0])[1];
      const width = custom ? custom[0] : base[1] * mult;
      const height = custom ? custom[1] : base[2] * mult;

      const run = async () => {
        if (!prompt.trim() || busy) return;
        if (workflow === 'txt2img' && !ckpt) {
          setError('checkpoints 目录里没有底模文件：请切换工作流到 Qwen-Image 或 WAN 2.2，或往 ComfyUI 的 models/checkpoints 放一个 .safetensors。');
          return;
        }
        setBusy(true); setError(''); setElapsed(0); setStep(null);
        abortRef.current = new AbortController();
        try {
          const pid = await submitJob(server, buildWorkflow(workflow, {
            prompt,
            negative: negative.trim() || '低清、解剖结构错误、手部畸形、水印、文字',
            width, height, steps,
            count: Math.max(1, count | 0),
            // KSampler 的 seed 校验最小为 0；「随机」时由 JS 生成非负随机数。
            seed: seed.trim() === '' || seed.trim() === '随机'
              ? Math.floor(Math.random() * 0x7fffffff)
              : Math.max(0, Number(seed) || 0),
            checkpoint: ckpt,
            length: dur * 16 + 1,
          }), abortRef.current.signal);
          activeJob = { server, prompt_id: pid, prompt };
          const imgs = await pollJob(server, pid, setElapsed, abortRef.current.signal, (v, max) => setStep({ v, max }));
          const now = Date.now();
          setItems((list) => [...imgs.map((img, i) => ({ ...img, url: viewUrl(server, img), prompt, at: now + i })), ...list]);
        } catch (e) {
          setError(String(e && e.message ? e.message : e));
        } finally {
          setBusy(false);
          abortRef.current = null;
          activeJob = null;
        }
      };

      // 切面板卸载后重新挂载：有活动任务就恢复轮询（进度/耗时继续显示）。
      React.useEffect(() => {
        if (!activeJob || activeJob.server !== server) return;
        let on = true;
        setBusy(true);
        abortRef.current = new AbortController();
        pollJob(server, activeJob.prompt_id, setElapsed, abortRef.current.signal, (v, max) => setStep({ v, max }))
          .then((imgs) => {
            if (!on) return;
            const now = Date.now();
            setItems((list) => [...imgs.map((img, i) => ({ ...img, url: viewUrl(server, img), prompt: activeJob.prompt, at: now + i })), ...list]);
          })
          .catch((e) => { if (on) setError(String(e && e.message ? e.message : e)); })
          .finally(() => { if (on) { setBusy(false); abortRef.current = null; activeJob = null; } });
        return () => { on = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      // 连接：先校验地址（拉底模列表），通过才写回插件 Config。
      const connect = async () => {
        const url = srvDraft.trim().replace(/\/$/, '');
        if (!url) { setError('请填写服务器地址'); return; }
        setConnecting(true); setError('');
        try {
          const list = await listCheckpoints(url);
          setCkpts(list);
          if (list.length) setCkpt((c) => c || list[0]);
          await remote.settings.mutate('dsh-plugin-draw', [{ op: 'set', path: ['serverUrl'], value: url }], undefined);
        } catch (e) {
          setError('连接失败：' + String(e && e.message ? e.message : e));
        } finally {
          setConnecting(false);
        }
      };

      return h(
        'div',
        { className: 'dp-page' },
        h('style', null, CSS),
        // 头部：标题 + 表单/画布 + 右侧按钮
        h(
          'div',
          { className: 'dp-head' },
          h('span', { className: 'dp-title' }, '画图'),
          h(
            'div',
            { className: 'dp-seg' },
            h('button', { className: 'on', type: 'button' }, '表单'),
            h('button', { type: 'button', disabled: true, title: '画布模式为二期' }, '画布'),
          ),
          h(
            'div',
            { className: 'dp-head-acts' },
            h('button', { className: 'dp-hbtn', type: 'button', disabled: true, title: '二期：生成图落盘后开放' }, '打开作品文件夹'),
            h('button', { className: 'dp-hbtn', type: 'button', onClick: () => window.open(server, '_blank') }, 'ComfyUI'),
            h('button', { className: 'dp-hbtn', type: 'button', disabled: true, title: '二期：模型管理后开放' }, '下载画图模型'),
          ),
        ),
        h(
          'div',
          { className: 'dp-wrap' },
          // 左栏：表单
          h(
            'div',
            { className: 'dp-form' },
            h(
              'div',
              { className: 'dp-field' },
              h('span', { className: 'dp-lbl' }, '画图服务地址'),
              h(
                'div',
                { style: { display: 'flex', gap: 8 } },
                h('input', {
                  className: 'dp-input',
                  style: { flex: '1 1 auto', minWidth: 0 },
                  value: srvDraft,
                  placeholder: 'http://192.168.3.31:8188',
                  onChange: (e) => setSrvDraft(e.target.value),
                }),
                h('button', { className: 'dp-hbtn', type: 'button', disabled: connecting, onClick: connect, style: { flex: '0 0 auto', whiteSpace: 'nowrap' } }, connecting ? '连接中…' : '连接'),
              ),
              h('div', { className: 'dp-help' }, '改地址后点「连接」，校验通过即保存进插件配置。'),
            ),
            h(
              'div',
              { className: 'dp-field' },
              h('span', { className: 'dp-lbl' }, '模型'),
              h('select', { className: 'dp-input', value: ckpt, onChange: (e) => setCkpt(e.target.value) },
                ckpts.length === 0 ? h('option', { value: '' }, 'ComfyUI · 默认底模') : null,
                ...ckpts.map((c) => h('option', { key: c, value: c }, 'ComfyUI · ' + c)),
              ),
            ),
            h(
              'div',
              { className: 'dp-field' },
              h('span', { className: 'dp-lbl' }, '工作流'),
              h(
                'select',
                { className: 'dp-input', value: workflow, onChange: (e) => setWorkflow(e.target.value) },
                ...Object.entries(WORKFLOWS).map(([key, w]) => h('option', { key, value: key }, w.label)),
              ),
              h('div', { className: 'dp-help' }, '二期：支持导入 / 保存 ComfyUI 工作流。'),
            ),
            workflow === 'wan22_t2v'
              ? h(
                'div',
                { className: 'dp-field' },
                h('span', { className: 'dp-lbl' }, '时长'),
                h(
                  'select',
                  { className: 'dp-input', value: dur, onChange: (e) => setDur(Number(e.target.value)) },
                  h('option', { value: 3 }, '3 秒'),
                  h('option', { value: 5 }, '5 秒'),
                ),
              )
              : null,
            h(
              'div',
              { className: 'dp-field' },
              h('span', { className: 'dp-lbl' }, '描述你想要的画面'),
              h('textarea', {
                className: 'dp-input',
                rows: 4,
                value: prompt,
                placeholder: '一只橘猫在窗台上打哈欠',
                onChange: (e) => setPrompt(e.target.value),
              }),
              h('div', { className: 'dp-help' }, '用 ComfyUI 工作流生成，能不能写中文取决于工作流里的模型。写清楚主体、场景、风格、光线，效果更好。'),
            ),
            h(
              'details',
              null,
              h('summary', { className: 'dp-sum' }, '不想出现的内容（反向提示词）'),
              h('textarea', {
                className: 'dp-input',
                style: { marginTop: 8 },
                value: negative,
                placeholder: '低清、解剖结构错误、手部畸形、水印、文字',
                onChange: (e) => setNegative(e.target.value),
              }),
            ),
            h(
              'div',
              { className: 'dp-field' },
              h('span', { className: 'dp-lbl' }, '画面比例和清晰度'),
              h(
                'div',
                { className: 'dp-chips' },
                ...RATIOS.map(([name]) => h('button', {
                  key: name, type: 'button',
                  className: 'dp-chip' + (ratio === name && !custom ? ' on' : ''),
                  onClick: () => { setRatio(name); setCustom(null); },
                }, name)),
              ),
              h(
                'div',
                { className: 'dp-chips', style: { marginTop: 8 } },
                ...RES.map(([name]) => h('button', {
                  key: name, type: 'button',
                  className: 'dp-chip' + (res === name && !custom ? ' on' : ''),
                  onClick: () => { setRes(name); setCustom(null); },
                }, name)),
                h('button', {
                  type: 'button',
                  className: 'dp-chip' + (custom ? ' on' : ''),
                  onClick: () => setCustom(custom ? null : [width, height]),
                }, '自定义'),
              ),
              custom
                ? h(
                  'div',
                  { style: { display: 'flex', gap: 8, marginTop: 8 } },
                  h('input', { className: 'dp-input', type: 'number', value: custom[0], onChange: (e) => setCustom([Number(e.target.value) || 1024, custom[1]]) }),
                  h('input', { className: 'dp-input', type: 'number', value: custom[1], onChange: (e) => setCustom([custom[0], Number(e.target.value) || 1024]) }),
                )
                : null,
              h('div', { className: 'dp-help' }, '实际尺寸 ' + width + '×' + height + '。4K 出图比 1K 慢十几倍、显存占用也大很多，建议先用 1K 出满意的图，再用同样的种子出 4K。'),
            ),
            h(
              'div',
              { className: 'dp-row2' },
              h('div', { className: 'dp-field' }, h('span', { className: 'dp-lbl' }, '张数'), h('input', { className: 'dp-input', type: 'number', min: 1, value: count, onChange: (e) => setCount(Number(e.target.value) || 1) })),
              h('div', { className: 'dp-field' }, h('span', { className: 'dp-lbl' }, '种子'), h('input', { className: 'dp-input', value: seed, placeholder: '随机', onChange: (e) => setSeed(e.target.value) })),
            ),
            h(
              'details',
              null,
              h('summary', { className: 'dp-sum' }, 'ComfyUI 工作流说明'),
              h('div', { className: 'dp-help', style: { marginTop: 8 } }, '内置 txt2img 工作流：CheckpointLoaderSimple → CLIPTextEncode ×2 → EmptyLatentImage → KSampler → VAEDecode → SaveImage。步数固定 20、CFG 7、euler/normal；底模取上面所选。'),
            ),
            h(
              'button',
              { className: 'dp-btn', type: 'button', disabled: busy || !prompt.trim(), onClick: run },
              busy ? '生成中…' : '生成',
            ),
            busy
              ? h(
                'div',
                { className: 'dp-status' },
                h('span', { className: 'dp-spin' }),
                '已用时 ' + Math.round(elapsed / 1000) + ' s' + (step ? ' · 第 ' + step.v + '/' + step.max + ' 步' : ''),
                h('button', { className: 'dp-hbtn', type: 'button', onClick: () => abortRef.current && abortRef.current.abort() }, '取消'),
              )
              : null,
            error ? h('div', { className: 'dp-err' }, error) : null,
          ),
          // 右栏：空状态 / 结果
          items.length === 0
            ? h(
              'div',
              { className: 'dp-empty' },
              h(PanelIcon, { size: 44 }),
              h('div', null, '生成的图片会显示在这里'),
              h('div', { style: { fontSize: 12.5 } }, '同时自动保存在电脑上，点「打开作品文件夹」可以找到'),
            )
            : h(
              'div',
              { className: 'dp-grid' },
              ...items.map((it, i) =>
                h(
                  'figure',
                  { className: 'dp-card', key: it.filename + it.at },
                  h(
                    'div',
                    { className: 'dp-thumb', onClick: () => setViewerIdx(i) },
                    /\.(mp4|webm|mov)$/i.test(it.filename)
                      ? h('video', { src: it.url, muted: true, preload: 'metadata' })
                      : h('img', { src: it.url, loading: 'lazy', alt: it.prompt }),
                  ),
                  h(
                    'figcaption',
                    null,
                    h('div', { className: 'dp-p' }, it.prompt),
                    h(
                      'div',
                      { className: 'dp-meta' },
                      h('span', null, (it.ms / 1000).toFixed(1) + ' s'),
                      h(
                        'span',
                        { className: 'dp-acts' },
                        h('a', { href: it.url, download: it.filename }, '下载'),
                        h('button', { type: 'button', onClick: () => { setItems((list) => list.filter((x) => x !== it)); setViewerIdx(-1); } }, '移除'),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ),
        viewerIdx >= 0 && items[viewerIdx]
          ? h(Viewer, { items, index: viewerIdx, onIndex: setViewerIdx, onClose: () => setViewerIdx(-1) })
          : null,
      );
    }

    // ---------------------------------------------------------- 注册
    return {
      inject: ['slots', 'remote', 'remote.settings'],
      apply(ctx, config) {
        const server = (config.serverUrl.get() || 'http://192.168.3.31:8188').replace(/\/$/, '');
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'drawing', order: 20, label: () => '画图',
        }, PanelIcon));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'drawing',
        }, () => h(DrawPage, { server, remote: ctx.remote })));
      },
    };
  },
});
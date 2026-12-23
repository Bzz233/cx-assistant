# 超星学习通刷课答题助手（cx-assistant）

面向超星学习通的自动化学习辅助工具，基于 **Vite + TypeScript** 构建，同时打包输出 **油猴脚本（Userscript）** 与 **Chrome / Edge MV3 扩展**。

> **定位与声明**：仅用于个人常规课程学习辅助与界面效率提升。**默认「仅填不交」**，**不包含也不支持任何线上考试自动作答功能**。

---

## 一键安装

### 方案 1：油猴脚本（支持自动更新）
1. 先在浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)（或 ScriptCat）。
2. 点击下方直链，浏览器会自动弹出脚本安装页：
   - **[👉 点击一键安装 cx-assistant.user.js](https://raw.githubusercontent.com/Bzz233/cx-assistant/main/cx-assistant.user.js)**
   - 已配置 `@updateURL` / `@downloadURL`，后续版本发布后油猴会自动提示升级。

### 方案 2：Chrome / Edge MV3 扩展（推荐，内置完整字体表 & 跨域 PDF 快滑）
1. 前往 **[Releases 最新版本](https://github.com/Bzz233/cx-assistant/releases/latest)** 下载 `cx-assistant-mv3-v0.6.11.zip` 并解压到固定文件夹。
2. 打开浏览器 `chrome://extensions`（Edge 为 `edge://extensions`），开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择解压后的文件夹。
   > **升级提示**：更新版本时请把新 `.zip` **直接解压覆盖原文件夹**再点扩展卡片上的 **刷新（↻）**，不要先移除，以免扩展 ID 变更导致已保存的 API Key 与偏好丢失。

---

## 主要功能

- **自适应视频策略与多视频防风控**
  - 自动静音播放，安全倍速限制 `1.0x ~ 2.0x`（禁止倍速时自动回落 `1.0x`）。
  - 精确识别禁拖文案：出现「不可拖拽 / 禁止快进」标记为禁止，未出现则判定为允许。
  - **多视频单视频严格锁定顺序播放**：完成当前视频前不会抢切到其他视频，自动暂停多余并发视频并带 **4 秒 `.play()` 冷却**，防止触发平台风控。
  - 提供可选开关 **`可拖视频拖尾`**（默认关闭）：仅在平台允许拖拽时单次尝试跳至末尾前 2 秒。
  - 支持视频随堂弹题（`.ans-videoquiz`）AI 作答与有限次候选试错兜底。
- **全类型常规任务点支持**
  - **文档 / PPT / PDF**：快速分段滑动（`max(900px, 总高度/8)`，180ms 间隔，支持通用 `overflow-y` 容器兜底与防抖重试）；**MV3 扩展版内置 `pan-scroller.js` 支持 `pan-yz.chaoxing.com` 跨域 PDF 自动快滑**。
  - **章节测验**：支持单选、多选、判断、填空（含 UEditor / 多空合并）、数学公式与图文标注；开启「自动提交」后支持二次确认弹窗点击。
  - **课程讨论题**：支持入口卡片与详情页跨标签页自动生成回复，开启「自动提交」后发表并自动返回。
  - **外链点击任务点**：跨 iframe 去重，优先真实点击 `a#hyperlink`（保留 JS 点击监听、Cookie 与真实 Referer），随后自动关闭返回。
  - **投票 / 问卷任务点**：支持 `zt/vote/index-pc-new.html` 入口卡片与详情页自动投票（兼容提交后整页跳转结果页与单选即提交）。
  - **跳过无任务点**：严格区分 `jobid` 与模板残留 `_jobid`、隐藏图标及「非任务点」标签，无任务点或已完成时自动推进。
- **待刷列表与章节目录**：控制页内置可折叠目录，支持搜索、「只看未完成 / 待核对」筛选、完成状态标注、快捷控制与点击跳章。
- **双模式 AI 接口（自备 API Key）**：支持 **`纯文字`** / **`文字+图片`** 双模式、多配置切换与思维链解析（内置 DeepSeek、`DeepSeek-V4.1-Flash`、硅基流动、通义千问、智谱 GLM、Kimi、Gemini 兼容端点、OpenAI、本地 Ollama 预设）。
- **`font-cxsecret` 字体解码**：纯 JS TTF / WOFF 解包 + 16×16 二值位图 IoU 匹配引擎，支持 `unitsPerEm` 归一化与 KaTeX / MathJax 公式文本还原。
- **独立「暂停」控制与安全保护**：随时一键中止倒计时、请求与视频播放；检测到验证码/安全验证弹窗立即暂停等待人工处理。
- **双外观主题**：默认 **`经典深色`**；可在「AI / 字体 → 3. 外观主题」切换为 **`Gemini 主题`**（高清立绘背景 + 羽化透明挂件 + 实时 **文字透明度** 滑块）。

---

## 油猴用户：字体位图表配置

Chrome MV3 扩展已内置 [font-bitmap-16.json](https://github.com/Bzz233/cx-assistant/blob/main/font-bitmap-16.json)（21,634 字），无需手动配置。

油猴用户仅在遇到 **「检测到加密字体未解码」** 的课程时，前往面板 **「AI / 字体 → 2. font-cxsecret 字体解码」** 填入以下任一直链并点击 **「拉取并缓存」**（缓存一次后长期有效）：
- **jsDelivr 加速直链（推荐）**：`https://cdn.jsdelivr.net/gh/Bzz233/cx-assistant@main/font-bitmap-16.json`
- **GitHub Raw 直链**：`https://raw.githubusercontent.com/Bzz233/cx-assistant/main/font-bitmap-16.json`

---

## 注意事项与免责声明

1. **隐私与 API Key**：本脚本不内置任何作者个人 Key，不收集或上传任何账号、Cookie、课程数据或 API Key。配置与 Key 仅保存在本地浏览器存储中，仅在你发起答题请求时发送至你自己配置的 AI 端点。脚本声明 `@connect *` 仅用于兼容任意自定义中转域名或本地 Ollama 服务。
2. **默认仅填不交 & 不含考试功能**：章节测验与讨论默认只填充不提交，请核对后手动提交；本项目不支持也不适配任何线上考试页面。
3. **验证码与弹出窗口**：触发验证码/安全验证时会立刻暂停等待人工处理；跨页讨论、外链与投票任务会短暂打开新标签页并在完成后自动关闭返回，请允许站点弹出窗口。
4. **问题反馈**：若某课程未识别到任务点/题目，请点击面板 **「诊断页/字体」**，复制「日志」中的脱敏诊断信息提交至 [Issues](https://github.com/Bzz233/cx-assistant/issues)。
5. **图片素材版权声明**：内置的 Gemini 主题背景人物图与右上角小挂件图片均**从网络搜寻获得**，仅供个人学习界面美化展示；**如有侵权，请通过 Issues 联系作者，确认后将立即删除或替换**。

---

## 本地开发与构建

```bash
npm install
npm run typecheck   # TypeScript 类型检查
npm run build       # 同时构建油猴脚本 (dist/userscript/) 与 MV3 扩展 (dist/extension/)
npm test            # 运行全部 37 组单元测试
```

---

## 更新日志（v0.6.11）

- **优化（任务点识别）**：严格区分 `jobid` 与模板残留 `_jobid`，过滤隐藏图标与显式「非任务点」占位，减少军事理论等课程的误判卡住；诊断日志新增 `[任务点明细#N]`。
- **修复（文档翻阅卡住）**：跨域 PDF 增加重试机制（2.5s × 最多 8 次），同源零高度增加 3 周期防抖，补充通用 `overflow-y: auto|scroll` 最大容器兜底扫描与 36 步懒加载上限。
- **历史（v0.6.10 ~ v0.6.8）**：同源与 MV3 跨域 PDF 快速分段滑动、可选 `可拖视频拖尾` 开关、多视频单视频严格锁定顺序播放防风控。
- **历史（v0.6.7 及更早）**：真实点击外链追踪链接（`a#hyperlink` + Referer）、投票跨页结果识别、待刷章节目录、Gemini 主题与文字透明度调节、双模式 AI（纯文字/文字+图片）、Vite + TypeScript 双端工程化迁移。

## License

[MIT License](./LICENSE)

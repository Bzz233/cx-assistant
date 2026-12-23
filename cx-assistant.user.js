// ==UserScript==
// @name         超星学习通刷课答题助手
// @namespace    https://greasyfork.org/zh-CN/users/1674675
// @version      0.6.11
// @description  超星学习通自动化学习辅助脚本：自适应视频策略与禁拖识别、独立暂停/中止、验证码暂停、章节待刷目录、视频弹题、跨页讨论、外链追踪与投票问卷处理、双模式 AI（纯文字/文字+图片）与 TTF/WOFF 16×16 字体解码，内置经典深色与可调透明度的 Gemini 主题。
// @author       小梓啊
// @license      MIT
// @homepageURL  https://github.com/Bzz233/cx-assistant
// @supportURL   https://github.com/Bzz233/cx-assistant/issues
// @updateURL    https://raw.githubusercontent.com/Bzz233/cx-assistant/main/cx-assistant.user.js
// @downloadURL  https://raw.githubusercontent.com/Bzz233/cx-assistant/main/cx-assistant.user.js
// @match        *://*.chaoxing.com/*
// @match        *://*.edu.cn/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_notification
// @grant        GM_openInTab
// @grant        window.close
// @grant        unsafeWindow
// @connect      *
// @run-at       document-end
// @noframes
// ==/UserScript==

(function() {
  "use strict";
  const AI_PRESETS = {
    deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    deepseek_flash: {
      label: "DeepSeek-V4.1-Flash (图文/视觉)",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-flash"
    },
    siliconflow: { label: "硅基流动 (SiliconFlow)", baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-72B-Instruct" },
    qwen: { label: "通义千问 (DashScope)", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
    zhipu: { label: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    moonshot: { label: "Kimi (Moonshot)", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
    gemini: { label: "Google Gemini (兼容端点)", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash" },
    openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    ollama: { label: "本地 Ollama (无需 Key)", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b" }
  };
  const AI_MODES = ["text", "multimodal"];
  const AI_MODE_LABELS = { text: "纯文字", multimodal: "文字+图片" };
  function buildChatCompletionsUrl(baseUrl) {
    const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
    if (!clean) return "";
    if (/\/chat\/completions$/i.test(clean)) return clean;
    return `${clean}/chat/completions`;
  }
  function isLocalLlmUrl(url) {
    return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(url || "").trim());
  }
  function createDefaultAiProfiles() {
    return {
      text: [
        {
          id: "text-default",
          name: "DeepSeek 对话",
          preset: "deepseek",
          baseUrl: "https://api.deepseek.com/v1",
          model: "deepseek-chat",
          apiKey: ""
        }
      ],
      multimodal: [
        {
          id: "multi-deepseek-flash",
          name: "DeepSeek-V4.1-Flash (图文)",
          preset: "deepseek_flash",
          baseUrl: "https://api.deepseek.com/v1",
          model: "deepseek-flash",
          apiKey: ""
        },
        {
          id: "multi-default",
          name: "Qwen-VL / 硅基流动",
          preset: "siliconflow",
          baseUrl: "https://api.siliconflow.cn/v1",
          model: "Qwen/Qwen2.5-VL-72B-Instruct",
          apiKey: ""
        }
      ]
    };
  }
  function migrateLegacyAiConfig(parsed) {
    const base = createDefaultAiProfiles();
    const profiles = {
      text: Array.isArray(parsed?.aiProfiles?.text) && parsed.aiProfiles.text.length > 0 ? parsed.aiProfiles.text.map((p) => Object.assign({}, p)) : base.text,
      multimodal: Array.isArray(parsed?.aiProfiles?.multimodal) && parsed.aiProfiles.multimodal.length > 0 ? parsed.aiProfiles.multimodal.map((p) => Object.assign({}, p)) : base.multimodal
    };
    if (!parsed?.aiProfiles && (parsed?.llmBaseUrl || parsed?.llmApiKey || parsed?.llmModel)) {
      profiles.text = [
        {
          id: "text-migrated",
          name: AI_PRESETS[parsed.llmPreset]?.label || "已迁移配置",
          preset: parsed.llmPreset || "custom",
          baseUrl: parsed.llmBaseUrl || "https://api.deepseek.com/v1",
          model: parsed.llmModel || "deepseek-chat",
          apiKey: parsed.llmApiKey || ""
        }
      ];
    }
    let migratedDeepSeekFlash = Boolean(parsed?.migratedDeepSeekFlash);
    if (!migratedDeepSeekFlash) {
      const existingDeepSeekKey = profiles.text.find((p) => /api\.deepseek\.com/i.test(p.baseUrl || "") && (p.apiKey || "").trim())?.apiKey || "";
      const hasFlash = (list) => list.some(
        (p) => p.id === "multi-deepseek-flash" || /deepseek-(?:v4(?:\.1)?-)?flash/i.test(p.model || "")
      );
      if (!hasFlash(profiles.multimodal)) {
        profiles.multimodal.unshift({
          id: "multi-deepseek-flash",
          name: "DeepSeek-V4.1-Flash (图文)",
          preset: "deepseek_flash",
          baseUrl: "https://api.deepseek.com/v1",
          model: "deepseek-flash",
          apiKey: existingDeepSeekKey
        });
      }
      migratedDeepSeekFlash = true;
    }
    const activeIds = {};
    for (const m of AI_MODES) {
      const wanted = parsed?.activeProfileIds?.[m];
      activeIds[m] = profiles[m].some((p) => p.id === wanted) ? wanted : profiles[m][0].id;
    }
    const rawMode = parsed?.aiMode;
    const normalizedMode = rawMode === "image" ? "multimodal" : AI_MODES.includes(rawMode) ? rawMode : "text";
    return {
      aiMode: normalizedMode,
      aiProfiles: profiles,
      activeProfileIds: activeIds,
      migratedDeepSeekFlash
    };
  }
  function tryParseJsonCandidate(rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && parsed.answer !== void 0) {
        return {
          answer: parsed.answer,
          reason: typeof parsed.reason === "string" ? parsed.reason.trim() : ""
        };
      }
    } catch (_) {
      try {
        const sanitized = rawJson.replace(/\r?\n/g, "\\n");
        const parsed = JSON.parse(sanitized);
        if (parsed && parsed.answer !== void 0) {
          return {
            answer: parsed.answer,
            reason: typeof parsed.reason === "string" ? parsed.reason.trim() : ""
          };
        }
      } catch (_2) {
      }
    }
    return null;
  }
  function parseLlmResponse(content) {
    if (!content) return null;
    const withoutThink = String(content).replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
    let candidate = null;
    let reason = "";
    const jsonBlocks = withoutThink.match(/\{[\s\S]*?\}/g) || [];
    for (let i = jsonBlocks.length - 1; i >= 0; i--) {
      const hit = tryParseJsonCandidate(jsonBlocks[i]);
      if (hit) {
        candidate = hit.answer;
        reason = hit.reason;
        break;
      }
    }
    if (candidate === null) {
      const firstBrace = withoutThink.indexOf("{");
      const lastBrace = withoutThink.lastIndexOf("}");
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        const hit = tryParseJsonCandidate(withoutThink.slice(firstBrace, lastBrace + 1));
        if (hit) {
          candidate = hit.answer;
          reason = hit.reason;
        }
      }
    }
    if (candidate === null) candidate = withoutThink || null;
    const placeholders = /* @__PURE__ */ new Set(["选项字母或原文", "答案", "第1空", "第2空", "你的答案"]);
    if (typeof candidate === "string" && placeholders.has(candidate.trim())) {
      return null;
    }
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.every((v) => placeholders.has(String(v ?? "").trim()))) {
      return null;
    }
    if (candidate === null || candidate === "") return null;
    return { answer: candidate, reason };
  }
  function parseLlmAnswer(content) {
    const res = parseLlmResponse(content);
    return res ? res.answer : null;
  }
  function applyTemplate(template, vars, encoder) {
    const encode = encoder || ((v) => String(v ?? ""));
    return String(template || "").replace(
      /\{\{(question|type|options)\}\}/g,
      (_, key) => encode(vars[key])
    );
  }
  function buildAiPrompt(q, mode = "text") {
    const blankCount = Array.isArray(q.blankSlots) ? q.blankSlots.length : 0;
    const validLabels = Array.isArray(q.options) ? q.options.map((o) => o.label).join("/") : "";
    let rule;
    if (q.type === "blank" && blankCount > 1) {
      rule = `题型：多空填空题（作答区共 ${blankCount} 个空）。
要求：逐空推导知识点与准确表述，answer 必须是长度为 ${blankCount} 的字符串数组。`;
    } else if (q.type === "blank") {
      rule = "题型：单空填空/解答题（作答区仅 1 个输入框；若题干含多个下划线，请用「、」合并为一个字符串）。\n要求：先确认答案准确性与书写格式，answer 必须是包含 1 个字符串的数组。";
    } else if (q.type === "multiple") {
      rule = `题型：【多选题】（可选字母：${validLabels || "A/B/C/D"}，正确答案通常有 2 个或以上）。
要求：在 reason 中必须逐一核查每个选项（如 A:正确/错误；B:正确/错误；C:正确/错误；D:正确/错误），特别注意否定词（不正确/不属于/错误/除外），最后在 answer 中输出**全部**正确选项字母的 JSON 字符串数组。`;
    } else if (q.type === "discussion") {
      rule = "题型：【课程讨论题】（开放性论述/观点回复）。\n要求：紧扣讨论主题，结合课程知识点写出自然、有条理、符合大学生口吻的观点回复（约 80~180 字，纯文本 1~2 段，不要使用 Markdown 标题或列表符号，不要出现“作为AI”等字样）；先在 reason 简述切入要点，再在 answer 输出可直接发表的纯文本回复字符串。";
    } else if (q.type === "judgment") {
      rule = `题型：【判断题】（可选字母：${validLabels || "A/B"}）。
要求：先核实陈述本身的真假，再**核对哪个字母对应“对/正确”、哪个对应“错/错误”**（防止选项倒序），answer 输出对应的单个字母或 "对" / "错"。`;
    } else {
      rule = `题型：【单选题】（可选字母：${validLabels || "A/B/C/D"}，唯一正确答案）。
要求：仔细审题并留意否定词（不正确/不属于/错误/除外/不是），在 reason 中逐项对比排除错误选项，禁止“默认选 A”，最后在 answer 输出唯一正确选项的单个字母。`;
    }
    const headerNote = mode === "multimodal" ? "请同时结合下方文本与所附图片（尤其是高等数学公式/图表）作答；文本中的 [题干图N] / [选项X图N] 与下方同名图片一一对应。若文字中存在个别字符解码偏差或缺失，请以图片内容和学科常识为准。" : "请认真审题后作答；若题干存在极个别疑似字体解码偏差字符，请结合上下文语义准确理解后再判断。";
    const optionLines = Array.isArray(q.options) && q.options.length > 0 ? q.options.map((o) => `${o.label}. ${o.text}`).join("\n") : "";
    const stemBlock = `题目：${q.question}`;
    const optBlock = optionLines ? `选项：
${optionLines}` : "";
    const outputSpec = '输出格式：仅输出一个合法 JSON 对象（不要用 Markdown 说明包裹），务必**先在 reason 中准确回忆相关事实并逐项核查全部选项（禁止用“无直接证据”敷衍排除），再在 answer 中给出最终结论**。字段顺序固定为 {"reason": ..., "answer": ...}，不要照抄任何说明文字。';
    return [headerNote, rule, stemBlock, optBlock, outputSpec].filter(Boolean).join("\n\n");
  }
  function buildLlmMessages(q, mode = "text", imageItems = []) {
    const sys = {
      role: "system",
      content: '你是一位极其严谨的大学课程助教。答题时必须先在 JSON 的 reason 字段中完成简短逻辑推导与选项排除，再在 answer 字段给出最终答案；绝不可跳步直猜或照抄说明文字。仅输出一个合法 JSON 对象 {"reason": ..., "answer": ...}。'
    };
    const textPrompt = buildAiPrompt(q, mode);
    if (mode === "multimodal" && Array.isArray(imageItems) && imageItems.length > 0) {
      const content = [{ type: "text", text: textPrompt }];
      for (const item of imageItems) {
        if (typeof item === "string") {
          content.push({ type: "image_url", image_url: { url: item } });
        } else if (item && item.url) {
          if (item.label) {
            content.push({ type: "text", text: `【${item.label}】` });
          }
          content.push({ type: "image_url", image_url: { url: item.url } });
        }
      }
      return [sys, { role: "user", content }];
    }
    return [sys, { role: "user", content: textPrompt }];
  }
  function classifyChapterCatalogStatus(input) {
    const hasCompleted = Boolean(input?.hasCompletedIcon);
    const rawCount = input?.unfinishedCount;
    const count = rawCount !== null && rawCount !== void 0 && Number.isFinite(Number(rawCount)) ? Number(rawCount) : null;
    const hasUnfinishedBadge = Boolean(input?.hasUnfinishedBadge);
    if (count !== null && count > 0) {
      return { status: "unfinished", statusLabel: "平台目录未完成" };
    }
    if (hasCompleted) {
      return { status: "completed", statusLabel: "平台目录已完成" };
    }
    if (hasUnfinishedBadge) {
      return { status: "unfinished", statusLabel: "平台目录未完成" };
    }
    return { status: "unknown", statusLabel: "待核对" };
  }
  function filterChapterCatalog(items, query = "", onlyUnfinished = false) {
    const needle = String(query || "").trim().toLowerCase();
    return (Array.isArray(items) ? items : []).filter((item) => {
      if (onlyUnfinished && item.status === "completed") return false;
      if (needle && !String(item.title || "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }
  function formatCatalogFooterStatus(status, totalCount) {
    if (totalCount <= 0) return "未检测到章节目录，请在学习通课程页使用。";
    if (status === "paused") return "已暂停，点击开始可继续。";
    if (status === "running") return "正在按目录执行中，可随时点击暂停。";
    if (status === "captcha") return "检测到验证码，已暂停等待人工处理。";
    if (status === "done") return "已到达最后一节。";
    return "点击任意章节可跳转，点击开始自动执行。";
  }
  function md5Hex(input) {
    let bytes;
    if (input instanceof Uint8Array) {
      bytes = input;
    } else if (typeof TextEncoder !== "undefined") {
      bytes = new TextEncoder().encode(String(input ?? ""));
    } else {
      const str = unescape(encodeURIComponent(String(input ?? "")));
      bytes = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
    }
    const origLen = bytes.length;
    const bitLen = origLen * 8;
    const paddedLen = (origLen + 8 >>> 6) + 1 << 6;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[origLen] = 128;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, bitLen >>> 0, true);
    view.setUint32(paddedLen - 4, Math.floor(bitLen / 4294967296) >>> 0, true);
    const S = [
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      7,
      12,
      17,
      22,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      5,
      9,
      14,
      20,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      4,
      11,
      16,
      23,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21,
      6,
      10,
      15,
      21
    ];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i++) {
      K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    }
    let a0 = 1732584193;
    let b0 = 4023233417;
    let c0 = 2562383102;
    let d0 = 271733878;
    const M = new Uint32Array(16);
    for (let offset = 0; offset < paddedLen; offset += 64) {
      for (let i = 0; i < 16; i++) {
        M[i] = view.getUint32(offset + i * 4, true);
      }
      let A = a0;
      let B = b0;
      let C = c0;
      let D = d0;
      for (let i = 0; i < 64; i++) {
        let F;
        let g;
        if (i < 16) {
          F = B & C | ~B & D;
          g = i;
        } else if (i < 32) {
          F = D & B | ~D & C;
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          F = B ^ C ^ D;
          g = (3 * i + 5) % 16;
        } else {
          F = C ^ (B | ~D);
          g = 7 * i % 16;
        }
        const temp = D;
        D = C;
        C = B;
        const sum = A + F + K[i] + M[g] >>> 0;
        const rot = (sum << S[i] | sum >>> 32 - S[i]) >>> 0;
        B = B + rot >>> 0;
        A = temp;
      }
      a0 = a0 + A >>> 0;
      b0 = b0 + B >>> 0;
      c0 = c0 + C >>> 0;
      d0 = d0 + D >>> 0;
    }
    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, a0, true);
    outView.setUint32(4, b0, true);
    outView.setUint32(8, c0, true);
    outView.setUint32(12, d0, true);
    return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function base64ToUint8Array(base64) {
    const clean = String(base64 || "").replace(/\s+/g, "");
    if (typeof atob === "function") {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== "undefined") {
      const buf = Buffer.from(clean, "base64");
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    throw new Error("当前运行环境不支持 Base64 解码");
  }
  function detectFontFormat(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || []);
    if (bytes.length < 4) return "unknown";
    const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (sig === "wOFF") return "woff";
    if (sig === "wOF2") return "woff2";
    if (sig === "OTTO") return "otf";
    if (sig === "true" || bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) {
      return "ttf";
    }
    return "unknown";
  }
  async function inflateZlibBytes(compressedBytes) {
    if (typeof DecompressionStream === "function" && typeof Response === "function" && typeof Blob === "function") {
      const ds = new DecompressionStream("deflate");
      const ab = await new Response(new Blob([compressedBytes]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(ab);
    }
    const g = globalThis;
    if (g.process && g.process.versions && g.process.versions.node) {
      const dynReq = Function('return typeof require === "function" ? require : null')();
      if (dynReq) {
        const zlib = dynReq("zlib");
        const out = zlib.inflateSync(Buffer.from(compressedBytes));
        return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
      }
    }
    throw new Error("当前运行环境不支持 WOFF zlib 解压");
  }
  async function unpackWoffToSfnt(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (detectFontFormat(bytes) !== "woff") return bytes;
    if (bytes.length < 44) throw new Error("WOFF 数据头过短");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const flavor = view.getUint32(4, false);
    const numTables = view.getUint16(12, false);
    const entries = [];
    for (let i = 0; i < numTables; i++) {
      const rec = 44 + i * 20;
      if (rec + 20 > bytes.length) break;
      const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
      const offset = view.getUint32(rec + 4, false);
      const compLength = view.getUint32(rec + 8, false);
      const origLength = view.getUint32(rec + 12, false);
      const origChecksum = view.getUint32(rec + 16, false);
      const rawSlice = bytes.subarray(offset, offset + compLength);
      const data = compLength < origLength ? await inflateZlibBytes(rawSlice) : rawSlice;
      entries.push({ tag, origLength, origChecksum, data });
    }
    const headerSize = 12 + entries.length * 16;
    let totalSize = headerSize;
    for (const e of entries) {
      totalSize += e.data.length + 3 & -4;
    }
    const out = new Uint8Array(totalSize);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, flavor, false);
    outView.setUint16(4, entries.length, false);
    let dataPos = headerSize;
    entries.forEach((e, idx) => {
      const rec = 12 + idx * 16;
      for (let k = 0; k < 4; k++) out[rec + k] = e.tag.charCodeAt(k);
      outView.setUint32(rec + 4, e.origChecksum, false);
      outView.setUint32(rec + 8, dataPos, false);
      outView.setUint32(rec + 12, e.data.length, false);
      out.set(e.data, dataPos);
      dataPos += e.data.length + 3 & -4;
    });
    return out;
  }
  function extractCxSecretFontBase64(doc) {
    if (!doc) return null;
    const matchFromCss = (text, requireSecretName) => {
      if (!text) return null;
      if (requireSecretName && !/cxsecret/i.test(text)) return null;
      const m = text.match(
        /data:(?:font\/(?:ttf|woff2?|opentype)|application\/(?:font-ttf|font-woff2?|x-font-ttf|x-font-woff|octet-stream))[^;,'") ]*;base64,([A-Za-z0-9+/=\s]+)['")]?/i
      ) || (requireSecretName ? text.match(/base64,([A-Za-z0-9+/=\s]+)['")]?/) : null);
      return m && m[1] ? m[1].replace(/\s+/g, "") : null;
    };
    const styles = doc.querySelectorAll("style");
    for (const style of Array.from(styles)) {
      const hit = matchFromCss(style.textContent || "", true);
      if (hit) return hit;
    }
    for (const style of Array.from(styles)) {
      const text = style.textContent || "";
      if (!/@font-face/i.test(text)) continue;
      const hit = matchFromCss(text, false);
      if (hit) return hit;
    }
    try {
      const sheets = doc.styleSheets ? Array.from(doc.styleSheets) : [];
      for (const sheet of sheets) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch (_) {
          continue;
        }
        if (!rules) continue;
        for (const rule of Array.from(rules)) {
          const cssText = rule && rule.cssText ? rule.cssText : "";
          if (!/@font-face/i.test(cssText) || !/base64,/i.test(cssText)) continue;
          const hit = matchFromCss(cssText, /cxsecret/i.test(cssText));
          if (hit) return hit;
        }
      }
    } catch (_) {
    }
    return null;
  }
  function decodeSimpleGlyphContours(glyphBytes) {
    if (!glyphBytes || glyphBytes.length < 10) return null;
    const view = new DataView(glyphBytes.buffer, glyphBytes.byteOffset, glyphBytes.byteLength);
    const numberOfContours = view.getInt16(0, false);
    if (numberOfContours < 0) return null;
    if (numberOfContours === 0) return { endPts: [], points: [] };
    let pos = 10;
    if (pos + numberOfContours * 2 + 2 > glyphBytes.length) return null;
    const endPts = [];
    for (let i = 0; i < numberOfContours; i++) {
      endPts.push(view.getUint16(pos, false));
      pos += 2;
    }
    const numPoints = endPts[endPts.length - 1] + 1;
    const instructionLength = view.getUint16(pos, false);
    pos += 2 + instructionLength;
    if (pos > glyphBytes.length) return null;
    const flags = [];
    while (flags.length < numPoints && pos < glyphBytes.length) {
      const flag = glyphBytes[pos++];
      flags.push(flag);
      if (flag & 8) {
        if (pos >= glyphBytes.length) return null;
        const repeat = glyphBytes[pos++];
        for (let r = 0; r < repeat && flags.length < numPoints; r++) {
          flags.push(flag);
        }
      }
    }
    if (flags.length < numPoints) return null;
    const xs = new Int32Array(numPoints);
    let x = 0;
    for (let i = 0; i < numPoints; i++) {
      const flag = flags[i];
      if (flag & 2) {
        if (pos >= glyphBytes.length) return null;
        const mag = glyphBytes[pos++];
        x += flag & 16 ? mag : -mag;
      } else if (!(flag & 16)) {
        if (pos + 2 > glyphBytes.length) return null;
        x += view.getInt16(pos, false);
        pos += 2;
      }
      xs[i] = x;
    }
    const ys = new Int32Array(numPoints);
    let y = 0;
    for (let i = 0; i < numPoints; i++) {
      const flag = flags[i];
      if (flag & 4) {
        if (pos >= glyphBytes.length) return null;
        const mag = glyphBytes[pos++];
        y += flag & 32 ? mag : -mag;
      } else if (!(flag & 32)) {
        if (pos + 2 > glyphBytes.length) return null;
        y += view.getInt16(pos, false);
        pos += 2;
      }
      ys[i] = y;
    }
    const points = new Array(numPoints);
    for (let i = 0; i < numPoints; i++) {
      points[i] = `${xs[i]},${ys[i]},${flags[i] & 1}`;
    }
    return { endPts, points };
  }
  function canonicalizeGlyphContour(glyphBytes) {
    const parsed = decodeSimpleGlyphContours(glyphBytes);
    if (!parsed) return null;
    return `c=${parsed.endPts.join(",")}|p=${parsed.points.join(";")}`;
  }
  function parseTtfCmapAndGlyf(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 12) throw new Error("TTF 数据过短");
    const format = detectFontFormat(bytes);
    if (format === "woff") {
      throw new Error("检测到 WOFF 字体容器，请先调用 unpackWoffToSfnt 解包后再解析");
    }
    if (format === "woff2") {
      throw new Error("检测到 WOFF2 字体容器，当前纯 JS 解析器暂不支持 WOFF2");
    }
    if (format === "otf") {
      throw new Error("检测到 CFF/OTF 字体（无 glyf 轮廓表），暂无法直接用 TTF 轮廓解析");
    }
    const numTables = view.getUint16(4, false);
    const tables = {};
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (rec + 16 > bytes.length) break;
      const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
      tables[tag] = {
        offset: view.getUint32(rec + 8, false),
        length: view.getUint32(rec + 12, false)
      };
    }
    for (const req of ["head", "maxp", "loca", "glyf", "cmap"]) {
      if (!tables[req]) {
        throw new Error(`TTF 缺少必要表: ${req}`);
      }
    }
    const unitsPerEm = view.getUint16(tables.head.offset + 18, false) || 1e3;
    const indexToLocFormat = view.getInt16(tables.head.offset + 50, false);
    const numGlyphs = view.getUint16(tables.maxp.offset + 4, false);
    let fontFamily = "";
    let fontVersion = "";
    if (tables.name && tables.name.offset + 6 <= bytes.length) {
      try {
        const nb = tables.name.offset;
        const nCount = view.getUint16(nb + 2, false);
        const strOff = nb + view.getUint16(nb + 4, false);
        for (let i = 0; i < nCount; i++) {
          const rec = nb + 6 + i * 12;
          if (rec + 12 > bytes.length) break;
          const plat = view.getUint16(rec, false);
          const nameId = view.getUint16(rec + 6, false);
          if (nameId !== 1 && nameId !== 5) continue;
          const len = view.getUint16(rec + 8, false);
          const off = strOff + view.getUint16(rec + 10, false);
          if (off + len > bytes.length) continue;
          let txt = "";
          if (plat === 3 || plat === 0) {
            for (let k = 0; k + 1 < len; k += 2) {
              txt += String.fromCharCode(view.getUint16(off + k, false));
            }
          } else if (plat === 1) {
            for (let k = 0; k < len; k++) txt += String.fromCharCode(bytes[off + k]);
          }
          txt = txt.replace(/\u0000/g, "").trim();
          if (nameId === 1 && txt && (!fontFamily || plat === 3)) fontFamily = txt;
          if (nameId === 5 && txt && (!fontVersion || plat === 3)) fontVersion = txt;
        }
      } catch (_) {
      }
    }
    const locaOffsets = new Uint32Array(numGlyphs + 1);
    const locaBase = tables.loca.offset;
    for (let i = 0; i <= numGlyphs; i++) {
      if (indexToLocFormat === 0) {
        locaOffsets[i] = view.getUint16(locaBase + i * 2, false) * 2;
      } else {
        locaOffsets[i] = view.getUint32(locaBase + i * 4, false);
      }
    }
    const cmapBase = tables.cmap.offset;
    const cmapSubCount = view.getUint16(cmapBase + 2, false);
    const subtables = [];
    const cmapFormats = [];
    for (let i = 0; i < cmapSubCount; i++) {
      const rec = cmapBase + 4 + i * 8;
      const platformID = view.getUint16(rec, false);
      const encodingID = view.getUint16(rec + 2, false);
      const subOffset = cmapBase + view.getUint32(rec + 4, false);
      const fmt = view.getUint16(subOffset, false);
      if (!cmapFormats.includes(fmt)) cmapFormats.push(fmt);
      let priority = 0;
      if (platformID === 3 && encodingID === 10 && fmt === 12) priority = 4;
      else if (platformID === 0 && fmt === 12) priority = 3;
      else if (platformID === 3 && encodingID === 1 && fmt === 4) priority = 2;
      else if (platformID === 0 && fmt === 4) priority = 1;
      if (priority > 0) subtables.push({ priority, format: fmt, offset: subOffset });
    }
    subtables.sort((a, b) => b.priority - a.priority);
    const codeToGlyphId = /* @__PURE__ */ new Map();
    if (subtables.length > 0) {
      const chosen = subtables[0];
      const base = chosen.offset;
      if (chosen.format === 4) {
        const segCount = view.getUint16(base + 6, false) >> 1;
        const endCodesOffset = base + 14;
        const startCodesOffset = endCodesOffset + segCount * 2 + 2;
        const idDeltaOffset = startCodesOffset + segCount * 2;
        const idRangeOffsetBase = idDeltaOffset + segCount * 2;
        for (let i = 0; i < segCount; i++) {
          const endCode = view.getUint16(endCodesOffset + i * 2, false);
          const startCode = view.getUint16(startCodesOffset + i * 2, false);
          if (startCode === 65535 && endCode === 65535) break;
          const idDelta = view.getInt16(idDeltaOffset + i * 2, false);
          const rangePos = idRangeOffsetBase + i * 2;
          const idRangeOffset = view.getUint16(rangePos, false);
          for (let code = startCode; code <= endCode; code++) {
            let gid = 0;
            if (idRangeOffset === 0) {
              gid = code + idDelta & 65535;
            } else {
              const glyphIdxAddr = rangePos + idRangeOffset + (code - startCode) * 2;
              if (glyphIdxAddr + 2 <= bytes.length) {
                const rawGid = view.getUint16(glyphIdxAddr, false);
                gid = rawGid !== 0 ? rawGid + idDelta & 65535 : 0;
              }
            }
            if (gid > 0 && gid < numGlyphs) {
              codeToGlyphId.set(code, gid);
            }
          }
        }
      } else if (chosen.format === 12) {
        const numGroups = view.getUint32(base + 12, false);
        for (let i = 0; i < numGroups; i++) {
          const grp = base + 16 + i * 12;
          const startCharCode = view.getUint32(grp, false);
          const endCharCode = view.getUint32(grp + 4, false);
          const startGlyphID = view.getUint32(grp + 8, false);
          for (let code = startCharCode; code <= endCharCode; code++) {
            const gid = startGlyphID + (code - startCharCode);
            if (gid > 0 && gid < numGlyphs) {
              codeToGlyphId.set(code, gid);
            }
          }
        }
      }
    }
    const glyfBase = tables.glyf.offset;
    const glyfEnd = glyfBase + tables.glyf.length;
    const contourFpCache = /* @__PURE__ */ new Map();
    const rawFpCache = /* @__PURE__ */ new Map();
    function getGlyphBytes(gid) {
      if (gid < 0 || gid >= numGlyphs) return null;
      const start = glyfBase + locaOffsets[gid];
      const end = glyfBase + locaOffsets[gid + 1];
      if (end <= start || start < glyfBase || end > glyfEnd || end > bytes.length) {
        return null;
      }
      return bytes.subarray(start, end);
    }
    function getGlyphRawFingerprint(gid) {
      if (rawFpCache.has(gid)) return rawFpCache.get(gid) ?? null;
      const raw = getGlyphBytes(gid);
      const fp = raw ? md5Hex(raw) : null;
      rawFpCache.set(gid, fp);
      return fp;
    }
    function getGlyphContourFingerprint(gid) {
      if (contourFpCache.has(gid)) return contourFpCache.get(gid) ?? null;
      const raw = getGlyphBytes(gid);
      if (!raw) {
        contourFpCache.set(gid, null);
        return null;
      }
      const canonical = canonicalizeGlyphContour(raw);
      const fp = canonical !== null ? md5Hex(canonical) : getGlyphRawFingerprint(gid);
      contourFpCache.set(gid, fp);
      return fp;
    }
    return {
      codeToGlyphId,
      getGlyphBytes,
      getGlyphFingerprint: getGlyphContourFingerprint,
      getGlyphContourFingerprint,
      getGlyphRawFingerprint,
      stats: {
        numGlyphs,
        mappedCodes: codeToGlyphId.size,
        indexToLocFormat,
        cmapFormats,
        unitsPerEm,
        fontFamily,
        fontVersion
      }
    };
  }
  function popcnt32(v) {
    v = v - (v >>> 1 & 1431655765);
    v = (v & 858993459) + (v >>> 2 & 858993459);
    return (v + (v >>> 4) & 252645135) * 16843009 >>> 24;
  }
  function rasterizeGlyph16(glyphBytes, emMinX = 0, emMaxX = 1e3, emMinY = -120, emMaxY = 880) {
    const parsed = decodeSimpleGlyphContours(glyphBytes);
    if (!parsed || parsed.endPts.length === 0) return null;
    const N = 16;
    const spanX = emMaxX - emMinX || 1e3;
    const spanY = emMaxY - emMinY || 1e3;
    const polys = [];
    let start = 0;
    for (const end of parsed.endPts) {
      const raw = [];
      for (let i2 = start; i2 <= end; i2++) {
        const [sx, sy, sc] = parsed.points[i2].split(",");
        raw.push([Number(sx), Number(sy), Number(sc)]);
      }
      start = end + 1;
      if (raw.length < 2) continue;
      const pts = [];
      for (let i2 = 0; i2 < raw.length; i2++) {
        const a = raw[i2];
        const b = raw[(i2 + 1) % raw.length];
        pts.push(a);
        if (!a[2] && !b[2]) {
          pts.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1]);
        }
      }
      let firstOn = pts.findIndex((pt) => pt[2]);
      if (firstOn < 0) firstOn = 0;
      const poly = [];
      let i = 0;
      while (i < pts.length) {
        const p0 = pts[(firstOn + i) % pts.length];
        const p1 = pts[(firstOn + i + 1) % pts.length];
        if (p1[2]) {
          poly.push([p0[0], p0[1]]);
          i++;
        } else {
          const p2 = pts[(firstOn + i + 2) % pts.length];
          for (let t = 0; t < 4; t++) {
            const u = t / 4;
            const v = 1 - u;
            poly.push([
              v * v * p0[0] + 2 * v * u * p1[0] + u * u * p2[0],
              v * v * p0[1] + 2 * v * u * p1[1] + u * u * p2[1]
            ]);
          }
          i += 2;
        }
      }
      if (poly.length >= 3) polys.push(poly);
    }
    const bits = new Uint32Array(8);
    for (let py = 0; py < N; py++) {
      const sy = emMaxY - (py + 0.5) / N * spanY;
      const xs = [];
      for (const poly of polys) {
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const x1 = poly[j][0];
          const y1 = poly[j][1];
          const x2 = poly[i][0];
          const y2 = poly[i][1];
          if (y1 > sy !== y2 > sy) {
            xs.push(x1 + (sy - y1) / (y2 - y1) * (x2 - x1));
          }
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = xs[k];
        const xb = xs[k + 1];
        for (let px = 0; px < N; px++) {
          const sx = emMinX + (px + 0.5) / N * spanX;
          if (sx >= xa && sx <= xb) {
            const idx = py * N + px;
            bits[idx >>> 5] |= 1 << (idx & 31);
          }
        }
      }
    }
    return bits;
  }
  function decodeBitmap16Table(tableObj) {
    if (!tableObj || tableObj.format !== "cx-bitmap-16" || typeof tableObj.data !== "string") {
      return null;
    }
    const chars = Array.from(String(tableObj.chars || ""));
    const rawBytes = base64ToUint8Array(tableObj.data);
    const words = new Uint32Array(
      rawBytes.buffer,
      rawBytes.byteOffset,
      Math.floor(rawBytes.byteLength / 4)
    );
    return {
      chars,
      words,
      minIoU: Number(tableObj.minIoU) || 0.78
    };
  }
  function matchBitmap16(queryBits, bitmapDb) {
    if (!queryBits || !bitmapDb) return null;
    const { chars, words, minIoU } = bitmapDb;
    const q0 = queryBits[0], q1 = queryBits[1], q2 = queryBits[2], q3 = queryBits[3];
    const q4 = queryBits[4], q5 = queryBits[5], q6 = queryBits[6], q7 = queryBits[7];
    let bestIdx = -1;
    let bestIoU = 0;
    for (let i = 0; i < chars.length; i++) {
      const o = i * 8;
      const inter = popcnt32(q0 & words[o]) + popcnt32(q1 & words[o + 1]) + popcnt32(q2 & words[o + 2]) + popcnt32(q3 & words[o + 3]) + popcnt32(q4 & words[o + 4]) + popcnt32(q5 & words[o + 5]) + popcnt32(q6 & words[o + 6]) + popcnt32(q7 & words[o + 7]);
      if (inter === 0) continue;
      const uni = popcnt32(q0 | words[o]) + popcnt32(q1 | words[o + 1]) + popcnt32(q2 | words[o + 2]) + popcnt32(q3 | words[o + 3]) + popcnt32(q4 | words[o + 4]) + popcnt32(q5 | words[o + 5]) + popcnt32(q6 | words[o + 6]) + popcnt32(q7 | words[o + 7]);
      const score = uni > 0 ? inter / uni : 0;
      if (score > bestIoU) {
        bestIoU = score;
        bestIdx = i;
        if (score >= 0.999) break;
      }
    }
    if (bestIdx >= 0 && bestIoU >= minIoU) {
      return { char: chars[bestIdx], iou: Number(bestIoU.toFixed(3)) };
    }
    return null;
  }
  function buildCharDecodeMap(parsedFont, refMap) {
    const decodeMap = {};
    if (!parsedFont || !refMap || typeof refMap !== "object") {
      return { decodeMap, matched: 0, total: 0 };
    }
    if (refMap.format === "cx-bitmap-16") {
      const bitmapDb = decodeBitmap16Table(refMap);
      if (!bitmapDb) return { decodeMap, matched: 0, total: 0 };
      const upm = Number(parsedFont.stats && parsedFont.stats.unitsPerEm) || 1e3;
      const scale = upm / 1e3;
      let matched2 = 0;
      let total2 = 0;
      const missedSamples = [];
      for (const [code, gid] of parsedFont.codeToGlyphId.entries()) {
        const raw = parsedFont.getGlyphBytes(gid);
        if (!raw) continue;
        const bits = rasterizeGlyph16(raw, 0, upm, -120 * scale, 880 * scale);
        if (!bits) continue;
        total2++;
        const hit = matchBitmap16(bits, bitmapDb);
        if (!hit) {
          if (missedSamples.length < 5) {
            const looseHit = matchBitmap16(bits, { ...bitmapDb, minIoU: 0.01 });
            missedSamples.push({
              code: `U+${code.toString(16).toUpperCase().padStart(4, "0")}`,
              char: String.fromCodePoint(code),
              bestChar: looseHit ? looseHit.char : "",
              bestIoU: looseHit ? looseHit.iou : 0
            });
          }
          continue;
        }
        const obfChar = String.fromCodePoint(code);
        if (obfChar !== hit.char) {
          decodeMap[obfChar] = hit.char;
        }
        matched2++;
      }
      return { decodeMap, matched: matched2, total: total2, mode: "bitmap-16", missedSamples };
    }
    const lookup = (fp) => {
      if (!fp) return void 0;
      if (refMap[fp] !== void 0) return refMap[fp];
      const shortKey = fp.slice(24);
      if (refMap[shortKey] !== void 0) return refMap[shortKey];
      return void 0;
    };
    let matched = 0;
    let total = 0;
    for (const [code, gid] of parsedFont.codeToGlyphId.entries()) {
      const contourFp = typeof parsedFont.getGlyphContourFingerprint === "function" ? parsedFont.getGlyphContourFingerprint(gid) : parsedFont.getGlyphFingerprint(gid);
      const rawFp = typeof parsedFont.getGlyphRawFingerprint === "function" ? parsedFont.getGlyphRawFingerprint(gid) : null;
      if (!contourFp && !rawFp) continue;
      total++;
      let hit = lookup(contourFp);
      if (hit === void 0 && rawFp && rawFp !== contourFp) {
        hit = lookup(rawFp);
      }
      if (hit === void 0 || hit === null || hit === "") continue;
      const realChar = typeof hit === "number" ? String.fromCodePoint(hit) : String(hit);
      const obfChar = String.fromCodePoint(code);
      if (obfChar !== realChar) {
        decodeMap[obfChar] = realChar;
      }
      matched++;
    }
    return { decodeMap, matched, total, mode: "md5" };
  }
  function decodeTextWithMap(text, decodeMap) {
    if (!text || !decodeMap) return String(text || "");
    let out = "";
    for (const ch of String(text)) {
      out += Object.prototype.hasOwnProperty.call(decodeMap, ch) ? decodeMap[ch] : ch;
    }
    return out;
  }
  function isMeaningfulImgAlt(alt) {
    const s = String(alt || "").trim();
    if (!s) return false;
    if (/^(?:image|img|pic|picture|photo|formula|公式|图片|图|题目图片)\s*\d*(?:\.[a-z0-9]+)?$/i.test(s)) {
      return false;
    }
    return true;
  }
  function normalizeCloneMathAndImages(clone, options = {}) {
    if (!clone || typeof clone.querySelectorAll !== "function") return { imgCount: 0, mathNodeCount: 0 };
    const doc = clone.ownerDocument;
    const imgPrefix = options.imgPrefix || "";
    let imgCount = 0;
    let mathNodeCount = 0;
    for (const katex of Array.from(clone.querySelectorAll(".katex"))) {
      const ann = katex.querySelector('annotation[encoding="application/x-tex"], annotation');
      const tex = ann ? (ann.textContent || "").trim() : "";
      if (tex && doc) {
        katex.replaceWith(doc.createTextNode(` ${tex} `));
        mathNodeCount++;
      }
    }
    for (const mjx of Array.from(clone.querySelectorAll("mjx-container"))) {
      const ann = mjx.querySelector('annotation[encoding="application/x-tex"], annotation');
      const tex = ann ? (ann.textContent || "").trim() : "";
      if (tex && doc) {
        mjx.replaceWith(doc.createTextNode(` ${tex} `));
        mathNodeCount++;
      } else {
        const assistive = mjx.querySelector("mjx-assistive-mml");
        if (assistive && doc) {
          mjx.replaceWith(doc.createTextNode(` ${(assistive.textContent || "").trim()} `));
          mathNodeCount++;
        }
      }
    }
    const texScripts = Array.from(clone.querySelectorAll('script[type^="math/tex"]'));
    if (texScripts.length > 0) {
      for (const visual of Array.from(
        clone.querySelectorAll(".MathJax, .MathJax_Preview, .MathJax_Display, .MJX_Assistive_MathML")
      )) {
        visual.remove();
      }
      for (const sc of texScripts) {
        const tex = (sc.textContent || "").trim();
        if (doc) sc.replaceWith(doc.createTextNode(tex ? ` ${tex} ` : ""));
        mathNodeCount++;
      }
    }
    for (const junk of Array.from(clone.querySelectorAll("style, script, noscript"))) {
      junk.remove();
    }
    for (const img of Array.from(clone.querySelectorAll("img"))) {
      const src = img.getAttribute("src") || "";
      if (!src) continue;
      const w = Number(img.getAttribute("width") || 0);
      const h = Number(img.getAttribute("height") || 0);
      if (w > 0 && h > 0 && w < 12 && h < 12) continue;
      imgCount++;
      const latex = (img.getAttribute("data-latex") || img.getAttribute("data-math") || img.getAttribute("data-tex") || "").trim();
      const alt = (img.getAttribute("alt") || "").trim();
      let replacement = "";
      if (latex) {
        replacement = ` ${latex} `;
        mathNodeCount++;
      } else if (isMeaningfulImgAlt(alt)) {
        replacement = ` ${alt} `;
      } else if (imgPrefix) {
        replacement = ` [${imgPrefix}${imgCount}] `;
      }
      if (replacement && doc) {
        img.replaceWith(doc.createTextNode(replacement));
      }
    }
    return { imgCount, mathNodeCount };
  }
  function decodeElementTextNodes(el, decodeMap, forceAll = false, options = {}) {
    const clone = el.cloneNode(true);
    const hasSecretClass = (node) => Boolean(node && node.classList && (node.classList.contains("font-cxsecret") || node.classList.contains("cxsecret")));
    const secretSel = ".font-cxsecret, .cxsecret";
    if (decodeMap) {
      const hasSelfOrChild = hasSecretClass(clone) || Boolean(clone.querySelector && clone.querySelector(secretSel));
      const targets = forceAll ? [clone] : hasSecretClass(clone) ? [clone] : hasSelfOrChild ? Array.from(clone.querySelectorAll(secretSel)) : [clone];
      const nodeFilter = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 4;
      for (const target of targets) {
        const doc = target.ownerDocument;
        if (doc && typeof doc.createTreeWalker === "function") {
          const walker = doc.createTreeWalker(target, nodeFilter);
          let cur;
          while (cur = walker.nextNode()) {
            const parentTag = cur.parentNode && cur.parentNode.tagName ? cur.parentNode.tagName.toUpperCase() : "";
            if (parentTag === "SCRIPT" || parentTag === "STYLE" || parentTag === "ANNOTATION") continue;
            cur.nodeValue = decodeTextWithMap(cur.nodeValue, decodeMap);
          }
        } else {
          target.textContent = decodeTextWithMap(target.textContent, decodeMap);
        }
      }
    }
    normalizeCloneMathAndImages(clone, options);
    return (clone.textContent || clone.innerText || "").trim();
  }
  function isVideoSeekDisallowedText(text) {
    return /不可拖拽|禁止拖拽|禁止快进|不可快进/.test(String(text || ""));
  }
  function isLinkTaskUrlOrType(url, dataType) {
    const t = String(dataType || "").toLowerCase();
    if (/(?:^|[-_])(hyperlink|readlink|insertlink|link|url|outerlink)(?:$|[-_])/.test(t)) return true;
    const u = String(url || "");
    return /ananas\/modules\/(?:(?:zt|course|mooc)\/)?(?:hyperlink|link|url|readlink|insertlink|outerlink)/i.test(u);
  }
  function isVoteTaskUrlOrType(url, dataType) {
    const u = String(url || "");
    if (/\/api\/work|\/work\/|\/exam\/|reVersionTest/i.test(u)) return false;
    const t = String(dataType || "").toLowerCase();
    if (/(?:^|[-_])(vote|survey|questionnaire|wenjuan|toupiao|poll|pptvote)(?:$|[-_])/.test(t)) return true;
    return /ananas\/modules\/(?:(?:zt|course|mooc)\/)?(?:vote|survey|questionnaire|poll|pptvote)|\/(?:vote|survey|questionnaire|wenjuan|toupiao)\b/i.test(u);
  }
  function isVoteSubmitText(text) {
    const clean = String(text || "").replace(/\s+/g, "").replace(/[！!。.,，]/g, "");
    return /^(?:提交|投票|确认投票|提交投票|立即投票|参与投票|提交问卷|提交答案|提交并查看结果|提交并投票|确认并提交|完成投票|完成|交卷|保存并提交|确定|确认)$/.test(clean);
  }
  function isVoteSubmittedPageText(text) {
    const raw = String(text || "");
    return /已投票|已提交|感谢参与|投票成功|提交成功|问卷已提交|您已参与|已作答|查看统计|投票结果|参与人数/.test(raw);
  }
  function parseVideoPolicy(rawData, conditionText, hasPlaybackRateControl) {
    let data = {};
    if (typeof rawData === "string" && rawData.trim()) {
      try {
        data = JSON.parse(rawData);
      } catch (_) {
        data = {};
      }
    } else if (rawData && typeof rawData === "object") {
      data = rawData;
    }
    const cond = String(conditionText || "");
    let requiredRatio = null;
    const pctMatch = cond.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      if (pct > 0 && pct <= 100) requiredRatio = Number((pct / 100).toFixed(4));
    }
    if (requiredRatio === null && data.rt !== void 0 && data.rt !== "") {
      const rt = Number(data.rt);
      if (!Number.isNaN(rt) && rt > 0 && rt <= 1) requiredRatio = rt;
    }
    let allowSeek;
    if (isVideoSeekDisallowedText(cond)) {
      allowSeek = false;
    } else if (cond.trim()) {
      allowSeek = true;
    } else if (data.fastforward !== void 0 && data.fastforward !== "") {
      const ff = String(data.fastforward).toLowerCase();
      allowSeek = !(ff === "true" || ff === "1");
    } else {
      allowSeek = true;
    }
    let allowSpeed = null;
    if (/禁止倍速|不可倍速|不支持倍速/.test(cond)) {
      allowSpeed = false;
    } else if (/允许倍速|可倍速/.test(cond)) {
      allowSpeed = true;
    } else if (data.doublespeed !== void 0 && data.doublespeed !== "") {
      const ds = String(data.doublespeed).toLowerCase();
      if (ds === "1" || ds === "true") allowSpeed = true;
      else if (ds === "0" || ds === "false") allowSpeed = false;
    } else if (hasPlaybackRateControl === false) {
      allowSpeed = false;
    }
    return {
      requiredRatio,
      requiredPercent: requiredRatio !== null ? Math.round(requiredRatio * 100) : null,
      allowSeek,
      allowSpeed,
      hasJobId: Boolean(data.jobid || data._jobid),
      rawCondition: cond.trim()
    };
  }
  function selectActiveVideoIndex(entries, currentIdx) {
    if (!Array.isArray(entries) || entries.length === 0) return -1;
    if (currentIdx >= 0 && currentIdx < entries.length && !entries[currentIdx].finished) {
      return currentIdx;
    }
    const playingIdx = entries.findIndex((e) => !e.finished && !e.ended && e.paused === false);
    if (playingIdx >= 0) return playingIdx;
    const firstPendingIdx = entries.findIndex((e) => !e.finished && !e.ended);
    if (firstPendingIdx >= 0) return firstPendingIdx;
    return entries.findIndex((e) => !e.finished);
  }
  function shouldAttemptAutoSeek(input) {
    if (!input.enabled) return null;
    if (input.allowSeek !== true) return null;
    if (input.finished || input.hasQuiz || input.alreadyTried) return null;
    if (input.paused || input.readyState < 1) return null;
    if (!Number.isFinite(input.duration) || input.duration <= 5) return null;
    if (!Number.isFinite(input.currentTime) || input.currentTime >= input.duration - 4) return null;
    return Math.max(0, Number((input.duration - 2).toFixed(2)));
  }
  function classifyAttachmentTaskPoint(input) {
    const label = String(input.iconLabel || "").replace(/\s+/g, " ").trim();
    const finished = Boolean(input.attachFinishedClass || input.iconFinishedClass || /任务点已完成|已完成/.test(label));
    if (finished) {
      return { isJob: true, finished: true, reason: "finished" };
    }
    if (/非任务点|无任务点|不是任务点|选学|拓展/.test(label)) {
      return { isJob: false, finished: false, reason: "explicit_non_job_label" };
    }
    if (/任务点未完成|未完成/.test(label) && input.iconVisible) {
      return { isJob: true, finished: false, reason: "visible_unfinished_label" };
    }
    if (input.hasStrictJobId) {
      return { isJob: true, finished: false, reason: "strict_jobid" };
    }
    if (input.hasIconEl && input.iconVisible) {
      if (input.hasUnderscoreJobId || input.hasOtherJobAttr) {
        return { isJob: true, finished: false, reason: "visible_icon_with_meta" };
      }
      return { isJob: false, finished: false, reason: "visible_icon_no_jobid" };
    }
    return { isJob: false, finished: false, reason: "no_job_marker" };
  }
  function computeFastScrollStep(currentY, maxScroll) {
    const max = Math.max(0, Number(maxScroll) || 0);
    const cur = Math.max(0, Number(currentY) || 0);
    if (max <= 20 || cur >= max - 20) {
      return { nextY: max, done: true };
    }
    const step = Math.max(900, Math.ceil(max / 8));
    const nextY = Math.min(max, cur + step);
    return { nextY, done: nextY >= max - 20 };
  }
  function resolveEffectivePlaybackRate(desiredRate, policy) {
    const safeDesired = Math.min(2, Math.max(1, Number(desiredRate) || 1));
    if (policy && policy.allowSpeed === false) {
      return { rate: 1, clamped: safeDesired > 1 };
    }
    return { rate: safeDesired, clamped: false };
  }
  function evaluateSectionTaskState(input) {
    const {
      canNavigate = false,
      cardsReady = false,
      inCardsMode = false,
      skipNonTaskPoints = true,
      jobTotal = 0,
      jobFinished = 0,
      jobUnfinished = 0,
      videoTotal = 0,
      videoUnfinished = 0,
      docTotal = 0,
      docUnfinished = 0,
      quizTotal = 0,
      quizPending = 0,
      quizEncryptedUnresolved = 0,
      linkTotal = 0,
      linkPending = 0,
      voteTotal = 0,
      votePending = 0,
      autoSubmit = false,
      chapterCompleted = false
    } = input || {};
    if (!canNavigate) {
      return { action: "wait", preferTab: true, reason: "当前页面无可切换章节/标签" };
    }
    if (!cardsReady) {
      return { action: "wait", preferTab: true, reason: "任务卡片仍在加载中" };
    }
    if (quizEncryptedUnresolved > 0) {
      return { action: "wait", preferTab: true, reason: "存在未解码加密题，暂不跳过" };
    }
    if (linkPending > 0) {
      return { action: "wait", preferTab: true, reason: `正在处理链接任务点（剩余 ${linkPending}）` };
    }
    if (votePending > 0) {
      return { action: "wait", preferTab: true, reason: `正在处理投票问卷任务点（剩余 ${votePending}）` };
    }
    if (inCardsMode) {
      if (jobTotal === 0) {
        if (skipNonTaskPoints) {
          return {
            action: "skip_no_job",
            preferTab: !chapterCompleted,
            reason: chapterCompleted ? "本节已完成且当前部分无任务点" : "当前部分不设有任务点"
          };
        }
        const hasAny = videoTotal > 0 || docTotal > 0 || quizTotal > 0 || linkTotal > 0 || voteTotal > 0;
        if (hasAny && videoUnfinished === 0 && docUnfinished === 0 && quizPending === 0 && linkPending === 0 && votePending === 0) {
          return { action: "next_completed", preferTab: true, reason: "当前非任务点内容已处理完毕" };
        }
        return { action: "wait", preferTab: true, reason: "当前无任务点（未开启自动跳过）" };
      }
      if (jobUnfinished === 0) {
        return {
          action: "next_completed",
          preferTab: !chapterCompleted,
          reason: `当前部分任务点已全部完成 (${jobFinished}/${jobTotal})`
        };
      }
      if (videoUnfinished === 0 && docUnfinished === 0 && quizPending === 0 && quizTotal > 0 && !autoSubmit) {
        return {
          action: "wait_manual_submit",
          preferTab: true,
          reason: `测验已填完但任务点尚未变绿（${jobFinished}/${jobTotal}），请人工核对并提交`
        };
      }
      return {
        action: "wait",
        preferTab: true,
        reason: `当前部分仍有 ${jobUnfinished} 个未完成任务点`
      };
    }
    const hasAnyTask = videoTotal > 0 || docTotal > 0 || quizTotal > 0 || linkTotal > 0 || voteTotal > 0;
    if (hasAnyTask && videoUnfinished === 0 && docUnfinished === 0 && quizPending === 0 && linkPending === 0 && votePending === 0) {
      return { action: "next_completed", preferTab: true, reason: "当前标签任务已处理完毕" };
    }
    return { action: "wait", preferTab: true, reason: "等待当前任务完成" };
  }
  const SAFE_RATES = [1, 1.25, 1.5, 2];
  const ANSWER_SEPARATORS = /#|\|{2,}|；|;|\n/;
  const SAMPLE_BANK = [
    {
      question: "HTTP 协议默认使用的端口号是多少？",
      type: "single",
      answer: "80"
    },
    {
      question: "以下哪些属于前端三大基础技术？",
      type: "multiple",
      answer: ["HTML", "CSS", "JavaScript"]
    },
    {
      question: "JavaScript 是一门单线程语言。",
      type: "judgment",
      answer: "对"
    },
    {
      question: "在 CSS 中，用于设置文字颜色的属性是____。",
      type: "blank",
      answer: ["color"]
    }
  ];
  function normalizeText(str) {
    if (str == null) return "";
    return String(str).replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").replace(/^\s*(?:\(?\d+\)?[、.．:：]\s*)/, "").replace(/^\s*[A-Za-z][、.．:：]\s*/, "").replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, "").replace(/[，,。．.；;：:！!？?、()（）【】[\]“”"'‘’《》_—\-]/g, "").toLowerCase();
  }
  function diceSimilarity(rawA, rawB) {
    const a = normalizeText(rawA);
    const b = normalizeText(rawB);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) {
      return a.includes(b) || b.includes(a) ? 0.8 : 0;
    }
    const bigrams = /* @__PURE__ */ new Map();
    for (let i = 0; i < a.length - 1; i++) {
      const gram = a.slice(i, i + 2);
      bigrams.set(gram, (bigrams.get(gram) || 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < b.length - 1; i++) {
      const gram = b.slice(i, i + 2);
      const count = bigrams.get(gram) || 0;
      if (count > 0) {
        overlap++;
        bigrams.set(gram, count - 1);
      }
    }
    return 2 * overlap / (a.length + b.length - 2);
  }
  function parseTrueFalse(val) {
    const s = normalizeText(val);
    if (!s) return null;
    const trueSet = /* @__PURE__ */ new Set(["对", "正确", "√", "t", "true", "yes", "y", "1", "是", "a"]);
    const falseSet = /* @__PURE__ */ new Set(["错", "错误", "×", "x", "f", "false", "no", "n", "0", "否", "b"]);
    if (trueSet.has(s)) return true;
    if (falseSet.has(s)) return false;
    if (/正确|对|true|yes/.test(s)) return true;
    if (/错误|错|false|no/.test(s)) return false;
    return null;
  }
  function resolvePath(obj, pathStr) {
    if (!obj || !pathStr) return void 0;
    const keys = String(pathStr).split(".").map((k) => k.trim()).filter(Boolean);
    let cur = obj;
    for (const key of keys) {
      if (cur == null || typeof cur !== "object") return void 0;
      cur = cur[key];
    }
    return cur;
  }
  function splitAnswers(raw) {
    if (Array.isArray(raw)) {
      return raw.map((item) => String(item ?? "").trim()).filter(Boolean);
    }
    if (raw == null) return [];
    const text = String(raw).trim();
    if (!text) return [];
    if (ANSWER_SEPARATORS.test(text)) {
      return text.split(ANSWER_SEPARATORS).map((s) => s.trim()).filter(Boolean);
    }
    if (/^[A-H]{2,}$/i.test(text)) {
      return text.toUpperCase().split("");
    }
    return [text];
  }
  function detectQuestionType(rawTypeText, optionCount, hasTextInput, qtypeAttr) {
    if (qtypeAttr !== void 0 && qtypeAttr !== null && qtypeAttr !== "") {
      const code = String(qtypeAttr).trim();
      if (code === "0") return "single";
      if (code === "1") return "multiple";
      if (code === "2") return "blank";
      if (code === "3") return "judgment";
    }
    const t = String(rawTypeText || "");
    if (/单选/.test(t)) return "single";
    if (/多选/.test(t)) return "multiple";
    if (/判断/.test(t)) return "judgment";
    if (/填空/.test(t)) return "blank";
    if (optionCount === 2) return "judgment";
    if (optionCount > 2) return "single";
    if (hasTextInput) return "blank";
    return "unknown";
  }
  function matchChoiceOptions(options, rawAnswer, isMultiple) {
    if (!Array.isArray(options) || options.length === 0) return [];
    const targets = splitAnswers(rawAnswer);
    if (targets.length === 0) return [];
    const matched = /* @__PURE__ */ new Set();
    for (const target of targets) {
      const trimmed = target.trim();
      if (!trimmed) continue;
      const letterMatch = trimmed.match(/^([A-Ha-h])[、.．:：\s]?$/);
      if (letterMatch) {
        const wantLabel = letterMatch[1].toUpperCase();
        const idx2 = options.findIndex(
          (o, i) => (o.label || String.fromCharCode(65 + i)).toUpperCase() === wantLabel
        );
        if (idx2 >= 0) {
          matched.add(idx2);
          if (!isMultiple) return [idx2];
          continue;
        }
      }
      const tf = parseTrueFalse(trimmed);
      if (options.length === 2 && tf !== null) {
        const idx2 = options.findIndex((o) => parseTrueFalse(o.text) === tf);
        if (idx2 >= 0) {
          matched.add(idx2);
          if (!isMultiple) return [idx2];
          continue;
        }
      }
      const normTarget = normalizeText(trimmed);
      const idx = options.findIndex((o) => normalizeText(o.text) === normTarget);
      if (idx >= 0) {
        matched.add(idx);
        if (!isMultiple) return [idx];
        continue;
      }
      let bestIdx = -1;
      let bestScore = 0;
      for (let i = 0; i < options.length; i++) {
        if (matched.has(i)) continue;
        const score = diceSimilarity(options[i].text, trimmed);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0 && bestScore >= 0.65) {
        matched.add(bestIdx);
        if (!isMultiple) return [bestIdx];
      }
    }
    return Array.from(matched).sort((a, b) => a - b);
  }
  function queryLocalBank(bank, questionText) {
    if (!Array.isArray(bank) || bank.length === 0 || !questionText) return null;
    const normQ = normalizeText(questionText);
    if (!normQ) return null;
    for (const item of bank) {
      if (!item || !item.question) continue;
      if (normalizeText(item.question) === normQ) {
        return { answer: item.answer, score: 1, source: "local" };
      }
    }
    let best = null;
    let bestScore = 0;
    for (const item of bank) {
      if (!item || !item.question) continue;
      const score = diceSimilarity(item.question, questionText);
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    if (best && bestScore >= 0.72) {
      return { answer: best.answer, score: Number(bestScore.toFixed(2)), source: "local" };
    }
    return null;
  }
  function escapeHtml(str) {
    return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function splitBlankAnswers(raw, blankCount) {
    const count = Number(blankCount) || 1;
    let parts;
    if (Array.isArray(raw)) {
      parts = raw.map((item) => String(item ?? "").trim()).filter(Boolean);
    } else if (raw == null) {
      return [];
    } else {
      const text = String(raw).trim();
      if (!text) return [];
      if (count <= 1) {
        return [text];
      }
      parts = splitAnswers(text);
      if (parts.length === 1) {
        const alt = text.split(/[、，]/).map((s) => s.trim()).filter(Boolean);
        if (alt.length >= 2) parts = alt;
      }
    }
    if (parts.length === 0) return [];
    if (count === 1 && parts.length > 1) {
      return [parts.join("、")];
    }
    if (count > 1 && parts.length > count) {
      return [...parts.slice(0, count - 1), parts.slice(count - 1).join("、")];
    }
    return parts;
  }
  function queryFirst(root, selectors) {
    if (!root) return null;
    for (const sel of selectors) {
      const found = root.querySelector(sel);
      if (found) return found;
    }
    return null;
  }
  function collapseWhitespace(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }
  function isConfirmSubmitText(text) {
    const clean = collapseWhitespace(text).replace(/[！!。.\s]/g, "");
    return /^(?:确定|确认|确认提交|确定提交|继续提交|立即提交|提交)$/.test(clean);
  }
  function nextVideoQuizCandidate(optionCount, isMultiple, triedKeys) {
    const n = Math.min(Number(optionCount) || 0, 6);
    if (n <= 0) return null;
    const tried = triedKeys instanceof Set ? triedKeys : new Set(triedKeys || []);
    if (!isMultiple) {
      for (let i = 0; i < n; i++) {
        const key = String(i);
        if (!tried.has(key)) return [i];
      }
      return null;
    }
    const sizes = [];
    for (let k = 2; k <= n; k++) sizes.push(k);
    sizes.push(1);
    for (const k of sizes) {
      const stack = [];
      const search = (start) => {
        if (stack.length === k) {
          const key = stack.join(",");
          if (!tried.has(key)) return stack.slice();
          return null;
        }
        for (let i = start; i <= n - (k - stack.length); i++) {
          stack.push(i);
          const hit = search(i + 1);
          stack.pop();
          if (hit) return hit;
        }
        return null;
      };
      const found = search(0);
      if (found) return found;
    }
    return null;
  }
  function isValidPendingDiscussionTask(task, nowMs = Date.now(), maxAgeMs = 18e4) {
    if (!task || typeof task !== "object") return false;
    if (task.status !== "pending") return false;
    const created = Number(task.createdAt) || 0;
    if (!created || nowMs - created < 0 || nowMs - created > maxAgeMs) return false;
    return true;
  }
  const CoreHelpers = {
    SAMPLE_BANK,
    AI_PRESETS,
    AI_MODES,
    AI_MODE_LABELS,
    createDefaultAiProfiles,
    migrateLegacyAiConfig,
    buildAiPrompt,
    buildLlmMessages,
    buildChatCompletionsUrl,
    isLocalLlmUrl,
    escapeHtml,
    splitBlankAnswers,
    queryFirst,
    collapseWhitespace,
    classifyChapterCatalogStatus,
    filterChapterCatalog,
    formatCatalogFooterStatus,
    classifyAttachmentTaskPoint,
    computeFastScrollStep,
    evaluateSectionTaskState,
    isVideoSeekDisallowedText,
    isLinkTaskUrlOrType,
    isVoteTaskUrlOrType,
    isVoteSubmitText,
    isVoteSubmittedPageText,
    isConfirmSubmitText,
    nextVideoQuizCandidate,
    isValidPendingDiscussionTask,
    normalizeText,
    diceSimilarity,
    parseTrueFalse,
    resolvePath,
    splitAnswers,
    detectQuestionType,
    matchChoiceOptions,
    queryLocalBank,
    parseLlmResponse,
    parseLlmAnswer,
    applyTemplate,
    parseVideoPolicy,
    resolveEffectivePlaybackRate,
    selectActiveVideoIndex,
    shouldAttemptAutoSeek,
    md5Hex,
    base64ToUint8Array,
    detectFontFormat,
    inflateZlibBytes,
    unpackWoffToSfnt,
    extractCxSecretFontBase64,
    decodeSimpleGlyphContours,
    canonicalizeGlyphContour,
    rasterizeGlyph16,
    decodeBitmap16Table,
    matchBitmap16,
    parseTtfCmapAndGlyf,
    buildCharDecodeMap,
    decodeTextWithMap,
    normalizeCloneMathAndImages,
    decodeElementTextNodes
  };
  function createAbortError(msg = "请求已暂停中止") {
    const err = new Error(msg);
    err.name = "AbortError";
    return err;
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("图片转 Base64 失败"));
      reader.readAsDataURL(blob);
    });
  }
  function createUserscriptBridge() {
    return {
      target: "userscript",
      getValue(key) {
        try {
          if (typeof GM_getValue === "function") {
            const val = GM_getValue(key, null);
            return val == null ? null : typeof val === "string" ? val : JSON.stringify(val);
          }
          return localStorage.getItem(key);
        } catch (_) {
          return null;
        }
      },
      setValue(key, value) {
        try {
          if (typeof GM_setValue === "function") {
            GM_setValue(key, value);
          } else if (value) {
            localStorage.setItem(key, value);
          } else {
            localStorage.removeItem(key);
          }
        } catch (_) {
        }
      },
      httpRequest({ method = "GET", url, headers = {}, data = null, timeout = 15e3 }) {
        let abortFn = () => {
        };
        const promise = new Promise((resolve, reject) => {
          let settled = false;
          const doneResolve = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
          };
          const doneReject = (err) => {
            if (settled) return;
            settled = true;
            reject(err);
          };
          if (typeof GM_xmlhttpRequest === "function") {
            const req = GM_xmlhttpRequest({
              method,
              url,
              headers,
              data,
              timeout,
              onload(res) {
                doneResolve({ ok: res.status >= 200 && res.status < 300, status: res.status, text: res.responseText });
              },
              onerror() {
                doneReject(new Error("网络请求失败（请检查地址、@connect 或跨域设置）"));
              },
              ontimeout() {
                doneReject(new Error("请求超时"));
              },
              onabort() {
                doneReject(createAbortError());
              }
            });
            abortFn = () => {
              try {
                if (req && typeof req.abort === "function") req.abort();
              } catch (_) {
              }
              doneReject(createAbortError());
            };
            return;
          }
          const controller = new AbortController();
          let timedOut = false;
          const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeout);
          abortFn = () => {
            clearTimeout(timer);
            try {
              controller.abort();
            } catch (_) {
            }
            doneReject(createAbortError());
          };
          fetch(url, {
            method,
            headers,
            body: method.toUpperCase() === "GET" ? void 0 : data,
            signal: controller.signal
          }).then(async (res) => {
            clearTimeout(timer);
            doneResolve({ ok: res.ok, status: res.status, text: await res.text() });
          }).catch((err) => {
            clearTimeout(timer);
            if (timedOut) doneReject(new Error("请求超时"));
            else doneReject(err);
          });
        });
        return { promise, abort: () => abortFn() };
      },
      fetchImageAsDataUrl(src) {
        let abortFn = () => {
        };
        const promise = new Promise((resolve, reject) => {
          if (!src) return reject(new Error("空图片地址"));
          if (/^data:image\//i.test(src)) return resolve(src);
          let settled = false;
          const doneResolve = (v) => {
            if (settled) return;
            settled = true;
            resolve(v);
          };
          const doneReject = (e) => {
            if (settled) return;
            settled = true;
            reject(e);
          };
          if (typeof GM_xmlhttpRequest === "function") {
            const req = GM_xmlhttpRequest({
              method: "GET",
              url: src,
              responseType: "blob",
              timeout: 15e3,
              onload(res) {
                if (res.status >= 200 && res.status < 300 && res.response) {
                  blobToDataUrl(res.response).then(doneResolve, doneReject);
                } else {
                  doneReject(new Error(`图片 HTTP ${res.status}`));
                }
              },
              onerror: () => doneReject(new Error("图片拉取失败")),
              ontimeout: () => doneReject(new Error("图片拉取超时")),
              onabort: () => doneReject(createAbortError())
            });
            abortFn = () => {
              try {
                if (req && typeof req.abort === "function") req.abort();
              } catch (_) {
              }
              doneReject(createAbortError());
            };
            return;
          }
          const controller = new AbortController();
          abortFn = () => {
            try {
              controller.abort();
            } catch (_) {
            }
            doneReject(createAbortError());
          };
          fetch(src, { signal: controller.signal }).then((r) => {
            if (!r.ok) throw new Error(`图片 HTTP ${r.status}`);
            return r.blob();
          }).then(blobToDataUrl).then(doneResolve, doneReject);
        });
        return { promise, abort: () => abortFn() };
      },
      notify(title, text) {
        try {
          if (typeof GM_notification === "function") {
            GM_notification({ title, text, timeout: 6e3 });
          }
        } catch (_) {
        }
      },
      openInTab(url, active = true) {
        try {
          if (typeof GM_openInTab === "function") {
            return GM_openInTab(url, { active, insert: true, setParent: true });
          }
          return window.open(url, "_blank");
        } catch (_) {
          return null;
        }
      },
      closeSelfTab() {
        try {
          window.close();
        } catch (_) {
        }
      },
      getPageWindow() {
        return typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
      }
    };
  }
  const GEMINI_BG_DATA_URL = "data:image/webp;base64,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";
  const GEMINI_MASCOT_DATA_URL = "data:image/webp;base64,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";
  const STORAGE_KEY = "cx_assistant_config_v1";
  const FONT_TABLE_CACHE_KEY = "cx_assistant_font_table_cache_v1";
  const DISCUSSION_TASK_KEY = "cx_assistant_disc_task_v1";
  const VOTE_TASK_KEY = "cx_assistant_vote_task_v1";
  const MAX_LOGS = 150;
  function isTargetChaoxingPage() {
    if (window.__CX_ASSISTANT_MOCK__) return true;
    const url = location.href;
    if (/passport2\.chaoxing\.com/i.test(url)) return false;
    if (/chaoxing\.com/i.test(location.hostname)) {
      return /groupweb\.chaoxing\.com|mobilelearn\.chaoxing\.com|studentstudy|mycourse|work|exam|knowledge|mooc|bbscircle|topicDiscuss|discuss|topic|vote|survey|questionnaire|wenjuan|toupiao|pptvote|widget/i.test(
        url
      );
    }
    return Boolean(
      document.querySelector(
        'iframe[src*="knowledge/cards"], iframe[src*="ananas"], #prevNextFocusNext, .TiMu, .questionLi, .posCatalog_select'
      )
    );
  }
  function startAssistant(bridge) {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (!isTargetChaoxingPage()) return;
    if (window.__CX_ASSISTANT_LOADED__) return;
    window.__CX_ASSISTANT_LOADED__ = true;
    const APP_VERSION = "0.6.11";
    const TARGET_LABEL = bridge.target === "mv3" ? "MV3" : "";
    const DEFAULT_CONFIG = {
      autoPlay: true,
      mute: true,
      playbackRate: 1,
      autoSeekAllowedVideo: false,
      autoReadDoc: true,
      autoQuiz: true,
      autoNext: true,
      skipNonTaskPoints: true,
      autoSubmit: false,
      nextDelaySec: 4,
      useLlmApi: true,
      aiMode: "text",
      aiProfiles: createDefaultAiProfiles(),
      activeProfileIds: {
        text: "text-default",
        multimodal: "multi-deepseek-flash"
      },
      migratedDeepSeekFlash: true,
      enableFontDecode: true,
      fontTableUrl: "",
      panelCollapsed: false,
      theme: "classic",
      geminiTextOpacity: 0.86,
      catalogCollapsed: false,
      catalogOnlyUnfinished: false,
      panelLeft: null,
      panelTop: null
    };
    function saveConfig(cfg) {
      try {
        bridge.setValue(STORAGE_KEY, JSON.stringify(cfg));
      } catch (_) {
      }
    }
    function loadConfig() {
      try {
        const raw = bridge.getValue(STORAGE_KEY);
        if (!raw) return Object.assign({}, DEFAULT_CONFIG);
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        const merged = Object.assign({}, DEFAULT_CONFIG, parsed);
        const aiData = migrateLegacyAiConfig(parsed);
        merged.aiMode = aiData.aiMode;
        merged.aiProfiles = aiData.aiProfiles;
        merged.activeProfileIds = aiData.activeProfileIds;
        merged.migratedDeepSeekFlash = aiData.migratedDeepSeekFlash;
        if (!SAFE_RATES.includes(Number(merged.playbackRate))) {
          merged.playbackRate = 1;
        }
        const rawOpacity = Number(merged.geminiTextOpacity);
        merged.geminiTextOpacity = Number.isFinite(rawOpacity) ? Math.min(1, Math.max(0.45, Number(rawOpacity.toFixed(2)))) : DEFAULT_CONFIG.geminiTextOpacity;
        if (merged.theme !== "gemini" && merged.theme !== "classic") {
          merged.theme = "classic";
        }
        if (!parsed.migratedDeepSeekFlash && merged.migratedDeepSeekFlash) {
          saveConfig(merged);
        }
        return merged;
      } catch (_) {
        return Object.assign({}, DEFAULT_CONFIG);
      }
    }
    const state = {
      config: loadConfig(),
      running: false,
      status: "idle",
      statusText: "待机中",
      taskSummary: "未扫描",
      videoPolicyText: "",
      timer: null,
      tickBusy: false,
      quizInFlight: false,
      videoQuizInFlight: false,
      discussionInFlight: false,
      linkInFlight: false,
      voteInFlight: false,
      videoQuizAttempts: /* @__PURE__ */ new Map(),
      quizAbortSeq: 0,
      activeRequests: /* @__PURE__ */ new Set(),
      activeSleepAbort: null,
      answeredQuestions: /* @__PURE__ */ new WeakSet(),
      repliedDiscussions: /* @__PURE__ */ new WeakSet(),
      openedDiscussionCards: /* @__PURE__ */ new WeakSet(),
      openedDiscussionKeys: /* @__PURE__ */ new Set(),
      handledLinkEls: /* @__PURE__ */ new WeakSet(),
      handledLinkKeys: /* @__PURE__ */ new Set(),
      pendingLinkTab: null,
      handledVoteEls: /* @__PURE__ */ new WeakSet(),
      handledVoteKeys: /* @__PURE__ */ new Set(),
      pendingVoteTab: null,
      pendingDiscussionTab: null,
      warnedQuestions: /* @__PURE__ */ new WeakSet(),
      scrolledDocs: /* @__PURE__ */ new WeakSet(),
      videoPolicyLogged: /* @__PURE__ */ new WeakSet(),
      videoEndedAt: /* @__PURE__ */ new WeakMap(),
      videoLastPlayAt: /* @__PURE__ */ new WeakMap(),
      videoSeekTried: /* @__PURE__ */ new WeakSet(),
      crossOriginScrollRetry: /* @__PURE__ */ new WeakMap(),
      docZeroHeightCount: /* @__PURE__ */ new WeakMap(),
      activeVideoEl: null,
      videoStuckWarned: /* @__PURE__ */ new WeakSet(),
      nonJobSkippedLogged: /* @__PURE__ */ new WeakSet(),
      crossOriginWarned: false,
      pdfCrossOriginWarned: false,
      captchaNotified: false,
      manualSubmitNotifiedKey: "",
      lastNavAt: 0,
      lastSectionKey: "",
      noJobStableCount: 0,
      nextCountdownTimer: null,
      logs: [],
      fontDecoder: null,
      fontRefMap: null,
      docFontInfo: /* @__PURE__ */ new WeakMap(),
      docDecodeMaps: /* @__PURE__ */ new WeakMap(),
      catalogSearchQuery: "",
      catalogItems: []
    };
    let uiRefs = null;
    function log(level, message) {
      const now = /* @__PURE__ */ new Date();
      const ts = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
      state.logs.push({ ts, level, message: String(message) });
      if (state.logs.length > MAX_LOGS) state.logs.shift();
      if (uiRefs && uiRefs.renderLogs) uiRefs.renderLogs();
    }
    function setStatus(status, text, summary) {
      state.status = status;
      state.statusText = text;
      if (summary !== void 0) state.taskSummary = summary;
      if (uiRefs && uiRefs.renderStatus) uiRefs.renderStatus();
    }
    function httpRequest(opts) {
      const { promise, abort } = bridge.httpRequest(opts);
      if (opts.trackAbort !== false) {
        state.activeRequests.add(abort);
        promise.finally(() => state.activeRequests.delete(abort)).catch(() => {
        });
      }
      return promise;
    }
    function fetchImageAsDataUrl(src) {
      const { promise, abort } = bridge.fetchImageAsDataUrl(src);
      state.activeRequests.add(abort);
      promise.finally(() => state.activeRequests.delete(abort)).catch(() => {
      });
      return promise;
    }
    function notifyUser(title, text) {
      bridge.notify(title, text);
    }
    function loadCachedFontRefMap() {
      if (state.fontRefMap && typeof state.fontRefMap === "object") return state.fontRefMap;
      try {
        const raw = bridge.getValue(FONT_TABLE_CACHE_KEY);
        if (!raw) return null;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (parsed && typeof parsed === "object") {
          state.fontRefMap = parsed;
          return parsed;
        }
      } catch (_) {
      }
      return null;
    }
    function saveCachedFontRefMap(refMap) {
      state.fontRefMap = refMap;
      state.docDecodeMaps = /* @__PURE__ */ new WeakMap();
      state.warnedQuestions = /* @__PURE__ */ new WeakSet();
      try {
        bridge.setValue(FONT_TABLE_CACHE_KEY, JSON.stringify(refMap));
      } catch (err) {
        log("warn", `字体映射表缓存失败（可能超出存储上限）：${err.message}`);
      }
    }
    function countFontRefEntries(refMap) {
      if (!refMap || typeof refMap !== "object") return 0;
      if (refMap.format === "cx-bitmap-16" && typeof refMap.chars === "string") {
        return Array.from(refMap.chars).length;
      }
      return Object.keys(refMap).length;
    }
    async function fetchAndCacheFontTable(url) {
      if (!url) throw new Error("请先填写 font-table.json 地址");
      const res = await httpRequest({ method: "GET", url, timeout: 3e4, trackAbort: false });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = JSON.parse(res.text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("映射表 JSON 顶层必须是对象");
      }
      saveCachedFontRefMap(parsed);
      const count = countFontRefEntries(parsed);
      log("success", `已拉取并缓存 font-cxsecret 映射表（${count} 条）`);
      return count;
    }
    async function tryAutoLoadBundledFontTable() {
      if (loadCachedFontRefMap()) return;
      const bundledUrl = bridge.getBundledFontTableUrl ? bridge.getBundledFontTableUrl() : null;
      if (!bundledUrl) return;
      try {
        const resp = await fetch(bundledUrl);
        if (!resp.ok) return;
        const parsed = await resp.json();
        if (parsed && typeof parsed === "object") {
          state.fontRefMap = parsed;
          state.docDecodeMaps = /* @__PURE__ */ new WeakMap();
          if (uiRefs && uiRefs.renderFontStatus) uiRefs.renderFontStatus();
          log("success", `已自动载入扩展内置字体位图表（${countFontRefEntries(parsed)} 字）`);
        }
      } catch (_) {
      }
    }
    function parseFontBytesSyncIfPossible(rawBytes) {
      const format = detectFontFormat(rawBytes);
      if (format === "ttf") {
        return { format, parsed: parseTtfCmapAndGlyf(rawBytes) };
      }
      return { format, parsed: null };
    }
    async function prepareDocFontInfo(doc) {
      if (!doc) return null;
      const b64 = extractCxSecretFontBase64(doc);
      if (!b64) return null;
      const sig = `${b64.length}:${b64.slice(0, 32)}`;
      const existing = state.docFontInfo.get(doc);
      if (existing && existing.sig === sig) return existing;
      try {
        const rawBytes = base64ToUint8Array(b64);
        const format = detectFontFormat(rawBytes);
        let sfntBytes = rawBytes;
        if (format === "woff") {
          sfntBytes = await unpackWoffToSfnt(rawBytes);
        }
        const parsed = parseTtfCmapAndGlyf(sfntBytes);
        const info = { sig, format, base64Length: b64.length, parsed, error: null };
        state.docFontInfo.set(doc, info);
        const familyNote = parsed.stats.fontFamily ? `，字体=${parsed.stats.fontFamily}` : "";
        log(
          "info",
          `检测到加密字体 ${format.toUpperCase()}（${parsed.stats.numGlyphs} 字形，${parsed.stats.mappedCodes} 码点，upm=${parsed.stats.unitsPerEm}${familyNote}）`
        );
        return info;
      } catch (err) {
        const format = (() => {
          try {
            return detectFontFormat(base64ToUint8Array(b64));
          } catch (_) {
            return "unknown";
          }
        })();
        const info = { sig, format, base64Length: b64.length, parsed: null, error: err.message };
        state.docFontInfo.set(doc, info);
        log("warn", `解析加密字体（${format.toUpperCase()}）失败：${err.message}`);
        return info;
      }
    }
    async function prepareDocsFonts(docs) {
      for (const doc of docs || []) {
        await prepareDocFontInfo(doc);
      }
    }
    function ensureDocFontDecodeMap(doc, allowCrossDocFallback = true) {
      if (!doc) return null;
      let targetDoc = doc;
      let b64 = extractCxSecretFontBase64(doc);
      if (!b64 && allowCrossDocFallback) {
        for (const candidate of collectAccessibleDocs()) {
          if (candidate === doc) continue;
          const found = extractCxSecretFontBase64(candidate);
          if (found) {
            targetDoc = candidate;
            b64 = found;
            break;
          }
        }
      }
      if (!b64) return null;
      const sig = `${b64.length}:${b64.slice(0, 32)}`;
      const cached = state.docDecodeMaps.get(targetDoc);
      if (cached && cached.sig === sig) return cached;
      let info = state.docFontInfo.get(targetDoc);
      if (!info || info.sig !== sig) {
        try {
          const rawBytes = base64ToUint8Array(b64);
          const { format, parsed } = parseFontBytesSyncIfPossible(rawBytes);
          if (!parsed) {
            if (format === "woff") {
              log("warn", "检测到 WOFF 字体尚未异步解包，请点击「立即答题」或「诊断页/字体」触发解包");
            } else {
              log("warn", `检测到 ${format.toUpperCase()} 字体，当前纯 JS 引擎暂不支持直接解析`);
            }
            return null;
          }
          info = { sig, format, base64Length: b64.length, parsed, error: null };
          state.docFontInfo.set(targetDoc, info);
          const familyNote = parsed.stats.fontFamily ? `，字体=${parsed.stats.fontFamily}` : "";
          log(
            "info",
            `检测到加密字体 TTF（${parsed.stats.numGlyphs} 字形，${parsed.stats.mappedCodes} 码点，upm=${parsed.stats.unitsPerEm}${familyNote}）`
          );
        } catch (err) {
          log("warn", `解析加密字体失败：${err.message}`);
          return null;
        }
      }
      if (!info || !info.parsed) return null;
      const refMap = loadCachedFontRefMap();
      if (!refMap) return null;
      const result = buildCharDecodeMap(info.parsed, refMap);
      const entry = { sig, fontInfo: info, ...result };
      state.docDecodeMaps.set(targetDoc, entry);
      if (result.matched > 0) {
        log("success", `字体解码映射完成：命中 ${result.matched}/${result.total} 个字形`);
      } else {
        const sampleHint = Array.isArray(result.missedSamples) && result.missedSamples.length > 0 ? `（示例最高 IoU=${result.missedSamples[0].bestIoU}，页面字体=${info.parsed.stats.fontFamily || "未知"}）` : "";
        log("warn", `当前参考映射表未命中任何字形（0/${result.total}）${sampleHint}，可能换用了不同字体或公式图片，建议点「诊断页/字体」排查或切「文字+图片」模式`);
      }
      return entry;
    }
    function collectAccessibleDocs(rootDoc = document, result = [], depth = 0) {
      if (!rootDoc || depth > 5) return result;
      result.push(rootDoc);
      const frames = rootDoc.querySelectorAll("iframe, frame");
      for (const frame of Array.from(frames)) {
        try {
          const f = frame;
          const innerDoc = f.contentDocument || f.contentWindow && f.contentWindow.document;
          if (innerDoc && !result.includes(innerDoc)) {
            collectAccessibleDocs(innerDoc, result, depth + 1);
          }
        } catch (_) {
          if (!state.crossOriginWarned) {
            state.crossOriginWarned = true;
            log("warn", "检测到跨域 iframe，部分任务可能无法直接访问");
          }
        }
      }
      return result;
    }
    function isElementVisible(el) {
      if (!el || !el.ownerDocument) return false;
      const win = el.ownerDocument.defaultView || window;
      const style = win.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    function detectCaptcha(docs) {
      const selectors = [
        "#validate",
        ".validate",
        "#captcha",
        ".cx-captcha",
        ".nc-container",
        'iframe[src*="captcha" i]',
        'iframe[src*="validate" i]'
      ];
      for (const doc of docs) {
        for (const sel of selectors) {
          const el = doc.querySelector(sel);
          if (el && isElementVisible(el)) return true;
        }
        const modals = doc.querySelectorAll('.dialog, .maskDiv, .AlertCon02, .cx-dialog, [role="dialog"]');
        for (const modal of Array.from(modals)) {
          if (isElementVisible(modal) && /请输入验证码|安全验证|滑块验证|行为验证/.test(modal.textContent || "")) {
            return true;
          }
        }
      }
      return false;
    }
    function readIframeJobFlags(frameEl) {
      if (!frameEl || typeof frameEl.getAttribute !== "function") {
        return { hasStrictJobId: false, hasUnderscoreJobId: false, hasOtherJobAttr: false };
      }
      const attrJob = (frameEl.getAttribute("jobid") || "").trim();
      const attrUnderJob = (frameEl.getAttribute("_jobid") || "").trim();
      const attrOther = Boolean(
        (frameEl.getAttribute("data-jobid") || "").trim() || (frameEl.getAttribute("aria-label") || "").includes("任务点")
      );
      let dataJob = "";
      let dataUnderJob = "";
      const rawData = frameEl.getAttribute("data");
      if (rawData) {
        try {
          const parsed = JSON.parse(rawData);
          if (parsed && typeof parsed === "object") {
            if (parsed.jobid !== void 0 && parsed.jobid !== null && String(parsed.jobid).trim() !== "") {
              dataJob = String(parsed.jobid).trim();
            }
            if (parsed._jobid !== void 0 && parsed._jobid !== null && String(parsed._jobid).trim() !== "") {
              dataUnderJob = String(parsed._jobid).trim();
            }
          }
        } catch (_) {
        }
      }
      return {
        hasStrictJobId: Boolean(attrJob || dataJob),
        hasUnderscoreJobId: Boolean(attrUnderJob || dataUnderJob),
        hasOtherJobAttr: attrOther
      };
    }
    function inspectAttachTaskPoint(attach, extraFrame) {
      const icon = attach.querySelector(".ans-job-icon");
      const iconVisible = Boolean(icon && isElementVisible(icon));
      const iconLabel = icon ? collapseWhitespace(
        [
          icon.getAttribute("aria-label") || "",
          icon.getAttribute("title") || "",
          icon.textContent || ""
        ].join(" ")
      ) : "";
      const innerFrame = attach.querySelector("iframe") || extraFrame || null;
      const jobFlags = readIframeJobFlags(innerFrame);
      const result = classifyAttachmentTaskPoint({
        attachFinishedClass: attach.classList.contains("ans-job-finished"),
        hasIconEl: Boolean(icon),
        iconVisible,
        iconFinishedClass: Boolean(icon && icon.classList.contains("ans-job-finished")),
        iconLabel,
        hasStrictJobId: jobFlags.hasStrictJobId,
        hasUnderscoreJobId: jobFlags.hasUnderscoreJobId,
        hasOtherJobAttr: jobFlags.hasOtherJobAttr
      });
      return { ...result, iconVisible, iconLabel, ...jobFlags, innerFrame };
    }
    function getTaskPointStatus(el) {
      let cur = el;
      let depth = 0;
      while (cur && depth < 5) {
        const attach = cur.closest ? cur.closest(".ans-attach-ct") : null;
        if (attach) {
          const res = inspectAttachTaskPoint(attach, cur.tagName === "IFRAME" ? cur : null);
          return { inCards: true, isJob: res.isJob, finished: res.finished };
        }
        const win = cur.ownerDocument && cur.ownerDocument.defaultView;
        if (!win || win === window.top) break;
        try {
          cur = win.frameElement;
        } catch (_) {
          break;
        }
        depth++;
      }
      return { inCards: false, isJob: true, finished: false };
    }
    function isCourseStudyNavigationAvailable() {
      return Boolean(
        document.querySelector(
          'iframe#iframe, iframe[src*="knowledge/cards"], div.prev_list ul.prev_ul li[id^="dct"], #prevNextFocusNext, .prev_title.prev_title_next, .nextChapter, .posCatalog_select'
        )
      );
    }
    function getCurrentSectionKey() {
      const activeTab = document.querySelector('div.prev_list ul.prev_ul li[id^="dct"].active');
      const activeChapter = document.querySelector(".posCatalog_select.posCatalog_active, .currents");
      const mainFrame = document.querySelector('iframe#iframe, iframe[src*="knowledge/cards"]');
      return [
        activeChapter ? activeChapter.id || collapseWhitespace(activeChapter.textContent).slice(0, 30) : "",
        activeTab ? activeTab.id : "",
        mainFrame ? mainFrame.getAttribute("src") || "" : ""
      ].join("|");
    }
    function analyzeCardsTaskPoints(docs) {
      const activeChapter = document.querySelector(".posCatalog_select.posCatalog_active, .currents");
      const chapterCompleted = Boolean(activeChapter && activeChapter.querySelector(".icon_Completed"));
      const mainFrame = document.querySelector('iframe#iframe, iframe[src*="knowledge/cards"]');
      let cardsDoc = null;
      if (mainFrame) {
        try {
          const inner = mainFrame.contentDocument || mainFrame.contentWindow && mainFrame.contentWindow.document;
          if (!inner || inner.readyState !== "complete" || !inner.body) {
            return { inCardsMode: true, cardsReady: false, totalAttachments: 0, jobTotal: 0, jobFinished: 0, jobUnfinished: 0, chapterCompleted };
          }
          cardsDoc = inner;
        } catch (_) {
          return { inCardsMode: true, cardsReady: false, totalAttachments: 0, jobTotal: 0, jobFinished: 0, jobUnfinished: 0, chapterCompleted };
        }
      } else {
        cardsDoc = (docs || []).find((d) => /knowledge\/cards/i.test(d.URL || "") || Boolean(d.querySelector(".ans-attach-ct"))) || null;
      }
      if (!cardsDoc) {
        return { inCardsMode: false, cardsReady: true, totalAttachments: 0, jobTotal: 0, jobFinished: 0, jobUnfinished: 0, chapterCompleted };
      }
      const attaches = Array.from(cardsDoc.querySelectorAll(".ans-attach-ct"));
      let jobTotal = 0;
      let jobFinished = 0;
      let pendingChildFrameLoading = false;
      for (const attach of attaches) {
        const info = inspectAttachTaskPoint(attach);
        const childFrame = info.innerFrame;
        if (info.isJob) {
          jobTotal++;
          if (info.finished) {
            jobFinished++;
          } else if (childFrame) {
            try {
              const cdoc = childFrame.contentDocument;
              if (cdoc && cdoc.readyState === "loading") pendingChildFrameLoading = true;
            } catch (_) {
            }
          }
        }
      }
      if (jobTotal === 0) {
        const looseIcons = Array.from(cardsDoc.querySelectorAll(".ans-job-icon")).filter(
          (ic) => !ic.closest(".ans-attach-ct") && isElementVisible(ic)
        );
        for (const ic of looseIcons) {
          const lbl = collapseWhitespace(`${ic.getAttribute("aria-label") || ""} ${ic.textContent || ""}`);
          if (/非任务点|无任务点|不是任务点/.test(lbl)) continue;
          jobTotal++;
          if (ic.classList.contains("ans-job-finished") || /已完成/.test(lbl)) jobFinished++;
        }
      }
      return {
        inCardsMode: true,
        cardsReady: !pendingChildFrameLoading,
        totalAttachments: attaches.length,
        jobTotal,
        jobFinished,
        jobUnfinished: Math.max(0, jobTotal - jobFinished),
        chapterCompleted
      };
    }
    function findEnclosingVideoMeta(video) {
      let cur = video;
      let videoIframe = null;
      let attach = null;
      let depth = 0;
      while (cur && depth < 5) {
        if (!attach && cur.closest) {
          attach = cur.closest(".ans-attach-ct");
        }
        if (attach) break;
        const win = cur.ownerDocument && cur.ownerDocument.defaultView;
        if (!win || win === window.top) break;
        try {
          const fe = win.frameElement;
          if (!fe) break;
          if (!videoIframe && /insertvideo|ananas\/modules\/video/i.test(`${fe.className} ${fe.src}`)) {
            videoIframe = fe;
          }
          cur = fe;
        } catch (_) {
          break;
        }
        depth++;
      }
      return { videoIframe, attach };
    }
    function readVideoPolicy(video) {
      const { videoIframe, attach } = findEnclosingVideoMeta(video);
      const rawDataAttr = videoIframe ? videoIframe.getAttribute("data") : "";
      let parsedData = {};
      if (rawDataAttr) {
        try {
          parsedData = JSON.parse(rawDataAttr);
        } catch (_) {
          parsedData = {};
        }
      }
      if (videoIframe && parsedData.fastforward === void 0 && videoIframe.getAttribute("fastforward") !== null && videoIframe.getAttribute("fastforward") !== "") {
        parsedData.fastforward = videoIframe.getAttribute("fastforward");
      }
      const condSelector = ".task-condition-text, .task-condition, .ans-job-tip, .ans-video-condition";
      const condEl = (attach ? attach.querySelector(condSelector) : null) || video.ownerDocument.querySelector(condSelector);
      let conditionText = condEl ? (condEl.innerText || condEl.textContent || "").trim() : "";
      if (!conditionText && attach) {
        const attachTxt = collapseWhitespace(attach.innerText || attach.textContent || "");
        if (/不可拖拽|禁止拖拽|禁止快进|不可快进|\d+(?:\.\d+)?\s*%/.test(attachTxt)) {
          conditionText = attachTxt.slice(0, 160);
        }
      }
      const hasPlaybackRateControl = Boolean(video.ownerDocument.querySelector(".vjs-playback-rate"));
      return parseVideoPolicy(parsedData, conditionText, hasPlaybackRateControl);
    }
    function formatPolicySummary(policy, rateResult, video) {
      const reqPart = policy.requiredPercent !== null ? `要求 ≥${policy.requiredPercent}%` : "要求 未知";
      const speedPart = policy.allowSpeed === false ? rateResult.clamped ? "倍速 禁止(已回落1x)" : "倍速 禁止" : policy.allowSpeed === true ? `倍速 允许(${rateResult.rate}x)` : `倍速 未知(${rateResult.rate}x)`;
      const seekPart = policy.allowSeek === false ? "拖拽 禁止" : policy.allowSeek === true ? state.config.autoSeekAllowedVideo ? "拖拽 允许(自动拖尾)" : "拖拽 允许(未开启拖尾)" : "拖拽 未知";
      const pct = video && video.duration > 0 && Number.isFinite(video.duration) ? ` | 当前 ${Math.min(100, Math.round(video.currentTime / video.duration * 100))}%` : "";
      return `${reqPart} | ${speedPart} | ${seekPart}${pct}`;
    }
    function handleVideos(docs) {
      const entries = [];
      for (const doc of docs) {
        const hasVisibleVideoQuiz = findVisibleVideoQuizzes([doc]).length > 0;
        const videos = Array.from(doc.querySelectorAll("video"));
        for (const video of videos) {
          const tp = getTaskPointStatus(video);
          if (state.config.skipNonTaskPoints && tp.inCards && !tp.isJob) {
            if (!state.nonJobSkippedLogged.has(video)) {
              state.nonJobSkippedLogged.add(video);
              log("info", "检测到非任务点视频，已按设置自动跳过");
            }
            continue;
          }
          const finished = tp.finished;
          const policy = readVideoPolicy(video);
          const rateResult = resolveEffectivePlaybackRate(state.config.playbackRate, policy);
          entries.push({ doc, video, finished, hasQuiz: hasVisibleVideoQuiz, policy, rateResult });
        }
      }
      const total = entries.length;
      let unfinished = 0;
      let playing = 0;
      let activePolicyText = "";
      for (const e of entries) {
        if (!e.finished) unfinished++;
        if (!state.videoPolicyLogged.has(e.video)) {
          state.videoPolicyLogged.add(e.video);
          log("info", `视频策略：${formatPolicySummary(e.policy, e.rateResult, null)}`);
          if (e.rateResult.clamped) {
            log("warn", "该视频禁止倍速，已自动回落为 1.0x 以免触发异常");
          }
        }
      }
      if (entries.length === 0) {
        state.activeVideoEl = null;
        state.videoPolicyText = "";
        return { total: 0, unfinished: 0, playing: 0 };
      }
      const prevLocked = state.activeVideoEl;
      const currentIdx = prevLocked ? entries.findIndex((e) => e.video === prevLocked) : -1;
      const activeIdx = selectActiveVideoIndex(
        entries.map((e) => ({
          finished: e.finished,
          ended: e.video.ended,
          paused: e.video.paused,
          hasQuiz: e.hasQuiz
        })),
        currentIdx
      );
      if (activeIdx < 0) {
        state.activeVideoEl = null;
        const first = entries[0];
        state.videoPolicyText = `任务点已完成（${first.policy.requiredPercent !== null ? `要求 ≥${first.policy.requiredPercent}%` : "服务端已标记完成"}）`;
        return { total, unfinished: 0, playing: 0 };
      }
      const active = entries[activeIdx];
      const switchedVideo = prevLocked !== active.video;
      state.activeVideoEl = active.video;
      if (switchedVideo && entries.length > 1) {
        log("info", `多视频顺序播放：锁定第 ${activeIdx + 1}/${entries.length} 个视频，完成前不再切换其他视频`);
        try {
          active.video.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch (_) {
        }
      }
      for (let i = 0; i < entries.length; i++) {
        if (i === activeIdx) continue;
        const other = entries[i].video;
        if (!other.paused && !other.ended) {
          try {
            other.pause();
          } catch (_) {
          }
        }
      }
      activePolicyText = (entries.length > 1 ? `[视频 ${activeIdx + 1}/${entries.length}] ` : "") + formatPolicySummary(active.policy, active.rateResult, active.video);
      if (!active.hasQuiz) {
        if (active.video.ended) {
          const endedAt = state.videoEndedAt.get(active.video) || Date.now();
          state.videoEndedAt.set(active.video, endedAt);
          if (Date.now() - endedAt > 12e3 && !state.videoStuckWarned.has(active.video)) {
            state.videoStuckWarned.add(active.video);
            const seekHint = state.videoSeekTried.has(active.video) ? "（此前已尝试拖尾，该视频可能校验真实观看时长，建议关闭「可拖视频拖尾」并正常播放）" : "";
            log("warn", `视频 ${activeIdx + 1}/${entries.length} 已播放结束但任务点仍未变绿，请人工核对进度后再切换${seekHint}`);
          }
        } else {
          state.videoEndedAt.delete(active.video);
          if (state.config.mute && !active.video.muted) active.video.muted = true;
          if (Math.abs(active.video.playbackRate - active.rateResult.rate) > 0.05) {
            active.video.playbackRate = active.rateResult.rate;
          }
          if (state.config.autoPlay && active.video.paused) {
            const lastPlayAt = state.videoLastPlayAt.get(active.video) || 0;
            if (Date.now() - lastPlayAt >= 4e3) {
              state.videoLastPlayAt.set(active.video, Date.now());
              const playPromise = active.video.play();
              if (playPromise && typeof playPromise.catch === "function") {
                playPromise.catch(() => {
                  const bigBtn = active.doc.querySelector(".vjs-big-play-button");
                  if (bigBtn) {
                    bigBtn.click();
                    log("info", "已模拟点击 Video.js 播放按钮");
                  } else {
                    log("warn", "视频自动播放被浏览器拦截，请点击一次页面或开启静音");
                  }
                });
              }
              log("info", `正在播放视频 ${entries.length > 1 ? `${activeIdx + 1}/${entries.length} ` : ""}（${active.rateResult.rate}x${state.config.mute ? "，静音" : ""}）`);
            }
          }
          const seekTarget = shouldAttemptAutoSeek({
            enabled: Boolean(state.config.autoSeekAllowedVideo),
            allowSeek: active.policy.allowSeek,
            finished: active.finished,
            hasQuiz: active.hasQuiz,
            alreadyTried: state.videoSeekTried.has(active.video),
            duration: active.video.duration,
            currentTime: active.video.currentTime,
            readyState: active.video.readyState,
            paused: active.video.paused
          });
          if (seekTarget !== null) {
            state.videoSeekTried.add(active.video);
            try {
              active.video.currentTime = seekTarget;
              log(
                "info",
                `已开启「可拖视频拖尾」：尝试将视频 ${entries.length > 1 ? `${activeIdx + 1}/${entries.length} ` : ""}跳转至 ${Math.round(seekTarget)}s / ${Math.round(active.video.duration)}s（若未变绿请关闭该选项）`
              );
            } catch (err) {
              log("warn", `视频自动跳转失败：${err?.message || err}`);
            }
          }
          if (!active.video.paused) playing++;
        }
      }
      state.videoPolicyText = activePolicyText;
      return { total, unfinished, playing };
    }
    function findVisibleVideoQuizzes(docs) {
      const found = [];
      for (const doc of docs || []) {
        const raw = Array.from(doc.querySelectorAll(".ans-videoquiz, .videoquiz, .ans-videoquiz-wrap")).filter(
          (el) => isElementVisible(el)
        );
        const unique = raw.filter((el) => !raw.some((other) => other !== el && other.contains(el)));
        for (const el of unique) {
          found.push({ doc, el });
        }
      }
      return found;
    }
    function extractVideoQuizQuestion(quizEl, doc) {
      const stemEl = queryFirst(quizEl, [".ans-videoquiz-title", ".videoquiz-title", ".ans-videoquiz-question", "h3", "h4", "p"]) || quizEl;
      const { text: rawStemRaw, hasEncryptedFont: stemEnc } = extractTextWithFontCheck(stemEl, { imgPrefix: "题干图" });
      const rawStem = collapseWhitespace(rawStemRaw);
      const cleanStem = collapseWhitespace(
        rawStem.replace(/^\[(?:单选题|多选题|判断题)\]\s*/, "").replace(/^【[^】]+】\s*/, "").replace(/^[（(]?\s*(?:单选题|多选题|判断题)(?:[^)）]*)[)）]?\s*/, "")
      );
      let optionNodes = Array.from(quizEl.querySelectorAll(".ans-videoquiz-opt, .ans-videoquiz-opts li"));
      if (optionNodes.length === 0) {
        const seen = /* @__PURE__ */ new Set();
        for (const inp of Array.from(
          quizEl.querySelectorAll('input[name="ans-videoquiz-opt"], input[type="radio"], input[type="checkbox"]')
        )) {
          const holder = inp.closest("li, label, .ans-videoquiz-opt, div") || inp;
          if (!seen.has(holder)) {
            seen.add(holder);
            optionNodes.push(holder);
          }
        }
      }
      let hasCheckbox = false;
      let optionsEnc = false;
      const options = optionNodes.map((node, idx) => {
        const input = node.querySelector('input[type="radio"], input[type="checkbox"]');
        if (input && input.type === "checkbox") hasCheckbox = true;
        const label = String.fromCharCode(65 + idx);
        let { text, hasEncryptedFont } = extractTextWithFontCheck(node, { imgPrefix: `选项${label}图` });
        if (hasEncryptedFont) optionsEnc = true;
        text = collapseWhitespace(text).replace(/^[A-Ha-h][、.．:：\s]+/, "").trim();
        if (!text && input) {
          const v = String(input.value || "").toLowerCase();
          if (v === "true") text = "对";
          else if (v === "false") text = "错";
        }
        return { label, text, el: node, textNode: node, input };
      });
      let type = "single";
      if (hasCheckbox || /多选/.test(rawStem)) {
        type = "multiple";
      } else if (/判断/.test(rawStem) || options.length === 2 && options.every((o) => parseTrueFalse(o.text) !== null)) {
        type = "judgment";
      }
      const submitBtn = queryFirst(quizEl, [".ans-videoquiz-submit", ".videoquiz-submit", "button.submit", 'input[type="submit"]']) || Array.from(quizEl.querySelectorAll('button, a, div[role="button"], span[onclick]')).find(
        (b) => isElementVisible(b) && /^(?:提交|确定|确认提交)$/.test(collapseWhitespace(b.textContent))
      ) || null;
      const continueBtn = Array.from(quizEl.querySelectorAll("button, a, div, span")).find(
        (b) => isElementVisible(b) && /^(?:继续播放|继续学习|继续观看|关闭)$/.test(collapseWhitespace(b.textContent))
      ) || null;
      return {
        doc,
        el: quizEl,
        stemEl,
        type,
        question: cleanStem,
        options,
        blankSlots: [],
        textInputs: [],
        hasEncryptedFont: stemEnc || optionsEnc,
        submitBtn,
        continueBtn
      };
    }
    function applyVideoQuizSelection(vq, indices) {
      if (!Array.isArray(indices) || indices.length === 0) return false;
      const targetSet = new Set(indices);
      if (vq.type === "multiple") {
        vq.options.forEach((opt, idx) => {
          if (opt.input && opt.input.checked && !targetSet.has(idx)) {
            opt.input.click();
            if (opt.input.checked) {
              opt.input.checked = false;
              opt.input.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        });
      }
      for (const idx of indices) {
        const opt = vq.options[idx];
        if (!opt) continue;
        if (opt.input) {
          if (!opt.input.checked) {
            opt.input.click();
            if (!opt.input.checked) {
              opt.input.checked = true;
              opt.input.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        } else {
          triggerElementClick(opt.el);
        }
      }
      return true;
    }
    function dismissVideoQuizToastIfPresent(doc) {
      if (!doc) return false;
      const modals = doc.querySelectorAll(".x-window, .x-msgbox, .ans-videoquiz-tip, .popDiv, .AlertCon02, .cx-dialog");
      for (const m of Array.from(modals)) {
        if (!isElementVisible(m)) continue;
        if (/请输入验证码|安全验证|滑块验证|行为验证/.test(m.textContent || "")) continue;
        const btns = m.querySelectorAll('button, a, input[type="button"], span[onclick]');
        for (const b of Array.from(btns)) {
          if (!isElementVisible(b)) continue;
          const txt = collapseWhitespace(b.tagName === "INPUT" ? b.value : b.textContent);
          if (/^(?:确定|确认|继续|继续学习|继续播放|重新作答|重试|关闭)$/.test(txt)) {
            triggerElementClick(b);
            return true;
          }
        }
      }
      return false;
    }
    async function handleVideoQuizzes(docs, forceRun = false) {
      if (state.videoQuizInFlight) return { total: 0, handled: 0 };
      if (!forceRun && !state.config.autoPlay && !state.config.autoQuiz) {
        return { total: 0, handled: 0 };
      }
      const visibleList = findVisibleVideoQuizzes(docs);
      if (visibleList.length === 0) return { total: 0, handled: 0 };
      state.videoQuizInFlight = true;
      const runSeq = state.quizAbortSeq;
      let handled = 0;
      try {
        for (const { doc, el } of visibleList) {
          if (runSeq !== state.quizAbortSeq) break;
          const vq = extractVideoQuizQuestion(el, doc);
          if (vq.continueBtn && isElementVisible(vq.continueBtn)) {
            triggerElementClick(vq.continueBtn);
            log("success", "已点击视频弹题「继续播放」按钮");
            handled++;
            continue;
          }
          if (vq.options.length === 0) continue;
          const sig = `${vq.question}|${vq.options.map((o) => o.text).join("|")}`;
          if (state.videoQuizAttempts.size > 50) state.videoQuizAttempts.clear();
          let tracker = state.videoQuizAttempts.get(sig);
          if (!tracker) {
            tracker = { aiTried: false, triedKeys: /* @__PURE__ */ new Set(), attempts: 0, gaveUp: false };
            state.videoQuizAttempts.set(sig, tracker);
          }
          if (tracker.gaveUp) continue;
          let chosenIndices = null;
          let viaLabel = "自动试错";
          if (!tracker.aiTried && state.config.useLlmApi && !vq.hasEncryptedFont) {
            tracker.aiTried = true;
            const optPreview = vq.options.map((o) => `${o.label}:${collapseWhitespace(o.text).slice(0, 14)}`).join(" / ");
            log(
              "info",
              `检测到视频弹题 [${vq.type}]：${collapseWhitespace(vq.question).slice(0, 28)}${optPreview ? ` ｜ ${optPreview}` : ""}`
            );
            try {
              const res = await queryAnswer(vq, runSeq);
              if (runSeq !== state.quizAbortSeq) break;
              if (res && res.answer != null) {
                const matched = matchChoiceOptions(vq.options, res.answer, vq.type === "multiple");
                if (matched.length > 0) {
                  chosenIndices = matched;
                  viaLabel = `AI·${res.profileName || "AI"}`;
                  const reasonNote = res.reason ? ` ｜ 理由：${res.reason}` : "";
                  log(
                    "success",
                    `视频弹题 AI 作答 [${viaLabel}]：${Array.isArray(res.answer) ? res.answer.join(" / ") : res.answer}${reasonNote}`
                  );
                }
              }
            } catch (err) {
              if (err && err.name === "AbortError") break;
              log("warn", `视频弹题 AI 查询异常，将改用自动试错兜底：${err.message}`);
            }
          }
          if (!chosenIndices || chosenIndices.length === 0) {
            chosenIndices = nextVideoQuizCandidate(vq.options.length, vq.type === "multiple", tracker.triedKeys);
            if (!chosenIndices) {
              tracker.gaveUp = true;
              log("warn", "视频弹题所有候选选项均已尝试但弹窗仍未关闭，请人工处理");
              continue;
            }
            viaLabel = `兜底试错 #${tracker.attempts + 1}`;
          }
          const key = chosenIndices.slice().sort((a, b) => a - b).join(",");
          tracker.triedKeys.add(key);
          tracker.attempts++;
          const chosenLabels = chosenIndices.map((i) => vq.options[i]?.label || String(i + 1)).join("");
          applyVideoQuizSelection(vq, chosenIndices);
          if (!await cancellableSleep(250, runSeq)) break;
          if (vq.submitBtn && isElementVisible(vq.submitBtn)) {
            triggerElementClick(vq.submitBtn);
            log("info", `已提交视频弹题（${viaLabel}，选择 ${chosenLabels}）`);
          } else {
            log("warn", `已勾选视频弹题（${chosenLabels}），但未找到提交按钮`);
            continue;
          }
          if (!await cancellableSleep(850, runSeq)) break;
          dismissVideoQuizToastIfPresent(doc);
          if (!await cancellableSleep(250, runSeq)) break;
          if (!isElementVisible(el)) {
            state.videoQuizAttempts.delete(sig);
            handled++;
            log("success", `视频弹题已通过（${chosenLabels}），恢复视频播放`);
            const video = doc.querySelector("video");
            if (video && video.paused && state.config.autoPlay) {
              video.play().catch(() => {
              });
            }
          } else {
            if (tracker.attempts >= 16) {
              tracker.gaveUp = true;
              log("warn", "视频弹题多次提交未通过，已停止自动重试，请人工处理");
            } else {
              log("warn", `视频弹题提交 ${chosenLabels} 后未通过，下个周期将自动尝试下一候选`);
            }
          }
        }
        return { total: visibleList.length, handled };
      } finally {
        state.videoQuizInFlight = false;
      }
    }
    function findScrollableTarget(doc) {
      const win = doc.defaultView || window;
      const makeElTarget = (el) => ({
        isWindow: false,
        win,
        el,
        getY: () => el.scrollTop || 0,
        getMax: () => Math.max(0, el.scrollHeight - el.clientHeight),
        setY: (y) => {
          el.scrollTop = y;
          try {
            el.dispatchEvent(new win.Event("scroll", { bubbles: true }));
          } catch (_) {
          }
        }
      });
      const candidates = Array.from(
        doc.querySelectorAll(
          "#viewerContainer, .pdfViewer, .fileBox, .m-ppt-container, .panView, .doc-content, .pageContainer, .el-scrollbar__wrap, .pdf_box, .preview-body"
        )
      );
      for (const el of candidates) {
        if (el.scrollHeight - el.clientHeight > 20) {
          return makeElTarget(el);
        }
      }
      let bestEl = null;
      let bestOverflow = 60;
      const genericNodes = Array.from(doc.querySelectorAll("div, main, section")).slice(0, 180);
      for (const el of genericNodes) {
        if (el === doc.body || el === doc.documentElement) continue;
        const overflow = el.scrollHeight - el.clientHeight;
        if (overflow <= bestOverflow || el.clientHeight < 120) continue;
        try {
          const oy = win.getComputedStyle(el).overflowY;
          if (oy === "auto" || oy === "scroll" || oy === "overlay") {
            bestOverflow = overflow;
            bestEl = el;
          }
        } catch (_) {
        }
      }
      if (bestEl) return makeElTarget(bestEl);
      const docEl = doc.documentElement;
      const getMax = () => Math.max(
        docEl ? docEl.scrollHeight - win.innerHeight : 0,
        doc.body ? doc.body.scrollHeight - win.innerHeight : 0,
        0
      );
      return {
        isWindow: true,
        win,
        el: null,
        getY: () => win.scrollY || docEl && docEl.scrollTop || doc.body && doc.body.scrollTop || 0,
        getMax,
        setY: (y) => {
          try {
            win.scrollTo({ top: y, behavior: "auto" });
          } catch (_) {
            if (docEl) docEl.scrollTop = y;
            if (doc.body) doc.body.scrollTop = y;
          }
          try {
            win.dispatchEvent(new win.Event("scroll", { bubbles: true }));
            doc.dispatchEvent(new win.Event("scroll", { bubbles: true }));
          } catch (_) {
          }
        }
      };
    }
    async function fastScrollDocument(doc, runSeq) {
      const target = findScrollableTarget(doc);
      let maxScroll = target.getMax();
      if (maxScroll <= 20) return true;
      for (let step = 0; step < 36; step++) {
        if (runSeq !== state.quizAbortSeq) return false;
        maxScroll = target.getMax();
        const { nextY, done } = computeFastScrollStep(target.getY(), maxScroll);
        target.setY(nextY);
        if (done) return true;
        if (!await cancellableSleep(180, runSeq)) return false;
      }
      return target.getY() >= target.getMax() - 20;
    }
    async function handleDocs(docs) {
      let total = 0;
      let unfinished = 0;
      const runSeq = state.quizAbortSeq;
      for (const doc of docs) {
        const url = doc.URL || "";
        const isDocFrame = /ananas\/modules\/(pdf|ppt|doc)/i.test(url) || Boolean(doc.querySelector("#panView, .panView, .fileBox, #img.doc-img, .m-ppt-container"));
        if (!isDocFrame) continue;
        const tp = getTaskPointStatus(doc.documentElement);
        if (state.config.skipNonTaskPoints && tp.inCards && !tp.isJob) {
          if (!state.nonJobSkippedLogged.has(doc)) {
            state.nonJobSkippedLogged.add(doc);
            log("info", "检测到非任务点文档/PDF，已按设置自动跳过");
          }
          state.scrolledDocs.add(doc);
          continue;
        }
        if (state.scrolledDocs.has(doc) || tp.finished) continue;
        total++;
        let scrollTargetDoc = doc;
        const panView = doc.querySelector("#panView");
        if (panView) {
          let innerDoc = null;
          try {
            innerDoc = panView.contentDocument && panView.contentDocument.body ? panView.contentDocument : null;
          } catch (_) {
            innerDoc = null;
          }
          if (!innerDoc) {
            if (state.config.autoReadDoc && typeof bridge.triggerCrossOriginDocScroll === "function") {
              const retry = state.crossOriginScrollRetry.get(panView) || { count: 0, lastAt: 0 };
              if (retry.count < 8 && Date.now() - retry.lastAt >= 2500) {
                retry.count++;
                retry.lastAt = Date.now();
                state.crossOriginScrollRetry.set(panView, retry);
                const ok = await bridge.triggerCrossOriginDocScroll();
                if (ok) {
                  log("success", `已触发跨域 PDF（pan-yz.chaoxing.com）快速滑动到底部（第 ${retry.count} 次尝试）`);
                  state.scrolledDocs.add(doc);
                  continue;
                }
              }
            }
            if (!state.pdfCrossOriginWarned) {
              state.pdfCrossOriginWarned = true;
              log(
                "warn",
                bridge.target === "mv3" ? "检测到 PDF #panView 跨域加载，正在等待渲染并自动重试快滑（若长期未完成请人工翻阅）" : "检测到 PDF #panView 跨域加载（如 pan-yz.chaoxing.com），油猴模式受同源限制需人工翻阅（推荐使用 Chrome MV3 扩展版）"
              );
            }
            unfinished++;
            continue;
          }
          scrollTargetDoc = innerDoc;
        }
        const probe = findScrollableTarget(scrollTargetDoc);
        if (probe.getMax() <= 20) {
          const zeroCount = (state.docZeroHeightCount.get(doc) || 0) + 1;
          state.docZeroHeightCount.set(doc, zeroCount);
          if (zeroCount >= 3) {
            state.scrolledDocs.add(doc);
          } else {
            unfinished++;
          }
          continue;
        }
        state.docZeroHeightCount.delete(doc);
        if (!state.config.autoReadDoc) {
          unfinished++;
          continue;
        }
        const reachedBottom = await fastScrollDocument(scrollTargetDoc, runSeq);
        if (reachedBottom) {
          state.scrolledDocs.add(doc);
          log("success", "文档/PPT 已快速翻阅到底部");
        } else {
          unfinished++;
        }
      }
      return { total, unfinished };
    }
    function isComputedSecretFont(el) {
      if (!el || !el.ownerDocument) return false;
      try {
        const win = el.ownerDocument.defaultView || window;
        const ff = win.getComputedStyle(el).fontFamily || "";
        return /cxsecret/i.test(ff);
      } catch (_) {
        return false;
      }
    }
    function hasActiveSecretFontInDoc(doc, el) {
      if (!doc) return false;
      if (extractCxSecretFontBase64(doc)) return true;
      if (isComputedSecretFont(el)) return true;
      if (el && typeof el.querySelectorAll === "function") {
        const secretNodes = el.querySelectorAll(".font-cxsecret, .cxsecret");
        for (const n of Array.from(secretNodes).slice(0, 6)) {
          if (isComputedSecretFont(n)) return true;
        }
      }
      try {
        if (doc.fonts && typeof doc.fonts[Symbol.iterator] === "function") {
          for (const f of doc.fonts) {
            if (f && /cxsecret/i.test(String(f.family || ""))) return true;
          }
        }
      } catch (_) {
      }
      return false;
    }
    function extractTextWithFontCheck(el, options = {}) {
      if (!el) return { text: "", hasEncryptedFont: false };
      const secretSel = ".font-cxsecret, .cxsecret";
      const ancestorClassOrStyle = Boolean(el.closest && el.closest(secretSel)) || isComputedSecretFont(el);
      const hasSecretMarker = ancestorClassOrStyle || Boolean(el.classList && (el.classList.contains("font-cxsecret") || el.classList.contains("cxsecret"))) || Boolean(el.querySelector && el.querySelector(secretSel));
      const hasActiveSecretFont = hasSecretMarker && hasActiveSecretFontInDoc(el.ownerDocument, el);
      if (!hasActiveSecretFont) {
        const text = decodeElementTextNodes(el, null, false, options);
        return { text, hasEncryptedFont: false };
      }
      if (typeof state.fontDecoder === "function") {
        try {
          const decoded = state.fontDecoder(el.cloneNode(true));
          return { text: String(decoded || "").trim(), hasEncryptedFont: false };
        } catch (err) {
          log("warn", `自定义字体解码器执行异常：${err.message}`);
        }
      }
      if (state.config.enableFontDecode) {
        const entry = ensureDocFontDecodeMap(el.ownerDocument);
        if (entry && entry.matched > 0) {
          const text = decodeElementTextNodes(el, entry.decodeMap, ancestorClassOrStyle, options);
          return { text, hasEncryptedFont: false };
        }
      }
      const fallbackText = decodeElementTextNodes(el, null, false, options);
      return { text: fallbackText, hasEncryptedFont: true };
    }
    function findPageWindowForDoc(doc, rootWin = null, depth = 0) {
      if (!doc || depth > 5) return null;
      try {
        const ownWin = doc.defaultView;
        if (ownWin && ownWin.UE) return ownWin;
        if (ownWin && ownWin.wrappedJSObject && ownWin.wrappedJSObject.UE) {
          return ownWin.wrappedJSObject;
        }
      } catch (_) {
      }
      const baseWin = rootWin || bridge.getPageWindow();
      if (!baseWin) return null;
      try {
        if (baseWin.document === doc && baseWin.UE) return baseWin;
      } catch (_) {
      }
      let framesLen = 0;
      try {
        framesLen = baseWin.frames ? baseWin.frames.length : 0;
      } catch (_) {
        framesLen = 0;
      }
      for (let i = 0; i < framesLen; i++) {
        try {
          const childWin = baseWin.frames[i];
          const found = findPageWindowForDoc(doc, childWin, depth + 1);
          if (found) return found;
        } catch (_) {
        }
      }
      return null;
    }
    function isElementInsideToolbar(el) {
      return Boolean(el && el.closest && el.closest(".edui-editor-toolbarbox, .edui-toolbar, .edui-popup"));
    }
    function getIframeEditableBody(frame) {
      if (!frame) return null;
      try {
        const fdoc = frame.contentDocument || frame.contentWindow && frame.contentWindow.document;
        if (!fdoc || !fdoc.body) return null;
        const body = fdoc.body;
        const ce = (body.getAttribute("contenteditable") || "").toLowerCase();
        const editable = ce === "true" || ce === "plaintext-only" || body.hasAttribute("contenteditable") && ce === "" || body.isContentEditable || /edui|ueditor/i.test(`${frame.id} ${frame.className} ${frame.name}`);
        return editable ? body : null;
      } catch (_) {
        return null;
      }
    }
    function collectBlankSlots(questionEl) {
      const slots = [];
      const usedTextareas = /* @__PURE__ */ new Set();
      const usedFrames = /* @__PURE__ */ new Set();
      const usedEditables = /* @__PURE__ */ new Set();
      const editorTextareas = Array.from(
        questionEl.querySelectorAll(
          'textarea[id^="answerEditor"], textarea[name^="answerEditor"], .edui-editor textarea, .stem_answer textarea, .Zy_ulTk textarea, .blankList2 textarea'
        )
      ).filter((ta) => !isElementInsideToolbar(ta));
      for (const ta of editorTextareas) {
        if (usedTextareas.has(ta)) continue;
        usedTextareas.add(ta);
        const editorId = ta.id || ta.name || "";
        const isUeditorTa = /^answerEditor/i.test(editorId) || Boolean(ta.closest(".edui-default, .edui-editor"));
        let pairedFrame = null;
        let editableBody = null;
        const scope = ta.closest(".blankItemDiv, .XztiHover1, .blankItemInp, .stem_answer > div, .blankList2 > div, .Zy_ulTk > div, .edui-default, td") || ta.parentElement;
        if (scope) {
          const frames = Array.from(scope.querySelectorAll("iframe"));
          for (const f of frames) {
            if (usedFrames.has(f)) continue;
            const body = getIframeEditableBody(f);
            if (body) {
              pairedFrame = f;
              editableBody = body;
              usedFrames.add(f);
              break;
            }
          }
        }
        if (isUeditorTa || pairedFrame) {
          slots.push({ kind: "ueditor", editorId, textarea: ta, iframe: pairedFrame, editableBody });
        } else {
          slots.push({ kind: "textarea", input: ta });
        }
      }
      const allFrames = Array.from(questionEl.querySelectorAll("iframe"));
      for (const f of allFrames) {
        if (usedFrames.has(f)) continue;
        const body = getIframeEditableBody(f);
        if (body) {
          usedFrames.add(f);
          slots.push({ kind: "contenteditable", iframe: f, editableBody: body });
        }
      }
      const plainInputs = Array.from(
        questionEl.querySelectorAll(
          'input[type="text"], input:not([type]), input.inp, textarea, .Zy_ulTk input, .blank-input'
        )
      ).filter((el) => {
        if (usedTextareas.has(el) || isElementInsideToolbar(el)) return false;
        const t = (el.getAttribute("type") || "").toLowerCase();
        if (["hidden", "radio", "checkbox", "button", "submit", "reset", "file"].includes(t)) return false;
        return true;
      });
      for (const inp of plainInputs) {
        if (usedTextareas.has(inp)) continue;
        slots.push({ kind: inp.tagName === "TEXTAREA" ? "textarea" : "input", input: inp });
      }
      const editables = Array.from(
        questionEl.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""]')
      ).filter((el) => !usedEditables.has(el) && !isElementInsideToolbar(el));
      for (const ed of editables) {
        usedEditables.add(ed);
        slots.push({ kind: "contenteditable", editableBody: ed });
      }
      return slots;
    }
    function setNativeValue(el, value) {
      const win = el.ownerDocument && el.ownerDocument.defaultView || window;
      const proto = el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement?.prototype : win.HTMLInputElement?.prototype;
      const desc = proto && Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && typeof desc.set === "function") {
        desc.set.call(el, value);
      } else {
        el.value = value;
      }
    }
    function dispatchInputEvents(el) {
      const docWin = el.ownerDocument && el.ownerDocument.defaultView || window;
      for (const evtName of ["focus", "input", "keyup", "compositionend", "change", "blur"]) {
        try {
          el.dispatchEvent(new docWin.Event(evtName, { bubbles: true, cancelable: true }));
        } catch (_) {
          el.dispatchEvent(new Event(evtName, { bubbles: true }));
        }
      }
    }
    function fillBlankSlot(slot, val, doc) {
      const text = String(val ?? "").trim();
      const html = `<p>${escapeHtml(text)}</p>`;
      let wrote = false;
      if (slot.kind === "ueditor") {
        if (slot.editorId) {
          const pageWin = findPageWindowForDoc(doc);
          if (pageWin && pageWin.UE && typeof pageWin.UE.getEditor === "function") {
            try {
              const editor = pageWin.UE.getEditor(slot.editorId);
              if (editor && editor.isReady !== 0 && editor.isReady !== false && typeof editor.setContent === "function") {
                editor.setContent(html);
                if (typeof editor.sync === "function") editor.sync();
                if (typeof editor.fireEvent === "function") editor.fireEvent("contentChange");
                const got = typeof editor.getContentTxt === "function" ? editor.getContentTxt().trim() : text;
                if (got) wrote = true;
              }
            } catch (_) {
            }
          }
        }
        if (slot.editableBody && (!wrote || !(slot.editableBody.textContent || "").trim())) {
          slot.editableBody.innerHTML = html;
          dispatchInputEvents(slot.editableBody);
          wrote = true;
        }
        if (slot.textarea) {
          setNativeValue(slot.textarea, html);
          dispatchInputEvents(slot.textarea);
          wrote = true;
        }
        return wrote;
      }
      if (slot.kind === "contenteditable" && slot.editableBody) {
        slot.editableBody.innerHTML = html;
        dispatchInputEvents(slot.editableBody);
        return true;
      }
      if (slot.input) {
        setNativeValue(slot.input, text);
        dispatchInputEvents(slot.input);
        return true;
      }
      return false;
    }
    function extractQuestions(docs) {
      const questions = [];
      for (const doc of docs) {
        const rawNodes = Array.from(doc.querySelectorAll(".TiMu.newTiMu, .TiMu, .questionLi"));
        const nodes = rawNodes.filter((el) => !rawNodes.some((other) => other !== el && other.contains(el)));
        for (const el of nodes) {
          const typeEl = queryFirst(el, [".newZy_TItle", ".mark_name > .colorShallow", ".colorShallow", ".q-type"]);
          const stemEl = queryFirst(el, [
            ".Zy_TItle .fontLabel",
            ".mark_name .qtContent",
            ".mark_name",
            ".q-stem",
            ".Zy_TItle .clearfix",
            ".Zy_TItle"
          ]) || el;
          const { text: rawStemRaw, hasEncryptedFont: stemEnc } = extractTextWithFontCheck(stemEl, { imgPrefix: "题干图" });
          const rawStem = collapseWhitespace(rawStemRaw);
          const typePrefixText = typeEl ? collapseWhitespace(typeEl.textContent || typeEl.innerText || "") : "";
          const typeAttrText = el.getAttribute("typename") || "";
          const stemWithoutType = typePrefixText && rawStem.startsWith(typePrefixText) ? rawStem.slice(typePrefixText.length).trim() : rawStem;
          const cleanStem = collapseWhitespace(
            stemWithoutType.replace(/^\d+\s*[、.．]\s*/, "").replace(/^【[^】]+】\s*/, "").replace(/^[（(]?\s*(?:单选题|多选题|判断题|填空题|简答题|计算题)(?:[^)）]*)[)）]?\s*/g, "").replace(/^\d+\s*[、.．]\s*/, "")
          );
          let optionNodes = Array.from(
            el.querySelectorAll(
              'ul.Zy_ulTop li[role="radio"], ul.Zy_ulTop li[role="checkbox"], .Zy_ulTop li, .stem_answer .answerBg, ul.options li'
            )
          );
          if (optionNodes.length === 0) {
            optionNodes = Array.from(
              el.querySelectorAll('ul.Zy_ulBottom li, .Zy_ulBottom li, [role="radio"], [role="checkbox"]')
            );
          }
          if (optionNodes.length === 0) {
            const seenOpt = /* @__PURE__ */ new Set();
            for (const inp of Array.from(el.querySelectorAll('input[type="radio"], input[type="checkbox"]'))) {
              const holder = inp.closest("li, label, .answerBg") || inp.parentElement || inp;
              if (!seenOpt.has(holder)) {
                seenOpt.add(holder);
                optionNodes.push(holder);
              }
            }
          }
          let optionsEnc = false;
          let qtypeAttr = el.getAttribute("qtype") || el.querySelector('input[name^="answertype"]')?.value || "";
          const options = optionNodes.map((li, idx) => {
            if (!qtypeAttr && li.getAttribute("qtype") != null) {
              qtypeAttr = li.getAttribute("qtype") || "";
            }
            if (li.getAttribute("role") === "checkbox" || li.classList.contains("before-after-checkbox") || Boolean(li.querySelector(".num_option_dx"))) {
              qtypeAttr = "1";
            }
            const labelEl = queryFirst(li, [".num_option", ".num_option_dx", ".opt-label"]);
            const label = (labelEl ? collapseWhitespace(labelEl.textContent).replace(/[、.．:：]/g, "").toUpperCase() : "") || String.fromCharCode(65 + idx);
            const textNode = queryFirst(li, ["a.after p", "a.after", ".answer_p", ".opt-text", "a", "label"]) || li;
            let { text, hasEncryptedFont } = extractTextWithFontCheck(textNode, { imgPrefix: `选项${label}图` });
            if (hasEncryptedFont) optionsEnc = true;
            text = collapseWhitespace(text).replace(/^[A-Ha-h][、.．:：\s]+/, "").trim();
            if (!text) {
              let aria = collapseWhitespace(li.getAttribute("aria-label") || "");
              if (aria && (li.closest && li.closest(".font-cxsecret, .cxsecret") || isComputedSecretFont(li)) && state.config.enableFontDecode) {
                const entry = ensureDocFontDecodeMap(li.ownerDocument);
                if (entry && entry.matched > 0) {
                  aria = decodeTextWithMap(aria, entry.decodeMap);
                  hasEncryptedFont = false;
                }
              }
              text = aria.replace(/^[A-Ha-h][、.．:：\s]+/, "").trim();
            }
            const input = li.querySelector('input[type="radio"], input[type="checkbox"]');
            if (!text) {
              const valAttr = String(
                input && input.value || li.getAttribute("data") || labelEl && labelEl.getAttribute("data") || ""
              ).toLowerCase();
              if (valAttr === "true" || Boolean(li.querySelector(".ri, .right, .icon-right"))) {
                text = "对";
              } else if (valAttr === "false" || Boolean(li.querySelector(".wr, .wrong, .icon-wrong"))) {
                text = "错";
              }
            }
            return { label, text, el: li, textNode, input };
          });
          const blankSlots = options.length === 0 ? collectBlankSlots(el) : [];
          let type = detectQuestionType(
            `${typeAttrText} ${typePrefixText} ${rawStem}`,
            options.length,
            blankSlots.length > 0,
            qtypeAttr
          );
          if (options.length === 0 && blankSlots.length > 0) {
            type = "blank";
          }
          const isReadOnly = options.length === 0 && blankSlots.length === 0 && Boolean(el.querySelector(".Py_answer, .mark_answer, .myAnswer"));
          const taskPoint = getTaskPointStatus(el);
          questions.push({
            doc,
            el,
            stemEl,
            type,
            question: cleanStem,
            options,
            blankSlots,
            textInputs: blankSlots.map((s) => s.input || s.textarea || s.editableBody).filter(Boolean),
            hasEncryptedFont: stemEnc || optionsEnc,
            isReadOnly,
            taskPoint
          });
        }
      }
      return questions;
    }
    function getActiveAiProfile(modeOverride) {
      const mode = modeOverride && AI_MODES.includes(modeOverride) ? modeOverride : state.config.aiMode;
      const list = state.config.aiProfiles && state.config.aiProfiles[mode] || [];
      const activeId = state.config.activeProfileIds && state.config.activeProfileIds[mode];
      return list.find((p) => p.id === activeId) || list[0] || null;
    }
    function isValidQuestionImg(img) {
      if (!img) return false;
      if (img.closest && img.closest("#cx-assistant-host")) return false;
      const src = img.getAttribute("src") || img.currentSrc || "";
      if (!src) return false;
      if (img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth < 12 && img.naturalHeight < 12) {
        return false;
      }
      return true;
    }
    async function collectQuestionImages(q, runSeq = null) {
      if (!q || !q.el) return [];
      const seen = /* @__PURE__ */ new Set();
      const entries = [];
      const pushFromContainer = (container, prefix) => {
        if (!container) return;
        let idx = 0;
        for (const img of Array.from(container.querySelectorAll("img"))) {
          if (seen.has(img) || !isValidQuestionImg(img)) continue;
          seen.add(img);
          idx++;
          entries.push({ img, label: `${prefix}${idx}` });
        }
      };
      if (q.stemEl && q.stemEl !== q.el) {
        pushFromContainer(q.stemEl, "题干图");
      }
      if (Array.isArray(q.options)) {
        for (const opt of q.options) {
          pushFromContainer(opt.textNode || opt.el, `选项${opt.label}图`);
        }
      }
      pushFromContainer(q.el, "附图");
      const results = [];
      for (const item of entries.slice(0, 16)) {
        if (runSeq !== null && runSeq !== state.quizAbortSeq) {
          throw createAbortError();
        }
        const rawSrc = item.img.currentSrc || item.img.src || item.img.getAttribute("src") || "";
        if (!rawSrc) continue;
        try {
          const dataUrl = await fetchImageAsDataUrl(rawSrc);
          results.push({ label: item.label, url: dataUrl });
        } catch (err) {
          if (err && err.name === "AbortError") throw err;
          log("warn", `题目图片转码失败，改用原始链接：${err.message}`);
          results.push({ label: item.label, url: rawSrc });
        }
      }
      return results;
    }
    async function queryLlmApi(q, options = {}) {
      const mode = options.mode && AI_MODES.includes(options.mode) ? options.mode : state.config.aiMode;
      const profile = options.profile || getActiveAiProfile(mode);
      if (!profile) throw new Error(`「${AI_MODE_LABELS[mode]}」模式下没有可用的 AI 配置`);
      const endpoint = buildChatCompletionsUrl(profile.baseUrl);
      if (!endpoint) throw new Error("未填写 Base URL");
      const isLocal = isLocalLlmUrl(endpoint);
      if (!isLocal && !String(profile.apiKey || "").trim()) {
        throw new Error("未填写 API Key（本地 Ollama 除外）");
      }
      let imageUrls = Array.isArray(options.imageUrls) ? options.imageUrls : [];
      if (mode === "multimodal" && imageUrls.length === 0 && q.el) {
        imageUrls = await collectQuestionImages(q, options.runSeq ?? null);
      }
      const messages = buildLlmMessages(q, mode, imageUrls);
      const headers = { "Content-Type": "application/json" };
      if (String(profile.apiKey || "").trim()) {
        headers.Authorization = `Bearer ${String(profile.apiKey).trim()}`;
      }
      const res = await httpRequest({
        method: "POST",
        url: endpoint,
        headers,
        timeout: 45e3,
        trackAbort: options.trackAbort !== false,
        data: JSON.stringify({
          model: profile.model || "deepseek-chat",
          temperature: 0,
          messages
        })
      });
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const json = JSON.parse(res.text);
      const content = resolvePath(json, "choices.0.message.content");
      const parsed = parseLlmResponse(content);
      if (!parsed) return null;
      return {
        answer: parsed.answer,
        reason: parsed.reason,
        source: "llm",
        mode,
        profileName: profile.name || profile.model || "AI"
      };
    }
    async function queryAnswer(q, runSeq = null) {
      if (!state.config.useLlmApi) return null;
      try {
        const llmRes = await queryLlmApi(q, { runSeq });
        if (llmRes) return llmRes;
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        log("warn", `AI 接口查询失败：${err.message}`);
      }
      return null;
    }
    function markQuestionBadge(q, text, color) {
      if (!q.el || !q.doc) return;
      const existing = q.el.querySelector(".cx-assistant-badge");
      if (existing) existing.remove();
      const badge = q.doc.createElement("div");
      badge.className = "cx-assistant-badge";
      badge.textContent = text;
      badge.style.cssText = `display:inline-block;margin:6px 0 4px;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;color:#fff;background:${color};`;
      q.el.insertBefore(badge, q.el.firstChild);
      q.el.style.outline = `2px solid ${color}`;
      q.el.style.outlineOffset = "4px";
      q.el.style.borderRadius = "6px";
    }
    function isOptionSelected(opt) {
      if (opt.input) return Boolean(opt.input.checked);
      const el = opt.el;
      if (!el) return false;
      if (el.getAttribute("aria-checked") === "true") return true;
      if (el.classList.contains("active") || el.classList.contains("check_answer") || el.classList.contains("check_answer_dx")) {
        return true;
      }
      return Boolean(el.querySelector(".check_answer, .check_answer_dx"));
    }
    function applyAnswerToQuestion(q, result) {
      if (!result || result.answer == null) return false;
      if (q.type === "blank") {
        const slots = Array.isArray(q.blankSlots) && q.blankSlots.length > 0 ? q.blankSlots : (q.textInputs || []).map((el) => ({
          kind: el.tagName === "TEXTAREA" ? "textarea" : "input",
          input: el
        }));
        if (slots.length === 0) {
          log("warn", "填空题未检测到可填输入框 / UEditor 编辑器");
          return false;
        }
        const rawCount = Array.isArray(result.answer) ? result.answer.length : 1;
        const parts = splitBlankAnswers(result.answer, slots.length);
        if (parts.length === 0) return false;
        let filledCount = 0;
        slots.forEach((slot, idx) => {
          const val = parts[idx] !== void 0 ? parts[idx] : parts[parts.length - 1];
          if (fillBlankSlot(slot, val, q.doc)) filledCount++;
        });
        const kindSummary = slots.map((s) => s.kind).join(",");
        if (rawCount > slots.length) {
          log("info", `作答区仅 ${slots.length} 个空（${kindSummary}），已将 AI 返回的 ${rawCount} 段答案合并写入：${parts.join(" | ")}（请核对分隔符）`);
        } else {
          log("info", `填空槽位 ${slots.length} 个（${kindSummary}），已写入 ${filledCount} 个`);
        }
        return filledCount > 0;
      }
      const isMultiple = q.type === "multiple";
      const indices = matchChoiceOptions(q.options, result.answer, isMultiple);
      if (indices.length === 0) return false;
      for (const idx of indices) {
        const opt = q.options[idx];
        if (opt.input) {
          if (!opt.input.checked) {
            opt.input.click();
            opt.input.checked = true;
            opt.input.dispatchEvent(new Event("change", { bubbles: true }));
          }
        } else if (opt.el && !isOptionSelected(opt)) {
          opt.el.click();
        }
      }
      return true;
    }
    function cancellableSleep(ms, runSeq) {
      return new Promise((resolve) => {
        if (runSeq !== state.quizAbortSeq) return resolve(false);
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          if (state.activeSleepAbort === abort) state.activeSleepAbort = null;
          clearTimeout(timer);
          resolve(ok);
        };
        const abort = () => finish(false);
        state.activeSleepAbort = abort;
        const timer = setTimeout(() => finish(true), ms);
      });
    }
    function triggerElementClick(el) {
      if (!el) return;
      const doc = el.ownerDocument;
      const win = doc && doc.defaultView || window;
      try {
        el.scrollIntoView({ block: "center", behavior: "instant" });
      } catch (_) {
      }
      try {
        el.focus();
      } catch (_) {
      }
      el.click();
      if (typeof win.MouseEvent === "function" && el.tagName !== "A" && el.tagName !== "BUTTON") {
        try {
          el.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true, view: win }));
        } catch (_) {
        }
      }
    }
    async function processQuizzes() {
      if (state.quizInFlight) return { total: 0, matched: 0, skipped: 0 };
      state.quizInFlight = true;
      const runSeq = state.quizAbortSeq;
      setStatus("running", state.running ? "运行中 · 答题中" : "答题中...");
      const docs = collectAccessibleDocs();
      await prepareDocsFonts(docs);
      const questions = extractQuestions(docs);
      let matchedCount = 0;
      let skippedCount = 0;
      let aborted = false;
      try {
        if (runSeq !== state.quizAbortSeq) {
          aborted = true;
          return { total: questions.length, matched: 0, skipped: 0, aborted: true };
        }
        if (questions.length === 0) {
          const vqList = findVisibleVideoQuizzes(docs);
          if (vqList.length > 0) {
            log("info", `未检测到章节测验，但检测到 ${vqList.length} 道视频弹题，开始处理...`);
            const vqRes = await handleVideoQuizzes(docs, true);
            return { total: vqRes.total, matched: vqRes.handled, skipped: 0 };
          }
          const discList = extractDiscussions(docs);
          if (discList.length > 0) {
            log("info", `未检测到章节测验，但检测到 ${discList.length} 个课程讨论题，开始生成回复...`);
            const dRes = await processDiscussions(docs, true);
            return { total: dRes.total, matched: dRes.replied, skipped: dRes.skipped };
          }
          const voteList = extractVoteTasks(docs);
          if (voteList.length > 0) {
            log("info", `未检测到章节测验，但检测到 ${voteList.length} 个投票问卷任务，开始自动投票...`);
            const vRes = await processVoteTasks(docs, true);
            return { total: vRes.total, matched: vRes.submitted, skipped: vRes.skipped };
          }
          const linkList = extractLinkTasks(docs);
          if (linkList.length > 0) {
            log("info", `未检测到章节测验，但检测到 ${linkList.length} 个链接任务点，开始打开并返回...`);
            const lRes = await processLinkTasks(docs, true);
            return { total: lRes.total, matched: lRes.handled, skipped: lRes.skipped };
          }
          log("info", "当前页面未检测到题目");
          return { total: 0, matched: 0, skipped: 0 };
        }
        log("info", `检测到 ${questions.length} 道题目，开始查询（可随时点击「暂停」中止）...`);
        for (let i = 0; i < questions.length; i++) {
          if (runSeq !== state.quizAbortSeq) {
            aborted = true;
            break;
          }
          const q = questions[i];
          if (!q.el) continue;
          if (state.answeredQuestions.has(q.el)) {
            skippedCount++;
            continue;
          }
          if (q.isReadOnly) {
            if (!state.warnedQuestions.has(q.el)) {
              state.warnedQuestions.add(q.el);
              log("info", `第 ${i + 1} 题为已交卷/只读展示状态，自动跳过`);
            }
            skippedCount++;
            continue;
          }
          if (q.hasEncryptedFont) {
            if (!state.warnedQuestions.has(q.el)) {
              state.warnedQuestions.add(q.el);
              markQuestionBadge(q, "检测到加密字体未解码，可点「诊断页/字体」排查或切图文模式", "#d97706");
              log("warn", `第 ${i + 1} 题存在未解码加密字体，已跳过自动查题（可点击「诊断页/字体」查看字体类型）`);
            }
            skippedCount++;
            continue;
          }
          const isChoiceType = q.type === "single" || q.type === "multiple" || q.type === "judgment";
          const nonEmptyOpts = q.options.filter((o) => String(o.text || "").trim().length > 0);
          const textOnlyOpts = q.options.filter(
            (o) => String(o.text || "").replace(/\[(?:题干图|选项[A-Ha-h]图|附图)\d+\]/g, "").trim().length > 0
          );
          if (isChoiceType && state.config.aiMode === "text" && nonEmptyOpts.length === 0) {
            markQuestionBadge(q, "选项文本提取为空，已拦截避免乱猜", "#dc2626");
            log("error", `第 ${i + 1} 题 [${q.type}] 选项文本全部为空，已跳过发送给 AI`);
            continue;
          }
          if (isChoiceType && state.config.aiMode === "text" && textOnlyOpts.length === 0) {
            markQuestionBadge(q, "选项均为公式图片，请切换「文字+图片」模式", "#d97706");
            log("warn", `第 ${i + 1} 题 [${q.type}] 选项均为公式图片，当前「纯文字」模式无法识图，请切换到「文字+图片」模式（如 DeepSeek-V4.1-Flash）`);
            skippedCount++;
            continue;
          }
          const optPreview = q.options.map((o) => `${o.label}:${collapseWhitespace(o.text).slice(0, 14)}`).join(" / ");
          log(
            "info",
            `查询第 ${i + 1}/${questions.length} 题 [${q.type}]：${collapseWhitespace(q.question).slice(0, 28)}${optPreview ? ` ｜ ${optPreview}` : ""}`
          );
          let res = null;
          try {
            res = await queryAnswer(q, runSeq);
          } catch (err) {
            if (err && err.name === "AbortError") {
              aborted = true;
              break;
            }
            throw err;
          }
          if (runSeq !== state.quizAbortSeq) {
            aborted = true;
            break;
          }
          if (!res) {
            markQuestionBadge(q, "未命中题库，请人工复核", "#dc2626");
            log("warn", `第 ${i + 1} 题未命中：${q.question.slice(0, 28)}...`);
            continue;
          }
          const applied = applyAnswerToQuestion(q, res);
          if (applied) {
            state.answeredQuestions.add(q.el);
            matchedCount++;
            const srcLabel = `${AI_MODE_LABELS[res.mode] || "AI"}·${res.profileName || "AI"}`;
            markQuestionBadge(q, `已填充 (${srcLabel})`, "#059669");
            const reasonNote = res.reason ? ` ｜ 理由：${res.reason}` : "";
            log(
              "success",
              `第 ${i + 1} 题已填充 [${srcLabel}]：${Array.isArray(res.answer) ? res.answer.join(" / ") : res.answer}${reasonNote}`
            );
          } else {
            markQuestionBadge(q, `查到答案但选项未匹配：${String(res.answer).slice(0, 20)}`, "#d97706");
            log("warn", `第 ${i + 1} 题查到答案但无法匹配选项：${JSON.stringify(res.answer)}`);
          }
          const ok = await cancellableSleep(250, runSeq);
          if (!ok) {
            aborted = true;
            break;
          }
        }
        const writableQuestions = questions.filter((q) => {
          if (q.isReadOnly) return false;
          if (state.config.skipNonTaskPoints && q.taskPoint && q.taskPoint.inCards) {
            if (!q.taskPoint.isJob || q.taskPoint.finished) return false;
          }
          return true;
        });
        const answeredWritableCount = writableQuestions.filter((q) => q.el && state.answeredQuestions.has(q.el)).length;
        if (aborted) {
          log("info", `答题已暂停中止（本次填充 ${matchedCount} 题，已答 ${answeredWritableCount}/${writableQuestions.length}，再次点击「立即答题」可继续剩余题目）`);
        } else if (state.config.autoSubmit && writableQuestions.length > 0 && answeredWritableCount === writableQuestions.length) {
          log("warn", `已开启自动提交（全部 ${answeredWritableCount}/${writableQuestions.length} 题已填充），正在执行提交与二次确认...`);
          const targetDocs = Array.from(new Set(writableQuestions.map((q) => q.doc).filter(Boolean)));
          await tryClickSubmit(targetDocs.length > 0 ? targetDocs : docs, runSeq);
        } else if (questions.length > 0) {
          if (state.config.autoSubmit && writableQuestions.length > 0 && answeredWritableCount < writableQuestions.length) {
            log("warn", `已开启自动提交，但仍有未填充题目（${answeredWritableCount}/${writableQuestions.length}），为防漏题已跳过自动提交，请人工核对`);
          } else {
            log("info", `答题处理完成（本次命中 ${matchedCount}，共 ${answeredWritableCount}/${writableQuestions.length} 题）。默认仅填不交，请核对后手动提交。`);
          }
        }
        return { total: questions.length, matched: matchedCount, skipped: skippedCount, aborted };
      } finally {
        state.quizInFlight = false;
        if (state.status !== "captcha") {
          if (state.running) setStatus("running", "运行中");
          else if (aborted || state.status === "paused") setStatus("paused", "已暂停");
          else setStatus("idle", "待机中");
        }
      }
    }
    function findSubmitConfirmButton(docs) {
      const directSelectors = [
        "#confirmSubWin #popok",
        "#confirmSubWin a.bluebtn",
        "#confirmSubWin .bluebtn",
        "#confirmSubWin .jb_btn",
        "#confirmSubWin a.confirmBtn",
        "#popok",
        ".popDiv a.bluebtn",
        ".popDiv .bluebtn",
        ".popDiv .jb_btn",
        "#submitConfirm a.bluebtn",
        ".submitConfirm a.bluebtn",
        ".maskDiv a.bluebtn",
        ".AlertCon02 a.bluebtn",
        ".layui-layer-btn0",
        ".el-message-box__btns .el-button--primary"
      ];
      for (const doc of docs) {
        for (const sel of directSelectors) {
          const el = doc.querySelector(sel);
          if (el && isElementVisible(el)) {
            const modal = el.closest('.dialog, .maskDiv, .AlertCon02, .cx-dialog, [role="dialog"], .popDiv, #confirmSubWin');
            if (modal && /请输入验证码|安全验证|滑块验证|行为验证/.test(modal.textContent || "")) continue;
            return { el, doc, via: sel };
          }
        }
        const modalSelectors = '#confirmSubWin, .popDiv, .maskDiv, .AlertCon02, .cx-dialog, [role="dialog"], .popUp, .confirmPop, .workTip, .wid440, .popWindow';
        for (const modal of Array.from(doc.querySelectorAll(modalSelectors))) {
          if (!isElementVisible(modal)) continue;
          if (/请输入验证码|安全验证|滑块验证|行为验证/.test(modal.textContent || "")) continue;
          const btns = modal.querySelectorAll('a, button, span[onclick], div[role="button"], input[type="button"]');
          for (const b of Array.from(btns)) {
            if (!isElementVisible(b)) continue;
            const label = b.tagName === "INPUT" ? b.value : b.textContent || "";
            if (isConfirmSubmitText(label)) {
              return { el: b, doc, via: `弹窗按钮「${collapseWhitespace(label)}」` };
            }
          }
        }
      }
      return null;
    }
    async function tryClickSubmit(docs, runSeq = state.quizAbortSeq) {
      const selectors = [
        ".ZY_sub a.btnSubmit",
        'a.Btn_blue_1[onclick*="btnBlueSubmit"]',
        'a[onclick*="btnBlueSubmit"]',
        ".completeBtn",
        'a.jb_btn[onclick*="submit"]',
        ".btnSubmit",
        'a[onclick*="submitWork"]',
        'a[onclick*="form1submit"]',
        'button[type="submit"]'
      ];
      let clickedBtn = null;
      let clickedDoc = null;
      let matchedSel = "";
      for (const doc of docs) {
        for (const sel of selectors) {
          const btn = doc.querySelector(sel);
          if (btn && isElementVisible(btn)) {
            clickedBtn = btn;
            clickedDoc = doc;
            matchedSel = sel;
            break;
          }
        }
        if (clickedBtn) break;
      }
      if (!clickedBtn) {
        log("warn", "未找到可见的提交按钮，请手动点击提交");
        return false;
      }
      triggerElementClick(clickedBtn);
      log("info", `已点击提交按钮（${matchedSel}），正在等待二次确认弹窗...`);
      for (let attempt = 0; attempt < 12; attempt++) {
        const ok = await cancellableSleep(300, runSeq);
        if (!ok) return false;
        const allDocs = collectAccessibleDocs();
        if (detectCaptcha(allDocs)) {
          log("error", "提交时触发了安全验证/验证码弹窗，已暂停等待人工处理");
          pauseAll("触发验证码暂停");
          setStatus("captcha", "需要人工验证", "提交时检测到验证码弹窗，已暂停");
          return false;
        }
        const confirmHit = findSubmitConfirmButton(allDocs);
        if (confirmHit) {
          triggerElementClick(confirmHit.el);
          log("success", `已点击二次确认弹窗「确定」（${confirmHit.via}），等待提交完成`);
          await cancellableSleep(800, runSeq);
          return true;
        }
        if (clickedDoc && (!clickedDoc.contains(clickedBtn) || !isElementVisible(clickedBtn))) {
          log("success", "提交按钮已消失，测验已直接提交");
          return true;
        }
      }
      log("warn", "点击提交后未检测到二次确认弹窗（且提交按钮仍可见），请人工检查页面或点「诊断页/字体」排查");
      return false;
    }
    function findDiscussionExpandBtn(scope) {
      if (!scope) return null;
      const direct = queryFirst(scope, [
        ".hfBtn",
        ".replyBtn",
        ".reply_btn",
        'a[onclick*="showReply"]',
        'a[onclick*="huifu"]',
        'a[onclick*="reply"]'
      ]);
      if (direct && isElementVisible(direct)) return direct;
      const candidates = scope.querySelectorAll('a, button, span[onclick], div[role="button"]');
      for (const el of Array.from(candidates)) {
        if (!isElementVisible(el)) continue;
        const txt = collapseWhitespace(el.textContent);
        if (/^(?:回复(?:\s*[（(]?\d+[)）]?)?|参与讨论|写回复|我要回复|发表回复|回复话题|写评论|我来说两句)$/.test(txt)) {
          return el;
        }
      }
      return null;
    }
    function findDiscussionPublishBtn(scope, excludeEl = null) {
      if (!scope) return null;
      const directSelectors = [
        ".jb_btn.addReply",
        ".addReply",
        'a[onclick*="addReply"]',
        'a[onclick*="submitReply"]',
        'a[onclick*="saveReply"]',
        ".replySubmit",
        ".reply_submit",
        ".btn-submit",
        ".submit-btn",
        ".el-button--primary",
        "a.grenBtn",
        "a.blueBtn",
        ".jb_btn",
        'button[type="submit"]'
      ];
      for (const sel of directSelectors) {
        for (const el of Array.from(scope.querySelectorAll(sel))) {
          if (el === excludeEl || !isElementVisible(el)) continue;
          const txt = collapseWhitespace(el.tagName === "INPUT" ? el.value : el.textContent);
          if (!txt || /发表|发布|发送|提交|回复|确定/.test(txt)) {
            return el;
          }
        }
      }
      const candidates = scope.querySelectorAll('a, button, input[type="button"], span[onclick], div.jb_btn, div[role="button"]');
      for (const el of Array.from(candidates)) {
        if (el === excludeEl || !isElementVisible(el)) continue;
        const txt = collapseWhitespace(el.tagName === "INPUT" ? el.value : el.textContent);
        if (/^(?:发表|发布|发表回复|发送|提交|回复|确定)$/.test(txt)) {
          return el;
        }
      }
      return null;
    }
    function collectDiscussionSlots(scope) {
      if (!scope) return [];
      const priorityTextareas = Array.from(
        scope.querySelectorAll(
          '.textareawrap textarea, textarea.el-textarea__inner, textarea.hfInp, textarea[placeholder*="回复"], textarea[placeholder*="讨论"], textarea[placeholder*="评论"], textarea[placeholder*="说点什么"]'
        )
      ).filter((ta) => !isElementInsideToolbar(ta));
      if (priorityTextareas.length > 0) {
        return priorityTextareas.map((ta) => ({ kind: "textarea", input: ta }));
      }
      return collectBlankSlots(scope).filter((slot) => {
        const target = slot.editableBody || slot.textarea || slot.input;
        if (!target) return false;
        if (slot.kind === "input") {
          const ph = (target.getAttribute("placeholder") || "") + " " + (target.name || "") + " " + (target.id || "");
          if (/search|搜索|查找/i.test(ph)) return false;
        }
        return true;
      });
    }
    function resolveEntryCardUrl(card, doc) {
      const dataAttr = (card.getAttribute("data") || card.getAttribute("data-url") || "").trim();
      if (dataAttr) {
        if (/^https?:\/\//i.test(dataAttr)) return dataAttr;
        if (dataAttr.startsWith("/")) {
          try {
            return new URL(dataAttr, doc && doc.URL || location.href).href;
          } catch (_) {
          }
        }
      }
      const onclick = card.getAttribute("onclick") || "";
      const m = onclick.match(/['"]((?:https?:\/\/|\/)[^'"]+)['"]/i);
      if (m && m[1]) {
        try {
          return new URL(m[1], doc && doc.URL || location.href).href;
        } catch (_) {
        }
      }
      return "";
    }
    function extractDiscussions(docs) {
      const items = [];
      for (const doc of docs || []) {
        const url = doc.URL || "";
        if (/ananas\/modules\/insertbbs\/index\.html/i.test(url)) continue;
        const isDiscussDoc = /groupweb\.chaoxing\.com|bbscircle|topicDiscuss|discuss|topicdetail|grouptopic|\/bbs\b/i.test(url) || Boolean(
          doc.querySelector(
            "#topicMainDiv, .PublicCardBox, .oneDiv, .topic_detail, .topic-content, .topicItem, .textareawrap textarea, textarea.hfInp"
          )
        );
        if (!isDiscussDoc) continue;
        if (doc.querySelector(".TiMu, .questionLi")) continue;
        const entryCards = Array.from(doc.querySelectorAll("#topicMainDiv, .PublicCardBox")).filter(
          (el, _, arr) => !arr.some((other) => other !== el && other.contains(el))
        );
        if (entryCards.length > 0 && collectDiscussionSlots(doc.body || doc).length === 0) {
          for (const card of entryCards) {
            const titleEl = queryFirst(card, [".cardRightTit", ".topicTitle", ".title", "p", "h3"]);
            const question = titleEl ? collapseWhitespace(extractTextWithFontCheck(titleEl).text) : "课程讨论任务";
            const finishedInput = doc.querySelector('#isFinished, input[name="isFinished"]');
            const tp = getTaskPointStatus(card);
            const isFinished = tp.finished || Boolean(finishedInput && String(finishedInput.value || "").toLowerCase() === "true");
            items.push({
              doc,
              el: card,
              stemEl: titleEl || card,
              kind: "entry_card",
              type: "discussion",
              question,
              topicUrl: resolveEntryCardUrl(card, doc),
              isFinished,
              options: [],
              blankSlots: [],
              slots: [],
              expandBtn: null,
              publishBtn: null,
              taskPoint: tp
            });
          }
          continue;
        }
        const rawCards = Array.from(
          doc.querySelectorAll(".oneDiv, .topicItem, .topic_box, .topic_detail, .discuss_item, .topic_main")
        );
        let cards = rawCards.filter((el) => !rawCards.some((other) => other !== el && other.contains(el)));
        if (cards.length === 0 && doc.body) {
          cards = [doc.body];
        }
        for (const card of cards) {
          const titleEl = queryFirst(card, [
            ".topicTitle",
            ".topic_title",
            ".tl_title",
            ".topic_name",
            ".content_title",
            ".topic-title",
            ".cardRightTit",
            ".detail-title",
            "h1",
            "h2",
            "h3",
            ".title"
          ]);
          const descEl = queryFirst(card, [
            ".topic_desc",
            ".topic_content",
            ".detail_content",
            ".detail-content",
            ".topic-desc",
            ".topic-detail",
            ".content",
            ".desc"
          ]);
          const titleText = titleEl ? collapseWhitespace(extractTextWithFontCheck(titleEl).text) : "";
          const descText = descEl && descEl !== titleEl ? collapseWhitespace(extractTextWithFontCheck(descEl).text) : "";
          let question = [titleText, descText].filter(Boolean).join("：");
          if (!question && card !== doc.body) {
            question = collapseWhitespace(extractTextWithFontCheck(card).text).slice(0, 260);
          }
          const slots = collectDiscussionSlots(card);
          const expandBtn = findDiscussionExpandBtn(card);
          const publishBtn = findDiscussionPublishBtn(card, expandBtn);
          if (!question && slots.length === 0) continue;
          if (slots.length === 0 && !expandBtn) continue;
          items.push({
            doc,
            el: card,
            stemEl: titleEl || descEl || card,
            kind: "inline",
            type: "discussion",
            question: question || "请结合本节课程内容发表一条有见解的学习讨论。",
            isFinished: false,
            options: [],
            blankSlots: slots,
            slots,
            expandBtn,
            publishBtn,
            taskPoint: getTaskPointStatus(card)
          });
        }
      }
      return items;
    }
    function readDiscussionTask() {
      try {
        const raw = bridge.getValue(DISCUSSION_TASK_KEY);
        if (!raw) return null;
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      } catch (_) {
        return null;
      }
    }
    function writeDiscussionTask(task) {
      try {
        bridge.setValue(DISCUSSION_TASK_KEY, task ? JSON.stringify(task) : "");
      } catch (_) {
      }
    }
    function isDiscussionDetailPage() {
      if (/studentstudy/i.test(location.pathname)) return false;
      return /groupweb\.chaoxing\.com|topicDiscuss|gettopicdetail|grouptopic|\/bbscircle\//i.test(location.href);
    }
    function reloadCardsIframe() {
      const mainFrame = document.querySelector('iframe#iframe, iframe[src*="knowledge/cards"]');
      if (!mainFrame) return false;
      try {
        if (mainFrame.contentWindow && mainFrame.contentWindow.location) {
          mainFrame.contentWindow.location.reload();
          resetNavTracking();
          return true;
        }
      } catch (_) {
      }
      try {
        const src = mainFrame.getAttribute("src");
        if (src) {
          mainFrame.setAttribute("src", src);
          resetNavTracking();
          return true;
        }
      } catch (_) {
      }
      return false;
    }
    function checkPendingDiscussionReturn() {
      const pending = state.pendingDiscussionTab;
      if (!pending) return false;
      const task = readDiscussionTask();
      if (task && task.id === pending.id) {
        if (task.status === "replied") {
          try {
            if (pending.tabRef && typeof pending.tabRef.close === "function" && !pending.tabRef.closed) {
              pending.tabRef.close();
            }
          } catch (_) {
          }
          writeDiscussionTask(null);
          state.pendingDiscussionTab = null;
          log("success", "讨论详情页已完成自动回复并关闭，正在刷新本节任务点以继续下一部分...");
          reloadCardsIframe();
          return true;
        }
        if (task.status === "need_manual") {
          log("info", "讨论详情页已自动填好回复（未开启「自动提交」），请在新标签页核对发表后返回本页");
          state.pendingDiscussionTab = null;
          return false;
        }
        if (task.status === "failed" || task.status === "cancelled") {
          if (task.status === "failed") {
            log("warn", "讨论详情页自动回复未能完成，请切换至讨论页人工处理或点「诊断页/字体」排查");
          }
          writeDiscussionTask(null);
          state.pendingDiscussionTab = null;
          return false;
        }
      }
      if (Date.now() - pending.openedAt > 9e4) {
        log("warn", "等待讨论详情页自动回复超时（90s），已释放等待状态，请核对讨论标签页");
        state.pendingDiscussionTab = null;
      }
      return false;
    }
    async function maybeRunPendingDiscussionAutoFlow() {
      if (!isDiscussionDetailPage()) return;
      const task = readDiscussionTask();
      if (!isValidPendingDiscussionTask(task)) return;
      const runSeq = state.quizAbortSeq;
      const shouldAutoSubmit = Boolean(task.autoSubmit);
      setStatus("running", "讨论自动回复中...");
      log(
        "info",
        `检测到来自课程页的讨论任务「${collapseWhitespace(task.title || "").slice(0, 26)}」，等待详情页渲染（${shouldAutoSubmit ? "自动发表并返回" : "仅填不发"}）...`
      );
      let readyDocs = null;
      for (let attempt = 0; attempt < 13; attempt++) {
        if (runSeq !== state.quizAbortSeq) return;
        const curTask = readDiscussionTask();
        if (!curTask || curTask.id !== task.id || curTask.status !== "pending") return;
        const docs = collectAccessibleDocs();
        const items = extractDiscussions(docs).filter((it) => it.kind !== "entry_card");
        if (items.length > 0) {
          readyDocs = docs;
          break;
        }
        if (!await cancellableSleep(800, runSeq)) return;
      }
      if (!readyDocs) {
        writeDiscussionTask({ ...task, status: "failed", updatedAt: Date.now() });
        setStatus("idle", "待机中");
        log("warn", "等待 10 秒仍未检测到讨论回复输入框，请点击「诊断页/字体」查看页面结构");
        return;
      }
      const res = await processDiscussions(readyDocs, true, { autoSubmitOverride: shouldAutoSubmit });
      if (runSeq !== state.quizAbortSeq) return;
      if (res.published > 0) {
        writeDiscussionTask({ ...task, status: "replied", updatedAt: Date.now() });
        setStatus("done", "已回复，即将返回");
        log("success", "讨论回复已发表，1.8 秒后自动关闭本页并返回课程页继续下一部分...");
        if (!await cancellableSleep(1800, runSeq)) return;
        bridge.closeSelfTab();
        return;
      }
      if (res.replied > 0 && !shouldAutoSubmit) {
        writeDiscussionTask({ ...task, status: "need_manual", updatedAt: Date.now() });
        setStatus("idle", "已填充待核对");
        log("info", "已自动生成并填入讨论回复；若希望今后全自动发表并返回课程页，请勾选「自动提交」");
        return;
      }
      writeDiscussionTask({ ...task, status: "failed", updatedAt: Date.now() });
      setStatus("idle", "待机中");
    }
    async function processDiscussions(docs, forceRun = false, options = {}) {
      if (state.discussionInFlight) return { total: 0, replied: 0, published: 0, skipped: 0 };
      const allItems = extractDiscussions(docs);
      if (allItems.length === 0) return { total: 0, replied: 0, published: 0, skipped: 0 };
      state.discussionInFlight = true;
      const runSeq = state.quizAbortSeq;
      const effectiveAutoSubmit = typeof options.autoSubmitOverride === "boolean" ? options.autoSubmitOverride : Boolean(state.config.autoSubmit);
      let replied = 0;
      let published = 0;
      let skipped = 0;
      try {
        for (let i = 0; i < allItems.length; i++) {
          if (runSeq !== state.quizAbortSeq) break;
          const item = allItems[i];
          if (state.repliedDiscussions.has(item.el)) {
            skipped++;
            continue;
          }
          if (item.isFinished) {
            state.repliedDiscussions.add(item.el);
            skipped++;
            continue;
          }
          if (!forceRun && state.config.skipNonTaskPoints && item.taskPoint && item.taskPoint.inCards) {
            if (!item.taskPoint.isJob || item.taskPoint.finished) {
              skipped++;
              continue;
            }
          }
          if (item.kind === "entry_card") {
            const cardSig = `${getCurrentSectionKey()}|${item.topicUrl || item.question}`;
            if (state.openedDiscussionCards.has(item.el) || !forceRun && state.openedDiscussionKeys.has(cardSig)) {
              skipped++;
              continue;
            }
            state.openedDiscussionCards.add(item.el);
            state.openedDiscussionKeys.add(cardSig);
            state.repliedDiscussions.add(item.el);
            const taskId = `disc-${Date.now()}`;
            writeDiscussionTask({
              id: taskId,
              title: item.question,
              status: "pending",
              autoSubmit: effectiveAutoSubmit,
              createdAt: Date.now(),
              updatedAt: Date.now()
            });
            let tabRef = null;
            if (item.topicUrl) {
              tabRef = bridge.openInTab(item.topicUrl, true);
            } else {
              triggerElementClick(item.el);
            }
            state.pendingDiscussionTab = {
              id: taskId,
              tabRef,
              openedAt: Date.now(),
              sectionKey: getCurrentSectionKey()
            };
            markQuestionBadge(
              item,
              effectiveAutoSubmit ? "已打开讨论页（自动回复发表后将自动返回继续）" : "已打开讨论页（自动填充回复，勾选「自动提交」可全自动返回）",
              "#0284c7"
            );
            log(
              "success",
              `已打开讨论详情页「${collapseWhitespace(item.question).slice(0, 26)}」：新标签页将自动生成回复${effectiveAutoSubmit ? "并自动发表返回继续下一部分" : "（未勾选自动提交，需人工点击发表）"}`
            );
            replied++;
            continue;
          }
          let slots = item.slots;
          let usedExpandBtn = null;
          if (slots.length === 0 && item.expandBtn && isElementVisible(item.expandBtn)) {
            usedExpandBtn = item.expandBtn;
            triggerElementClick(item.expandBtn);
            if (!await cancellableSleep(400, runSeq)) break;
            slots = collectDiscussionSlots(item.el);
            if (slots.length === 0 && item.doc && item.doc.body) {
              slots = collectDiscussionSlots(item.doc.body);
            }
          }
          if (slots.length === 0) {
            log("warn", `讨论题 #${i + 1} 未检测到可填写的回复输入框，请人工回复或点「诊断页/字体」排查`);
            skipped++;
            continue;
          }
          log("info", `正在为讨论题 #${i + 1} 生成 AI 回复：${collapseWhitespace(item.question).slice(0, 32)}...`);
          let res = null;
          try {
            res = await queryAnswer(item, runSeq);
          } catch (err) {
            if (err && err.name === "AbortError") break;
            throw err;
          }
          if (runSeq !== state.quizAbortSeq) break;
          if (!res || !res.answer) {
            log("warn", `讨论题 #${i + 1} AI 生成回复失败，请检查 AI 配置或人工回复`);
            continue;
          }
          const replyText = collapseWhitespace(Array.isArray(res.answer) ? res.answer.join(" ") : String(res.answer));
          if (!replyText) continue;
          const wrote = fillBlankSlot(slots[0], replyText, item.doc);
          if (!wrote) {
            log("warn", `讨论题 #${i + 1} 回复内容写入失败`);
            continue;
          }
          state.repliedDiscussions.add(item.el);
          replied++;
          const srcLabel = `${AI_MODE_LABELS[res.mode] || "AI"}·${res.profileName || "AI"}`;
          if (effectiveAutoSubmit) {
            if (!await cancellableSleep(350, runSeq)) break;
            const pubBtn = findDiscussionPublishBtn(item.el, usedExpandBtn) || (item.doc && item.doc.body ? findDiscussionPublishBtn(item.doc.body, usedExpandBtn) : null) || item.publishBtn;
            if (pubBtn && isElementVisible(pubBtn)) {
              triggerElementClick(pubBtn);
              if (!await cancellableSleep(900, runSeq)) break;
              if (detectCaptcha(collectAccessibleDocs())) {
                log("error", "讨论发表时触发安全验证/验证码弹窗，已暂停等待人工处理");
                pauseAll("触发验证码暂停");
                setStatus("captcha", "需要人工验证", "讨论提交时检测到验证码弹窗，已暂停");
                break;
              }
              published++;
              markQuestionBadge(item, `已自动发表讨论回复 (${srcLabel})`, "#059669");
              log("success", `讨论题 #${i + 1} 已自动发表 [${srcLabel}]：${replyText.slice(0, 40)}...`);
            } else {
              markQuestionBadge(item, `已填充回复，未找到发表按钮 (${srcLabel})`, "#d97706");
              log("warn", `讨论题 #${i + 1} 已填入回复，但未找到可见的发表按钮，请手动点击回复`);
            }
          } else {
            markQuestionBadge(item, `已生成讨论回复 (${srcLabel}，默认仅填不发)`, "#059669");
            log("success", `讨论题 #${i + 1} 已生成并填入回复 [${srcLabel}]（默认仅填不发）：${replyText.slice(0, 45)}...`);
          }
        }
        return { total: allItems.length, replied, published, skipped };
      } finally {
        state.discussionInFlight = false;
      }
    }
    function parseIframeDataJson(frame) {
      if (!frame || typeof frame.getAttribute !== "function") return {};
      const raw = frame.getAttribute("data");
      if (!raw || !raw.trim()) return {};
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (_) {
        return {};
      }
    }
    function resolveSafeHttpUrl(rawUrl, baseUrl) {
      const raw = String(rawUrl || "").trim();
      if (!raw || /^(?:#|javascript:|mailto:|tel:)/i.test(raw)) return "";
      try {
        const resolved = new URL(raw, baseUrl || location.href).href;
        if (!/^https?:\/\//i.test(resolved)) return "";
        if (/passport2\.chaoxing\.com|\/exam\/|reVersionTest|captcha|validate/i.test(resolved)) return "";
        return resolved;
      } catch (_) {
        return "";
      }
    }
    function getEnclosingAttachElement(el) {
      let cur = el;
      let depth = 0;
      while (cur && depth < 5) {
        const attach = cur.closest ? cur.closest(".ans-attach-ct") : null;
        if (attach) return attach;
        const win = cur.ownerDocument && cur.ownerDocument.defaultView;
        if (!win || win === window.top) break;
        try {
          cur = win.frameElement;
        } catch (_) {
          break;
        }
        depth++;
      }
      return null;
    }
    function extractLinkTasks(docs) {
      const items = [];
      const seenEls = /* @__PURE__ */ new Set();
      const coveredAttaches = /* @__PURE__ */ new Set();
      const isOutlinkTrackingUrl = (u) => /chaoxing\.com\/(?:course-ans|mooc-ans)\/outlink|\/outlink\/re/i.test(u);
      const pushItem = (doc, el, anchor, rawUrl, title, tp, attachEl) => {
        if (attachEl && coveredAttaches.has(attachEl)) return;
        if (seenEls.has(el)) return;
        const base = doc && doc.URL || location.href;
        const url = resolveSafeHttpUrl(rawUrl, base);
        const hasOnclick = Boolean(
          anchor && (anchor.getAttribute("onclick") || /^javascript:/i.test(anchor.getAttribute("href") || ""))
        );
        if (!url && !hasOnclick && !(anchor && anchor.id === "hyperlink")) return;
        seenEls.add(el);
        if (attachEl) coveredAttaches.add(attachEl);
        const cleanTitle = collapseWhitespace(title) || url.slice(0, 48) || "链接任务点";
        const attachKey = attachEl ? attachEl.querySelector("iframe")?.getAttribute("src") || cleanTitle : url || cleanTitle;
        const sig = `${getCurrentSectionKey()}|link|${attachKey}`;
        items.push({
          doc,
          el,
          anchor,
          url,
          title: cleanTitle,
          sig,
          taskPoint: tp,
          isTrackingUrl: isOutlinkTrackingUrl(url)
        });
      };
      for (const doc of docs || []) {
        const docUrl = doc.URL || "";
        if (!isLinkTaskUrlOrType(docUrl)) continue;
        const frameEl = doc.defaultView && doc.defaultView.frameElement;
        const attachEl = getEnclosingAttachElement(frameEl || doc.documentElement);
        const directHyperlink = doc.querySelector("a#hyperlink");
        const anchors = directHyperlink ? [directHyperlink, ...Array.from(doc.querySelectorAll('a[href], a[onclick], [role="link"]')).filter((el) => el !== directHyperlink)] : Array.from(doc.querySelectorAll('a[href], a[onclick], [role="link"]'));
        let matched = false;
        for (const a of anchors) {
          if (!isElementVisible(a)) continue;
          const href = a.getAttribute("href") || a.getAttribute("data-href") || a.getAttribute("data-url") || "";
          const txt = collapseWhitespace(a.textContent || a.getAttribute("title") || "");
          const resolved = resolveSafeHttpUrl(href, docUrl);
          if (resolved || a.getAttribute("onclick") || a.id === "hyperlink") {
            pushItem(doc, a, a, resolved || href, txt || "点击访问链接", getTaskPointStatus(a), attachEl);
            matched = true;
            break;
          }
        }
        if (!matched && frameEl) {
          const data = parseIframeDataJson(frameEl);
          const dataUrl = data.url || data.link || data.href || "";
          if (dataUrl) {
            pushItem(doc, doc.body || frameEl, null, dataUrl, data.title || data.name || "链接任务点", getTaskPointStatus(frameEl), attachEl);
          }
        }
      }
      for (const doc of docs || []) {
        const docUrl = doc.URL || "";
        if (isLinkTaskUrlOrType(docUrl)) continue;
        if (!/knowledge\/cards/i.test(docUrl) && !doc.querySelector(".ans-attach-ct")) continue;
        const attaches = Array.from(doc.querySelectorAll(".ans-attach-ct"));
        for (const attach of attaches) {
          if (coveredAttaches.has(attach)) continue;
          const frame = attach.querySelector("iframe");
          if (!frame) continue;
          const src = frame.getAttribute("src") || "";
          const data = parseIframeDataJson(frame);
          const dataType = data.type || data.module || "";
          if (!isLinkTaskUrlOrType(src, dataType)) continue;
          const tp = getTaskPointStatus(attach);
          let pickedFromChild = false;
          try {
            const idoc = frame.contentDocument;
            if (idoc) {
              const a = idoc.querySelector("a#hyperlink") || idoc.querySelector("a[href], a[onclick]");
              if (a) {
                pushItem(
                  idoc,
                  attach,
                  a,
                  a.getAttribute("href") || a.getAttribute("data-href") || a.getAttribute("data-url") || "",
                  collapseWhitespace(a.textContent || data.title || data.name || "链接任务点"),
                  tp,
                  attach
                );
                pickedFromChild = true;
              }
            }
          } catch (_) {
          }
          if (!pickedFromChild) {
            const dataUrl = data.url || data.link || data.href || "";
            if (dataUrl) {
              pushItem(doc, attach, null, dataUrl, data.title || data.name || "链接任务点", tp, attach);
            }
          }
        }
      }
      items.sort((a, b) => Number(b.isTrackingUrl) - Number(a.isTrackingUrl));
      return items;
    }
    async function processLinkTasks(docs, forceRun = false) {
      if (state.linkInFlight || state.pendingLinkTab) return { total: 0, handled: 0, skipped: 0 };
      const allItems = extractLinkTasks(docs);
      if (allItems.length === 0) return { total: 0, handled: 0, skipped: 0 };
      state.linkInFlight = true;
      const runSeq = state.quizAbortSeq;
      let handled = 0;
      let skipped = 0;
      try {
        for (const item of allItems) {
          if (runSeq !== state.quizAbortSeq) break;
          if (state.handledLinkEls.has(item.el) || !forceRun && state.handledLinkKeys.has(item.sig)) {
            skipped++;
            continue;
          }
          if (!forceRun && state.config.skipNonTaskPoints && item.taskPoint.inCards) {
            if (!item.taskPoint.isJob || item.taskPoint.finished) {
              skipped++;
              continue;
            }
          }
          if (item.taskPoint.inCards && item.taskPoint.finished) {
            state.handledLinkEls.add(item.el);
            state.handledLinkKeys.add(item.sig);
            skipped++;
            continue;
          }
          state.handledLinkEls.add(item.el);
          state.handledLinkKeys.add(item.sig);
          if (item.url) {
            const kindTag = item.isTrackingUrl ? "追踪跳转链接" : "外链";
            if (item.anchor && typeof bridge.armCloseChildTab === "function") {
              const armed = await bridge.armCloseChildTab(3500);
              if (armed) {
                if (item.anchor.tagName === "A" && item.anchor.getAttribute("target") !== "_blank") {
                  item.anchor.setAttribute("target", "_blank");
                }
                triggerElementClick(item.anchor);
                log("info", `检测到链接任务点[${kindTag}]「${item.title.slice(0, 28)}」，已真实点击触发并将在 3.5 秒后自动关闭返回...`);
                markQuestionBadge({ el: item.el, doc: item.doc }, "已真实点击链接任务，即将自动返回", "#0284c7");
                const closeTimer2 = setTimeout(() => {
                  const pending = state.pendingLinkTab;
                  if (!pending || pending.key !== item.sig) return;
                  state.pendingLinkTab = null;
                  log("success", `链接任务「${item.title.slice(0, 24)}」已自动返回，正在刷新任务点状态...`);
                  reloadCardsIframe();
                }, 4200);
                state.pendingLinkTab = {
                  tabRef: null,
                  closeTimer: closeTimer2,
                  openedAt: Date.now(),
                  key: item.sig
                };
                handled++;
                break;
              }
            }
            if (item.anchor) {
              try {
                const swallow = (e) => e.preventDefault();
                item.anchor.addEventListener("click", swallow, { once: true });
                item.anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
              } catch (_) {
              }
            }
            if (item.isTrackingUrl) {
              httpRequest({
                method: "GET",
                url: item.url,
                headers: { Referer: item.doc && item.doc.URL || location.href },
                timeout: 8e3,
                trackAbort: false
              }).catch(() => {
              });
            }
            const tabRef = bridge.openInTab(item.url, true);
            log("info", `检测到链接任务点[${kindTag}]「${item.title.slice(0, 28)}」，已打开并在 3.5 秒后自动返回...`);
            markQuestionBadge({ el: item.el, doc: item.doc }, "已打开链接任务，即将自动返回", "#0284c7");
            const closeTimer = setTimeout(() => {
              const pending = state.pendingLinkTab;
              if (!pending || pending.key !== item.sig) return;
              try {
                if (pending.tabRef && typeof pending.tabRef.close === "function" && !pending.tabRef.closed) {
                  pending.tabRef.close();
                }
              } catch (_) {
              }
              state.pendingLinkTab = null;
              log("success", `链接任务「${item.title.slice(0, 24)}」已自动关闭并返回，正在刷新任务点状态...`);
              reloadCardsIframe();
            }, 3500);
            state.pendingLinkTab = {
              tabRef,
              closeTimer,
              openedAt: Date.now(),
              key: item.sig
            };
            handled++;
            break;
          }
          if (item.anchor) {
            triggerElementClick(item.anchor);
            markQuestionBadge({ el: item.el, doc: item.doc }, "已触发链接任务点击", "#059669");
            log("success", `已触发链接任务点击「${item.title.slice(0, 28)}」`);
            handled++;
            if (!await cancellableSleep(1500, runSeq)) break;
            reloadCardsIframe();
          }
        }
        return { total: allItems.length, handled, skipped };
      } finally {
        state.linkInFlight = false;
      }
    }
    function findVoteOptionGroups(root) {
      const groupSelectors = [
        ".vote-item",
        ".voteItem",
        ".question-item",
        ".topic-item",
        ".survey-item",
        ".questionnaire-item",
        ".q-item",
        ".TiMu",
        "fieldset",
        "ul.vote-list",
        "ul.options",
        ".option-list"
      ];
      let rawGroups = [];
      for (const sel of groupSelectors) {
        for (const el of Array.from(root.querySelectorAll(sel))) {
          rawGroups.push(el);
        }
      }
      const hasOptionsIn = (container) => container.querySelectorAll(
        'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], .vote-opt, .ans-vote-opt, .option-item, .choice-item, .opt-item, li'
      ).length > 0;
      const deduped = rawGroups.filter(
        (el) => hasOptionsIn(el) && !rawGroups.some((other) => other !== el && el.contains(other) && hasOptionsIn(other))
      );
      return deduped.length > 0 ? deduped : [root];
    }
    function extractVoteGroupOptions(group) {
      const options = [];
      const seen = /* @__PURE__ */ new Set();
      const nativeInputs = Array.from(
        group.querySelectorAll('input[type="radio"], input[type="checkbox"]')
      );
      if (nativeInputs.length > 0) {
        for (const inp of nativeInputs) {
          if (seen.has(inp)) continue;
          seen.add(inp);
          const holder = inp.closest("label, li, .vote-opt, .option-item, .choice-item, .opt-item, div") || inp;
          options.push({
            el: holder,
            input: inp,
            selected: Boolean(inp.checked),
            label: collapseWhitespace(holder.textContent || inp.value || "")
          });
        }
        return options;
      }
      const customNodes = Array.from(
        group.querySelectorAll(
          '[role="radio"], [role="checkbox"], .vote-opt, .ans-vote-opt, .option-item, .choice-item, .opt-item, ul li'
        )
      );
      for (const node of customNodes) {
        if (!isElementVisible(node) || seen.has(node)) continue;
        const txt = collapseWhitespace(node.textContent || "");
        if (!txt || isVoteSubmitText(txt) || txt.length > 160) continue;
        seen.add(node);
        const selected = node.getAttribute("aria-checked") === "true" || node.classList.contains("active") || node.classList.contains("selected") || node.classList.contains("checked") || node.classList.contains("check_answer");
        options.push({ el: node, input: null, selected, label: txt });
      }
      return options;
    }
    function findVoteSubmitButton(scope) {
      const directSelectors = [
        ".vote-submit",
        ".btn-vote",
        ".submit-vote",
        "#submitVote",
        "#voteSubmit",
        'button[type="submit"]',
        'input[type="submit"]',
        ".btnSubmit",
        ".submit-btn",
        ".btn-submit",
        ".jb_btn",
        ".bluebtn",
        ".el-button--primary"
      ];
      for (const sel of directSelectors) {
        for (const el of Array.from(scope.querySelectorAll(sel))) {
          if (!isElementVisible(el)) continue;
          const txt = el.tagName === "INPUT" ? el.value : el.textContent || "";
          if (!txt.trim() || isVoteSubmitText(txt)) {
            return el;
          }
        }
      }
      const candidates = scope.querySelectorAll('a, button, input[type="button"], span[onclick], div[role="button"]');
      for (const el of Array.from(candidates)) {
        if (!isElementVisible(el)) continue;
        const txt = el.tagName === "INPUT" ? el.value : el.textContent || "";
        if (isVoteSubmitText(txt)) return el;
      }
      return null;
    }
    function readVoteTask() {
      try {
        const raw = bridge.getValue(VOTE_TASK_KEY);
        if (!raw) return null;
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      } catch (_) {
        return null;
      }
    }
    function writeVoteTask(task) {
      try {
        bridge.setValue(VOTE_TASK_KEY, task ? JSON.stringify(task) : "");
      } catch (_) {
      }
    }
    function isVoteDetailPage() {
      if (/studentstudy|knowledge\/cards|ananas\/modules\/zt\/vote\/index-pc/i.test(location.href)) return false;
      return /mobilelearn\.chaoxing\.com|\/vote\b|\/survey\b|\/questionnaire\b|wenjuan|toupiao|pptvote|widget\/vote/i.test(location.href);
    }
    function checkPendingVoteReturn() {
      const pending = state.pendingVoteTab;
      if (!pending) return false;
      const task = readVoteTask();
      if (task && task.id === pending.id) {
        if (task.status === "submitted") {
          try {
            if (pending.tabRef && typeof pending.tabRef.close === "function" && !pending.tabRef.closed) {
              pending.tabRef.close();
            }
          } catch (_) {
          }
          writeVoteTask(null);
          state.pendingVoteTab = null;
          log("success", "投票问卷详情页已完成自动投票并关闭，正在刷新本节任务点以继续...");
          reloadCardsIframe();
          return true;
        }
        if (task.status === "failed" || task.status === "cancelled") {
          if (task.status === "failed") {
            log("warn", "投票问卷详情页未识别到选项/提交按钮，请切换至投票页人工处理或点「诊断页/字体」排查");
          }
          writeVoteTask(null);
          state.pendingVoteTab = null;
          return false;
        }
      }
      if (Date.now() - pending.openedAt > 9e4) {
        log("warn", "等待投票问卷详情页完成超时（90s），已释放等待状态，请核对投票标签页");
        state.pendingVoteTab = null;
      }
      return false;
    }
    async function maybeRunPendingVoteAutoFlow() {
      if (!isVoteDetailPage()) return;
      const task = readVoteTask();
      if (!task || typeof task !== "object") return;
      const ageMs = Date.now() - (Number(task.createdAt) || 0);
      if (ageMs < 0 || ageMs > 18e4) return;
      if (task.status === "submitting") {
        writeVoteTask({ ...task, status: "submitted", updatedAt: Date.now() });
        setStatus("done", "已投票，即将返回");
        log("success", "检测到投票提交后页面已跳转/刷新，1.2 秒后自动关闭并返回课程页...");
        await cancellableSleep(1200, state.quizAbortSeq);
        bridge.closeSelfTab();
        return;
      }
      if (!isValidPendingDiscussionTask(task)) return;
      const runSeq = state.quizAbortSeq;
      setStatus("running", "投票问卷处理中...");
      log("info", `检测到来自课程页的投票问卷任务「${collapseWhitespace(task.title || "").slice(0, 26)}」，等待页面渲染...`);
      let readyDocs = null;
      for (let attempt = 0; attempt < 13; attempt++) {
        if (runSeq !== state.quizAbortSeq) return;
        const curTask = readVoteTask();
        if (!curTask || curTask.id !== task.id || curTask.status !== "pending") return;
        const docs = collectAccessibleDocs();
        const items = extractVoteTasks(docs).filter((it) => it.kind !== "entry_card");
        if (items.length > 0) {
          readyDocs = docs;
          break;
        }
        const bodyTxt = document.body && (document.body.innerText || document.body.textContent) || "";
        if (isVoteSubmittedPageText(bodyTxt) && attempt >= 1) {
          writeVoteTask({ ...task, status: "submitted", updatedAt: Date.now() });
          setStatus("done", "已投票，即将返回");
          log("success", "检测到投票结果/已提交状态，1.2 秒后自动关闭本页并返回课程页...");
          if (!await cancellableSleep(1200, runSeq)) return;
          bridge.closeSelfTab();
          return;
        }
        if (!await cancellableSleep(800, runSeq)) return;
      }
      if (!readyDocs) {
        writeVoteTask({ ...task, status: "failed", updatedAt: Date.now() });
        setStatus("idle", "待机中");
        const sampleNodes = Array.from(document.querySelectorAll("div, ul, li, label, button, input")).filter((el) => Boolean(`${el.id || ""} ${(el.className || "").toString()}`.trim()) || el.tagName === "INPUT").slice(0, 14).map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.className ? `.${el.className.toString().trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`).join(", ");
        log("warn", `等待 10 秒仍未检测到投票选项/提交按钮（可点「诊断页/字体」排查）。节点=[${sampleNodes || "无"}]`);
        return;
      }
      const res = await processVoteTasks(readyDocs, true);
      if (runSeq !== state.quizAbortSeq) return;
      const latestBodyTxt = document.body && (document.body.innerText || document.body.textContent) || "";
      if (res.submitted > 0 || isVoteSubmittedPageText(latestBodyTxt)) {
        writeVoteTask({ ...task, status: "submitted", updatedAt: Date.now() });
        setStatus("done", "已投票，即将返回");
        log("success", "投票问卷已提交完成，1.2 秒后自动关闭本页并返回课程页...");
        if (!await cancellableSleep(1200, runSeq)) return;
        bridge.closeSelfTab();
        return;
      }
      writeVoteTask({ ...task, status: "failed", updatedAt: Date.now() });
      setStatus("idle", "待机中");
    }
    function extractVoteTasks(docs) {
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const doc of docs || []) {
        const url = doc.URL || "";
        if (/\/api\/work|\/work\/|\/exam\/|reVersionTest/i.test(url)) continue;
        const isVoteDoc = isVoteTaskUrlOrType(url);
        const frameEl = doc.defaultView && doc.defaultView.frameElement;
        const frameData = frameEl ? parseIframeDataJson(frameEl) : {};
        const isVoteFrame = Boolean(
          frameEl && isVoteTaskUrlOrType(frameEl.getAttribute("src") || "", frameData.type || frameData.module || "")
        );
        const entryCard = doc.querySelector("#render, #cover.ans-cmp-iconVote, .ans-cmp-iconVote");
        const hasInlineInputs = Boolean(
          doc.querySelector('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], .vote-opt, .ans-vote-opt')
        );
        if ((isVoteDoc || isVoteFrame) && entryCard && !hasInlineInputs) {
          const cardEl = doc.querySelector("#render") || entryCard.closest("div") || entryCard;
          if (!seen.has(cardEl)) {
            seen.add(cardEl);
            const titleEl = queryFirst(doc, ["#title", ".vote-title", ".title", "h1", "h2", "h3"]);
            const descEl = queryFirst(doc, ["#describe", ".describe", ".desc"]);
            const title = collapseWhitespace(titleEl ? titleEl.textContent : "") || collapseWhitespace(descEl ? descEl.textContent : "") || collapseWhitespace(frameData.title || frameData.name || "") || "投票问卷任务点";
            const tp = getTaskPointStatus(cardEl);
            const rawVoteUrl = cardEl.getAttribute("data-url") || cardEl.getAttribute("data-href") || frameData.url || frameData.href || "";
            const voteUrl = resolveSafeHttpUrl(rawVoteUrl, url);
            const sig = `${getCurrentSectionKey()}|vote_entry|${title.slice(0, 40)}`;
            items.push({
              doc,
              el: cardEl,
              kind: "entry_card",
              title,
              voteUrl,
              groups: [],
              optionCount: 0,
              submitBtn: null,
              sig,
              taskPoint: tp
            });
          }
          continue;
        }
        const containerSel = '.voteContainer, .vote-wrap, .ans-vote, .voteBox, #voteForm, form[action*="vote" i], form[action*="survey" i], form[action*="questionnaire" i], .questionnaire-wrap, .survey-wrap';
        let roots = Array.from(doc.querySelectorAll(containerSel));
        if (roots.length === 0 && (isVoteDoc || isVoteFrame) && doc.body) {
          roots = [doc.body];
        }
        roots = roots.filter((el) => !roots.some((other) => other !== el && other.contains(el)));
        for (const root of roots) {
          if (seen.has(root)) continue;
          if (root.querySelector("#topicMainDiv, .PublicCardBox, .TiMu.newTiMu")) continue;
          const groups = findVoteOptionGroups(root);
          const optionCount = groups.reduce((sum, g) => sum + extractVoteGroupOptions(g).length, 0);
          const submitBtn = findVoteSubmitButton(root) || (doc.body ? findVoteSubmitButton(doc.body) : null);
          if (optionCount === 0 && !submitBtn) continue;
          seen.add(root);
          const titleEl = queryFirst(root, ["#title", ".vote-title", ".title", "h1", "h2", "h3", "p"]);
          const title = collapseWhitespace(titleEl ? titleEl.textContent : "") || "投票问卷任务点";
          const tp = getTaskPointStatus(root);
          const sig = `${getCurrentSectionKey()}|vote|${title.slice(0, 40)}|${optionCount}`;
          items.push({ doc, el: root, kind: "inline", title, groups, optionCount, submitBtn, sig, taskPoint: tp });
        }
      }
      return items;
    }
    async function processVoteTasks(docs, forceRun = false) {
      if (state.voteInFlight) return { total: 0, submitted: 0, skipped: 0 };
      const allItems = extractVoteTasks(docs);
      if (allItems.length === 0) return { total: 0, submitted: 0, skipped: 0 };
      state.voteInFlight = true;
      const runSeq = state.quizAbortSeq;
      let submitted = 0;
      let skipped = 0;
      try {
        for (const item of allItems) {
          if (runSeq !== state.quizAbortSeq) break;
          if (state.handledVoteEls.has(item.el) || !forceRun && state.handledVoteKeys.has(item.sig)) {
            skipped++;
            continue;
          }
          if (!forceRun && state.config.skipNonTaskPoints && item.taskPoint.inCards) {
            if (!item.taskPoint.isJob || item.taskPoint.finished) {
              skipped++;
              continue;
            }
          }
          if (item.taskPoint.inCards && item.taskPoint.finished) {
            state.handledVoteEls.add(item.el);
            state.handledVoteKeys.add(item.sig);
            skipped++;
            continue;
          }
          if (item.kind === "entry_card") {
            state.handledVoteEls.add(item.el);
            state.handledVoteKeys.add(item.sig);
            const taskId = `vote-${Date.now()}`;
            writeVoteTask({
              id: taskId,
              title: item.title,
              status: "pending",
              createdAt: Date.now(),
              updatedAt: Date.now()
            });
            let tabRef = null;
            if (item.voteUrl) {
              tabRef = bridge.openInTab(item.voteUrl, true);
            } else {
              triggerElementClick(item.el);
            }
            state.pendingVoteTab = {
              id: taskId,
              tabRef,
              openedAt: Date.now(),
              sectionKey: getCurrentSectionKey()
            };
            markQuestionBadge({ el: item.el, doc: item.doc }, "已打开投票问卷页（自动投票后返回）", "#0284c7");
            log("success", `已打开投票问卷入口「${item.title.slice(0, 26)}」：新标签页将自动选择并提交后返回`);
            submitted++;
            continue;
          }
          let selectedAny = false;
          let pickedLabels = [];
          for (const group of item.groups) {
            const opts = extractVoteGroupOptions(group);
            if (opts.length === 0) continue;
            if (opts.some((o) => o.selected)) {
              selectedAny = true;
              continue;
            }
            const choice = opts[0];
            if (choice.input) {
              if (!choice.input.checked) {
                choice.input.click();
                choice.input.checked = true;
                choice.input.dispatchEvent(new Event("change", { bubbles: true }));
              }
            } else {
              triggerElementClick(choice.el);
            }
            pickedLabels.push(collapseWhitespace(choice.label).slice(0, 14) || "选项1");
            selectedAny = true;
          }
          if (!selectedAny) {
            log("warn", `投票问卷「${item.title.slice(0, 24)}」未检测到可选选项，请人工处理或点「诊断页/字体」排查`);
            skipped++;
            continue;
          }
          if (!await cancellableSleep(300, runSeq)) break;
          const pubBtn = (item.submitBtn && isElementVisible(item.submitBtn) ? item.submitBtn : null) || findVoteSubmitButton(item.el) || (item.doc && item.doc.body ? findVoteSubmitButton(item.doc.body) : null);
          if (!pubBtn) {
            if (!await cancellableSleep(600, runSeq)) break;
            const afterTxt = (item.doc && item.doc.body ? item.doc.body.innerText || item.doc.body.textContent : "") || "";
            if (isVoteSubmittedPageText(afterTxt)) {
              state.handledVoteEls.add(item.el);
              state.handledVoteKeys.add(item.sig);
              submitted++;
              log("success", `投票问卷「${item.title.slice(0, 24)}」选中选项后已自动提交完成`);
              reloadCardsIframe();
              continue;
            }
            markQuestionBadge({ el: item.el, doc: item.doc }, `已选投票项(${pickedLabels.join("/")})，未找到提交按钮`, "#d97706");
            log("warn", `投票问卷已选中选项（${pickedLabels.join(" / ")}），但未找到提交按钮，请手动点击提交`);
            state.handledVoteEls.add(item.el);
            state.handledVoteKeys.add(item.sig);
            skipped++;
            continue;
          }
          if (isVoteDetailPage()) {
            const curVoteTask = readVoteTask();
            if (curVoteTask && curVoteTask.status === "pending") {
              writeVoteTask({ ...curVoteTask, status: "submitting", updatedAt: Date.now() });
            }
          }
          triggerElementClick(pubBtn);
          if (!await cancellableSleep(650, runSeq)) break;
          if (detectCaptcha(collectAccessibleDocs())) {
            log("error", "投票提交时触发安全验证/验证码弹窗，已暂停等待人工处理");
            pauseAll("触发验证码暂停");
            setStatus("captcha", "需要人工验证", "投票提交时检测到验证码弹窗，已暂停");
            break;
          }
          const confirmHit = findSubmitConfirmButton(collectAccessibleDocs());
          if (confirmHit) {
            triggerElementClick(confirmHit.el);
            await cancellableSleep(500, runSeq);
          }
          state.handledVoteEls.add(item.el);
          state.handledVoteKeys.add(item.sig);
          submitted++;
          markQuestionBadge({ el: item.el, doc: item.doc }, "已自动投票提交", "#059669");
          log("success", `投票问卷「${item.title.slice(0, 24)}」已自动选择（${pickedLabels.join(" / ") || "已选"}）并提交`);
          await cancellableSleep(600, runSeq);
          reloadCardsIframe();
        }
        return { total: allItems.length, submitted, skipped };
      } finally {
        state.voteInFlight = false;
      }
    }
    async function diagnosePage() {
      const docs = collectAccessibleDocs();
      await prepareDocsFonts(docs);
      const report = {
        path: `${location.hostname}${location.pathname}`,
        docsCount: docs.length,
        questions: [],
        fonts: [],
        secretClassCount: 0,
        secretComputedCount: 0,
        mathNodesCount: 0,
        formulaImgsCount: 0,
        refTableLoaded: Boolean(loadCachedFontRefMap()),
        refTableEntries: countFontRefEntries(loadCachedFontRefMap())
      };
      for (let i = 0; i < docs.length; i++) {
        const doc = docs[i];
        const b64 = extractCxSecretFontBase64(doc);
        if (b64) {
          const info = state.docFontInfo.get(doc);
          const dec = ensureDocFontDecodeMap(doc, false);
          report.fonts.push({
            docIndex: i,
            format: info ? info.format : "unknown",
            base64Length: b64.length,
            stats: info && info.parsed ? info.parsed.stats : null,
            error: info ? info.error : null,
            matched: dec ? `${dec.matched}/${dec.total}` : "未加载映射表或失败",
            missedSamples: dec && dec.missedSamples ? dec.missedSamples.slice(0, 3) : []
          });
        }
        report.secretClassCount += doc.querySelectorAll(".font-cxsecret, .cxsecret").length;
        report.mathNodesCount += doc.querySelectorAll('.katex, mjx-container, .MathJax, script[type^="math/tex"]').length;
        const sampleNodes = doc.querySelectorAll(".TiMu, .questionLi, .mark_name, .answer_p");
        const win = doc.defaultView || window;
        for (const node of Array.from(sampleNodes).slice(0, 30)) {
          try {
            const ff = win.getComputedStyle(node).fontFamily || "";
            if (/cxsecret/i.test(ff)) report.secretComputedCount++;
          } catch (_) {
          }
        }
      }
      const qList = extractQuestions(docs);
      report.formulaImgsCount = qList.reduce((sum, q) => sum + (q.el ? q.el.querySelectorAll("img").length : 0), 0);
      report.questions = qList.slice(0, 3).map((q, idx) => ({
        index: idx + 1,
        type: q.type,
        hasEncryptedFont: q.hasEncryptedFont,
        isReadOnly: q.isReadOnly,
        stemPreview: collapseWhitespace(q.question).slice(0, 36),
        optCount: q.options.length,
        optPreview: q.options.slice(0, 4).map((o) => `${o.label}:${collapseWhitespace(o.text).slice(0, 12)}`).join(" / "),
        imgCount: q.el ? q.el.querySelectorAll("img").length : 0
      }));
      const cardsInfo = analyzeCardsTaskPoints(docs);
      const vqCount = findVisibleVideoQuizzes(docs).length;
      const discList = extractDiscussions(docs);
      const linkList = extractLinkTasks(docs);
      const voteList = extractVoteTasks(docs);
      log(
        "info",
        `[页面诊断] 路径=${report.path} | 文档数=${report.docsCount} | 任务点=${cardsInfo.jobFinished}/${cardsInfo.jobTotal}(附件${cardsInfo.totalAttachments},章节完成=${cardsInfo.chapterCompleted}) | 题目=${qList.length} | 视频弹题=${vqCount} | 讨论=${discList.length} | 链接=${linkList.length} | 投票=${voteList.length} | 公式图=${report.formulaImgsCount} | MathJax/KaTeX=${report.mathNodesCount} | 加密类=${report.secretClassCount} | 计算样式加密=${report.secretComputedCount}`
      );
      for (const doc of docs) {
        for (const v of Array.from(doc.querySelectorAll("video")).slice(0, 2)) {
          const vp = readVideoPolicy(v);
          log(
            "info",
            `[视频策略诊断] 拖拽=${vp.allowSeek === false ? "禁止" : "允许"} | 倍速=${vp.allowSpeed === false ? "禁止" : vp.allowSpeed === true ? "允许" : "未知"} | 要求=${vp.requiredPercent !== null ? `≥${vp.requiredPercent}%` : "未知"} | 条件文案=${vp.rawCondition ? vp.rawCondition.slice(0, 50) : "无"}`
          );
        }
      }
      for (let li = 0; li < Math.min(2, linkList.length); li++) {
        const l = linkList[li];
        log("info", `[链接样本#${li + 1}] 任务点=${l.taskPoint.isJob}(完成=${l.taskPoint.finished}) 追踪=${l.isTrackingUrl} url=${l.url ? l.url.slice(0, 52) : "onclick"} 标题=${l.title.slice(0, 28)}`);
      }
      const cardsDocForDiag = (docs || []).find((d) => /knowledge\/cards/i.test(d.URL || "") || Boolean(d.querySelector(".ans-attach-ct")));
      if (cardsDocForDiag) {
        const attaches = Array.from(cardsDocForDiag.querySelectorAll(".ans-attach-ct"));
        attaches.slice(0, 8).forEach((attach, idx) => {
          const info = inspectAttachTaskPoint(attach);
          const modSrc = info.innerFrame ? (info.innerFrame.getAttribute("src") || "").split("?")[0].split("/").slice(-2).join("/") : "none";
          log(
            "info",
            `[任务点明细#${idx + 1}] 模块=${modSrc} | 判定=${info.isJob}(完成=${info.finished},${info.reason}) | 图标可见=${info.iconVisible} 标签="${info.iconLabel.slice(0, 14)}" | jobid=${info.hasStrictJobId} _jobid=${info.hasUnderscoreJobId}`
          );
        });
      }
      for (let vi = 0; vi < Math.min(2, voteList.length); vi++) {
        const vt = voteList[vi];
        log("info", `[投票样本#${vi + 1}] 类型=${vt.kind} 任务点=${vt.taskPoint.isJob}(完成=${vt.taskPoint.finished}) 选项数=${vt.optionCount} 提交钮=${Boolean(vt.submitBtn)} 标题=${vt.title.slice(0, 28)}`);
      }
      if (report.fonts.length === 0) {
        log(
          "info",
          `[字体诊断] 未检测到内联加密字体（映射表：${report.refTableLoaded ? `已加载 ${report.refTableEntries} 字` : "未加载"}）`
        );
      } else {
        for (const f of report.fonts) {
          const st = f.stats || {};
          const missStr = f.missedSamples.length ? ` | 未命中示例=${f.missedSamples.map((m) => `${m.code}->${m.bestChar}(${m.bestIoU})`).join(", ")}` : "";
          log(
            f.error ? "warn" : "info",
            `[字体诊断] doc#${f.docIndex} 格式=${String(f.format).toUpperCase()} 字体=${st.fontFamily || "未知"} 版本=${st.fontVersion || "未知"} upm=${st.unitsPerEm || "?"} 命中=${f.matched}${f.error ? ` 错误=${f.error}` : ""}${missStr}`
          );
        }
      }
      for (const q of report.questions) {
        const roTag = q.isReadOnly ? " [已交卷只读]" : "";
        log(
          "info",
          `[题目样本#${q.index}] [${q.type}]${roTag} 选项=${q.optCount} 图=${q.imgCount} 加密未解=${q.hasEncryptedFont} 题干=${q.stemPreview}${q.optPreview ? ` ｜ ${q.optPreview}` : ""}`
        );
      }
      for (let di = 0; di < Math.min(2, discList.length); di++) {
        const d = discList[di];
        log(
          "info",
          `[讨论样本#${di + 1}] 类型=${d.kind || "inline"} 任务点=${d.taskPoint.isJob}(完成=${d.taskPoint.finished || d.isFinished}) 输入框=${d.slots.length} 展开钮=${Boolean(d.expandBtn)} 发布钮=${Boolean(d.publishBtn)} 话题=${collapseWhitespace(d.question).slice(0, 36)}`
        );
      }
      const sanitizeUrlPath = (raw) => {
        try {
          const u = new URL(raw, location.href);
          return `${u.hostname}${u.pathname}`;
        } catch (_) {
          return String(raw || "").split("?")[0].slice(0, 60);
        }
      };
      const frameSummaries = [];
      for (let i = 0; i < docs.length; i++) {
        const d = docs[i];
        const p = sanitizeUrlPath(d.URL || "");
        const taCount = d.querySelectorAll("textarea").length;
        const ceCount = d.querySelectorAll('[contenteditable="true"], [contenteditable=""]').length;
        const btnCount = d.querySelectorAll("a, button").length;
        if (p && p !== "about:blank") {
          frameSummaries.push(`#${i}:${p}(ta=${taCount},ce=${ceCount})`);
        }
        for (const fr of Array.from(d.querySelectorAll("iframe, frame"))) {
          try {
            void (fr.contentDocument && fr.contentDocument.body);
          } catch (_) {
            const srcPath = sanitizeUrlPath(fr.getAttribute("src") || "");
            log("warn", `[跨域iframe] 父doc#${i} -> #${fr.id || "-"} .${fr.className || "-"} src=${srcPath}`);
          }
        }
        if (/bbscircle|insertbbs|topicDiscuss|discuss|topic|\/bbs\b|vote|survey|questionnaire|wenjuan|toupiao|hyperlink|readlink|insertlink/i.test(p) || cardsInfo.jobUnfinished > 0 && qList.length === 0 && i > 0 && (taCount > 0 || ceCount > 0 || btnCount > 0) && !/knowledge\/cards|video|pdf/i.test(p)) {
          const inputs = Array.from(d.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]')).slice(0, 4).map((el) => `${el.tagName.toLowerCase()}#${el.id || "-"}.${(el.className || "").toString().trim().replace(/\s+/g, ".")}[ph=${(el.getAttribute("placeholder") || "").slice(0, 10)}]`).join("; ");
          const btns = Array.from(d.querySelectorAll('a, button, input[type="button"], span[onclick]')).filter((el) => isElementVisible(el)).map((el) => {
            const txt = collapseWhitespace(el.tagName === "INPUT" ? el.value : el.textContent).slice(0, 10);
            const oc = (el.getAttribute("onclick") || "").split("(")[0].trim();
            return `${el.tagName.toLowerCase()}#${el.id || "-"}.${(el.className || "").toString().trim().split(/\s+/).slice(0, 2).join(".")}[${txt}${oc ? `|${oc}` : ""}]`;
          }).filter((s) => !s.includes("[]")).slice(0, 6).join("; ");
          log("info", `[结构诊断 doc#${i}] ${p} | 输入=${inputs || "无"} | 可见按钮=${btns || "无"}`);
        }
        if (isVoteTaskUrlOrType(p) && voteList.length === 0) {
          const subFrames = Array.from(d.querySelectorAll("iframe, frame")).map((fr) => `${fr.id || "-"}->${sanitizeUrlPath(fr.getAttribute("src") || "")}`).join(", ");
          const nodes = Array.from(d.querySelectorAll("div, ul, li, label, p, span, a, button, input")).filter((el) => {
            const idOrCls = `${el.id || ""} ${(el.className || "").toString()}`;
            return Boolean(idOrCls.trim()) || el.tagName === "INPUT";
          }).slice(0, 12).map((el) => {
            const cls = (el.className || "").toString().trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
            const extra = el.tagName === "INPUT" ? `[type=${el.getAttribute("type") || ""}]` : "";
            return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}${extra}`;
          }).join(", ");
          const htmlLen = d.documentElement ? d.documentElement.outerHTML.length : 0;
          log("info", `[投票骨架 doc#${i}] ready=${d.readyState} htmlLen=${htmlLen} subFrames=[${subFrames || "无"}] | 节点=[${nodes || "无"}]`);
        }
      }
      if (frameSummaries.length > 0) {
        log("info", `[文档路径] ${frameSummaries.join(" | ")}`);
      }
      return report;
    }
    function resetNavTracking() {
      state.crossOriginWarned = false;
      state.pdfCrossOriginWarned = false;
      state.lastNavAt = Date.now();
      state.noJobStableCount = 0;
      state.manualSubmitNotifiedKey = "";
    }
    function extractCatalogItemTitle(el) {
      const nameEl = queryFirst(el, [".posCatalog_name", ".catalog_name", "a", "span"]);
      if (nameEl) {
        const titleAttr = collapseWhitespace(nameEl.getAttribute("title") || "");
        if (titleAttr) return titleAttr;
        const clone = nameEl.cloneNode(true);
        clone.querySelectorAll(".icon_Completed, .jobUnfinishCount, .orangeNew, .catalog_points_yi, .roundpointStudent, .prevTips").forEach((n) => n.remove());
        const cleaned = collapseWhitespace(clone.textContent);
        if (cleaned) return cleaned;
      }
      const ownClone = el.cloneNode(true);
      ownClone.querySelectorAll(".icon_Completed, .jobUnfinishCount, .orangeNew, .catalog_points_yi, .roundpointStudent, .prevTips, .posCatalog_sbar").forEach((n) => n.remove());
      return collapseWhitespace(ownClone.textContent);
    }
    function collectChapterCatalog() {
      let nodes = Array.from(document.querySelectorAll(".posCatalog_select:not(.firstLayer)"));
      if (nodes.length === 0) {
        nodes = Array.from(document.querySelectorAll(".ncells h4 a, .chapter_item .catalog_title"));
      }
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      nodes.forEach((node, idx) => {
        if (seen.has(node)) return;
        seen.add(node);
        const clickTarget = queryFirst(node, [".posCatalog_name", "a"]) || node;
        const title = extractCatalogItemTitle(node);
        if (!title) return;
        const active = node.classList.contains("posCatalog_active") || node.classList.contains("currents") || Boolean(node.closest(".currents")) || Boolean(node.querySelector(".currents"));
        const hasCompletedIcon = Boolean(
          node.querySelector(".icon_Completed, .roundpointStudent.blue, .catalog_points_er")
        );
        const countEl = queryFirst(node, [".jobUnfinishCount", ".catalog_points_yi .orangeNew", ".orangeNew"]);
        let unfinishedCount = null;
        if (countEl) {
          const num = parseInt(collapseWhitespace(countEl.textContent), 10);
          if (Number.isFinite(num)) unfinishedCount = num;
        }
        const hasUnfinishedBadge = Boolean(
          node.querySelector(".roundpointStudent.orange01, .orangeNew, .jobUnfinishCount, .catalog_points_yi")
        );
        const { status, statusLabel } = classifyChapterCatalogStatus({
          hasCompletedIcon,
          unfinishedCount,
          hasUnfinishedBadge
        });
        items.push({
          id: node.id || node.getAttribute("data-id") || `catalog-${idx}`,
          title,
          status,
          statusLabel,
          active,
          unfinishedCount,
          el: node,
          clickTarget
        });
      });
      state.catalogItems = items;
      return items;
    }
    function jumpToCatalogItem(item) {
      const target = item.clickTarget || item.el;
      if (!target) return false;
      if (state.nextCountdownTimer) {
        clearTimeout(state.nextCountdownTimer);
        state.nextCountdownTimer = null;
      }
      try {
        target.scrollIntoView({ block: "center", behavior: "instant" });
      } catch (_) {
      }
      target.click();
      resetNavTracking();
      log("success", `已跳转至章节：${item.title}`);
      setTimeout(() => {
        if (uiRefs && uiRefs.renderCatalog) uiRefs.renderCatalog();
      }, 350);
      return true;
    }
    function clickNextTabIfAvailable() {
      const tabs = Array.from(document.querySelectorAll('div.prev_list ul.prev_ul li[id^="dct"]'));
      if (tabs.length <= 1) return false;
      const activeIdx = tabs.findIndex((li) => li.classList.contains("active"));
      if (activeIdx >= 0 && activeIdx + 1 < tabs.length) {
        tabs[activeIdx + 1].click();
        resetNavTracking();
        log("success", `已切换至同章节下一个子标签（#${tabs[activeIdx + 1].id}）`);
        return true;
      }
      return false;
    }
    function clickNextChapter(preferTab = true) {
      if (preferTab && clickNextTabIfAvailable()) return true;
      const selectors = [
        "#prevNextFocusNext",
        ".prev_title.prev_title_next",
        ".nextChapter",
        ".orientationright",
        ".jb_btn.jb_btn_92.fr.fs14.nextChapter"
      ];
      for (const sel of selectors) {
        const btn = document.querySelector(sel);
        if (btn && isElementVisible(btn)) {
          btn.click();
          resetNavTracking();
          log("success", "已点击「下一节」");
          setTimeout(() => {
            if (uiRefs && uiRefs.renderCatalog) uiRefs.renderCatalog();
          }, 350);
          return true;
        }
      }
      const current = document.querySelector(".posCatalog_select.posCatalog_active, .currents");
      if (current) {
        const all = Array.from(document.querySelectorAll(".posCatalog_select:not(.firstLayer), .ncells h4 a"));
        const idx = all.indexOf(current);
        if (idx >= 0 && idx + 1 < all.length) {
          const target = all[idx + 1].querySelector(".posCatalog_name") || all[idx + 1];
          target.click();
          resetNavTracking();
          log("success", "已通过目录切换至下一节");
          setTimeout(() => {
            if (uiRefs && uiRefs.renderCatalog) uiRefs.renderCatalog();
          }, 350);
          return true;
        }
      }
      log("warn", "未找到可用的「下一节」按钮（可能已到达最后一节）");
      return false;
    }
    async function runTick(manual = false) {
      if (state.tickBusy) return;
      if (!state.running && !manual) return;
      state.tickBusy = true;
      try {
        const docs = collectAccessibleDocs();
        if (detectCaptcha(docs)) {
          state.running = false;
          stopLoop();
          setStatus("captcha", "需要人工验证", "检测到验证码/安全验证弹窗，已暂停");
          if (!state.captchaNotified) {
            state.captchaNotified = true;
            log("error", "检测到验证码或安全验证，已自动暂停！请手动完成后再点击启动。");
            notifyUser("学习通助手已暂停", "检测到验证码或安全验证，请手动处理后再继续。");
          }
          return;
        }
        state.captchaNotified = false;
        if (state.pendingDiscussionTab) {
          const returned = checkPendingDiscussionReturn();
          if (returned) return;
        }
        if (state.pendingVoteTab) {
          const returned = checkPendingVoteReturn();
          if (returned) return;
        }
        const sectionKey = getCurrentSectionKey();
        if (sectionKey !== state.lastSectionKey) {
          state.lastSectionKey = sectionKey;
          state.noJobStableCount = 0;
          state.manualSubmitNotifiedKey = "";
          state.activeVideoEl = null;
          if (state.nextCountdownTimer) {
            clearTimeout(state.nextCountdownTimer);
            state.nextCountdownTimer = null;
          }
          if (uiRefs && uiRefs.renderCatalog) uiRefs.renderCatalog();
        } else if (manual && uiRefs && uiRefs.renderCatalog) {
          uiRefs.renderCatalog();
        }
        const cardsInfo = analyzeCardsTaskPoints(docs);
        const vqStat = await handleVideoQuizzes(docs);
        const vid = handleVideos(docs);
        const docStat = await handleDocs(docs);
        await prepareDocsFonts(docs);
        const qList = extractQuestions(docs);
        const activeQList = qList.filter((q) => {
          if (q.isReadOnly) return false;
          if (state.config.skipNonTaskPoints && q.taskPoint && q.taskPoint.inCards) {
            if (!q.taskPoint.isJob || q.taskPoint.finished) return false;
          }
          return true;
        });
        const pendingQ = activeQList.filter((q) => q.el && !state.answeredQuestions.has(q.el) && !state.warnedQuestions.has(q.el));
        const encryptedPendingQ = activeQList.filter((q) => q.hasEncryptedFont && q.el && !state.answeredQuestions.has(q.el));
        const discList = extractDiscussions(docs);
        const activeDiscList = discList.filter((d) => {
          if (state.config.skipNonTaskPoints && d.taskPoint && d.taskPoint.inCards) {
            if (!d.taskPoint.isJob || d.taskPoint.finished) return false;
          }
          return true;
        });
        const pendingDisc = activeDiscList.filter((d) => !state.repliedDiscussions.has(d.el));
        const linkList = extractLinkTasks(docs);
        const activeLinkList = linkList.filter((l) => {
          if (state.config.skipNonTaskPoints && l.taskPoint.inCards) {
            if (!l.taskPoint.isJob || l.taskPoint.finished) return false;
          }
          return true;
        });
        const pendingLinks = activeLinkList.filter(
          (l) => !state.handledLinkEls.has(l.el) && !state.handledLinkKeys.has(l.sig)
        );
        const voteList = extractVoteTasks(docs);
        const activeVoteList = voteList.filter((v) => {
          if (state.config.skipNonTaskPoints && v.taskPoint.inCards) {
            if (!v.taskPoint.isJob || v.taskPoint.finished) return false;
          }
          return true;
        });
        const pendingVotes = activeVoteList.filter(
          (v) => !state.handledVoteEls.has(v.el) && !state.handledVoteKeys.has(v.sig)
        );
        const encSuffix = encryptedPendingQ.length > 0 ? ` (含混淆${encryptedPendingQ.length})` : "";
        const jobPart = cardsInfo.inCardsMode ? cardsInfo.jobTotal === 0 ? "任务点 0/0(无)" : `任务点 ${cardsInfo.jobFinished}/${cardsInfo.jobTotal}` : "";
        const summary = [
          jobPart,
          `视频 ${vid.total - vid.unfinished}/${vid.total}${vqStat.total > 0 ? `(弹题${vqStat.total})` : ""}`,
          `文档 ${docStat.total - docStat.unfinished}/${docStat.total}`,
          `题目 ${activeQList.length - pendingQ.length - encryptedPendingQ.length}/${activeQList.length}${encSuffix}`,
          activeDiscList.length > 0 ? `讨论 ${activeDiscList.length - pendingDisc.length}/${activeDiscList.length}` : "",
          activeLinkList.length > 0 ? `链接 ${activeLinkList.length - pendingLinks.length}/${activeLinkList.length}` : "",
          activeVoteList.length > 0 ? `投票 ${activeVoteList.length - pendingVotes.length}/${activeVoteList.length}` : ""
        ].filter(Boolean).join(" | ");
        setStatus(state.running ? "running" : "idle", state.running ? "运行中" : "待机中", summary);
        if (state.config.autoQuiz && pendingQ.length > 0 && !state.quizInFlight) {
          await processQuizzes();
        }
        if (state.config.autoQuiz && pendingDisc.length > 0 && !state.discussionInFlight) {
          await processDiscussions(docs, false);
        }
        if (pendingLinks.length > 0 && !state.linkInFlight && !state.pendingLinkTab) {
          await processLinkTasks(docs, false);
        }
        if (pendingVotes.length > 0 && !state.voteInFlight) {
          await processVoteTasks(docs, false);
        }
        if (state.running && state.config.autoNext) {
          const navCoolingDown = Date.now() - state.lastNavAt < 2200;
          const decision = evaluateSectionTaskState({
            canNavigate: isCourseStudyNavigationAvailable(),
            cardsReady: cardsInfo.cardsReady && !navCoolingDown,
            inCardsMode: cardsInfo.inCardsMode,
            skipNonTaskPoints: Boolean(state.config.skipNonTaskPoints),
            jobTotal: cardsInfo.jobTotal,
            jobFinished: cardsInfo.jobFinished,
            jobUnfinished: cardsInfo.jobUnfinished,
            videoTotal: vid.total,
            videoUnfinished: vid.unfinished,
            docTotal: docStat.total,
            docUnfinished: docStat.unfinished,
            quizTotal: activeQList.length + activeDiscList.length,
            quizPending: pendingQ.length + pendingDisc.length,
            quizEncryptedUnresolved: encryptedPendingQ.length,
            linkTotal: activeLinkList.length,
            linkPending: pendingLinks.length + (state.pendingLinkTab ? 1 : 0),
            voteTotal: activeVoteList.length,
            votePending: pendingVotes.length + (state.pendingVoteTab ? 1 : 0),
            autoSubmit: Boolean(state.config.autoSubmit),
            chapterCompleted: cardsInfo.chapterCompleted
          });
          if (decision.action === "skip_no_job" || decision.action === "next_completed") {
            state.noJobStableCount = decision.action === "skip_no_job" ? state.noJobStableCount + 1 : 2;
            if (state.noJobStableCount >= 2 && !state.nextCountdownTimer) {
              const baseSec = Math.max(2, Number(state.config.nextDelaySec) || 4);
              const delaySec = decision.action === "skip_no_job" ? Math.min(2, baseSec) : baseSec;
              const targetHint = decision.preferTab ? "下一标签/下一节" : "下一节（本节已全部完成）";
              log("info", `${decision.reason}，${delaySec} 秒后自动切换至${targetHint}`);
              state.nextCountdownTimer = setTimeout(() => {
                state.nextCountdownTimer = null;
                if (!state.running) return;
                const moved = clickNextChapter(decision.preferTab);
                if (!moved) {
                  state.running = false;
                  if (state.timer) {
                    clearInterval(state.timer);
                    state.timer = null;
                  }
                  setStatus("done", "已到达最后一节");
                  log("success", "所有可切换章节已处理完毕，助手已自动停止");
                }
              }, delaySec * 1e3);
            }
          } else {
            state.noJobStableCount = 0;
            if (decision.action === "wait_manual_submit" && state.manualSubmitNotifiedKey !== sectionKey) {
              state.manualSubmitNotifiedKey = sectionKey;
              log("warn", decision.reason);
            }
          }
        }
      } finally {
        state.tickBusy = false;
      }
    }
    function startLoop() {
      if (state.timer) return;
      state.running = true;
      setStatus("running", "运行中");
      log("success", "助手已启动（建议保持标签页可见，避免浏览器后台降频暂停）");
      runTick();
      state.timer = setInterval(() => runTick(), 2500);
    }
    function pauseAll(reason) {
      const hadActivity = state.running || state.quizInFlight || state.videoQuizInFlight || state.discussionInFlight || state.linkInFlight || state.voteInFlight || Boolean(state.pendingLinkTab) || Boolean(state.nextCountdownTimer) || state.activeRequests.size > 0;
      const wasQuizInFlight = state.quizInFlight || state.videoQuizInFlight || state.discussionInFlight || state.linkInFlight || state.voteInFlight;
      const wasRunning = state.running;
      state.running = false;
      state.activeVideoEl = null;
      state.quizAbortSeq++;
      if (state.pendingLinkTab) {
        if (state.pendingLinkTab.closeTimer) {
          clearTimeout(state.pendingLinkTab.closeTimer);
        }
        state.pendingLinkTab = null;
      }
      if (state.pendingVoteTab) {
        const curTask = readVoteTask();
        if (curTask && curTask.id === state.pendingVoteTab.id && curTask.status === "pending") {
          writeVoteTask({ ...curTask, status: "cancelled", updatedAt: Date.now() });
        }
        state.pendingVoteTab = null;
      }
      if (state.pendingDiscussionTab) {
        const curTask = readDiscussionTask();
        if (curTask && curTask.id === state.pendingDiscussionTab.id && curTask.status === "pending") {
          writeDiscussionTask({ ...curTask, status: "cancelled", updatedAt: Date.now() });
        }
        state.pendingDiscussionTab = null;
      }
      if (state.timer) {
        clearInterval(state.timer);
        state.timer = null;
      }
      if (state.nextCountdownTimer) {
        clearTimeout(state.nextCountdownTimer);
        state.nextCountdownTimer = null;
      }
      if (typeof state.activeSleepAbort === "function") {
        try {
          state.activeSleepAbort();
        } catch (_) {
        }
        state.activeSleepAbort = null;
      }
      for (const cancel of Array.from(state.activeRequests)) {
        try {
          cancel();
        } catch (_) {
        }
      }
      state.activeRequests.clear();
      if (wasRunning) {
        try {
          for (const doc of collectAccessibleDocs()) {
            for (const v of Array.from(doc.querySelectorAll("video"))) {
              if (!v.paused) v.pause();
            }
          }
        } catch (_) {
        }
      }
      if (state.status !== "captcha") {
        setStatus("paused", "已暂停");
        if (hadActivity) {
          const extra = wasQuizInFlight ? "（已中止正在进行的答题任务）" : "";
          log("info", `${reason || "助手已暂停"}${extra}`);
        } else {
          log("info", "当前已处于暂停状态");
        }
      }
    }
    function stopLoop() {
      pauseAll("助手已暂停");
    }
    window.CXAssistant = {
      version: APP_VERSION,
      target: bridge.target,
      registerFontDecoder(fn) {
        if (typeof fn === "function") {
          state.fontDecoder = fn;
          state.warnedQuestions = /* @__PURE__ */ new WeakSet();
          log("success", "已注册自定义字体解码器，可点击「立即答题」重新解析");
        }
      },
      setFontRefMap(refMap) {
        if (refMap && typeof refMap === "object" && !Array.isArray(refMap)) {
          saveCachedFontRefMap(refMap);
          log("success", `已载入自定义字形映射表（${countFontRefEntries(refMap)} 条），可点击「立即答题」重试`);
          if (uiRefs && uiRefs.renderFontStatus) uiRefs.renderFontStatus();
        }
      },
      async inspectFont(targetDoc) {
        const docs = targetDoc ? [targetDoc] : collectAccessibleDocs();
        for (const doc of docs) {
          const info = await prepareDocFontInfo(doc);
          if (info) {
            return {
              found: true,
              format: info.format,
              base64Length: info.base64Length,
              error: info.error,
              ...info.parsed ? info.parsed.stats : {}
            };
          }
        }
        return { found: false };
      },
      diagnose: () => diagnosePage(),
      pause: () => pauseAll("手动调用暂停"),
      getCatalog: () => collectChapterCatalog().map(({ el, clickTarget, ...rest }) => rest),
      getConfig: () => Object.assign({}, state.config),
      runQuizNow: () => processQuizzes(),
      scanNow: () => runTick(true)
    };
    function createPanel() {
      const host = document.createElement("div");
      host.id = "cx-assistant-host";
      host.style.cssText = "position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;";
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
      @keyframes cx-mascot-float {
        0%, 100% { transform: translateY(0px) rotate(-1deg); }
        50% { transform: translateY(-4px) rotate(1deg); }
      }
      .panel { position: fixed; right: 18px; bottom: 18px; width: 356px; border-radius: 14px; box-shadow: 0 20px 48px rgba(4, 6, 20, 0.56); font-size: 12px; color: #e2e8f0; overflow: visible; transition: border-radius 0.2s ease, box-shadow 0.2s ease; }
      .panel-clip { position: relative; border-radius: inherit; overflow: hidden; border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(15, 23, 42, 0.94); backdrop-filter: blur(14px); }
      .panel-bg { position: absolute; inset: 0; background-size: cover; background-position: center 14%; background-repeat: no-repeat; opacity: 0; pointer-events: none; z-index: 0; transition: opacity 0.25s ease; transform: translateZ(0); }
      .panel-scrim { position: absolute; inset: 0; pointer-events: none; z-index: 0; opacity: 0; transition: opacity 0.25s ease; }
      .panel-fg { position: relative; z-index: 1; }
      .mascot-sticker { position: absolute; top: -64px; right: 44px; width: 82px; height: 82px; object-fit: contain; pointer-events: none; z-index: 6; display: none; filter: brightness(0.96) drop-shadow(0 5px 10px rgba(14, 17, 42, 0.34)) drop-shadow(0 0 8px rgba(167, 139, 250, 0.22)); animation: cx-mascot-float 4.2s ease-in-out infinite; }
      @media (prefers-reduced-motion: reduce) { .mascot-sticker { animation: none; } }
      .panel.theme-gemini { border-radius: 18px; box-shadow: 0 24px 60px rgba(7, 9, 28, 0.68), 0 0 0 1px rgba(167, 139, 250, 0.24); color: rgba(241, 245, 249, var(--cx-text-alpha, 0.86)); }
      .panel.theme-gemini .panel-clip { border-color: rgba(167, 139, 250, 0.3); background: rgba(13, 17, 36, 0.92); backdrop-filter: blur(12px); }
      .panel.theme-gemini .panel-bg { opacity: 0.78; background-position: center 14%; }
      .panel.theme-gemini .panel-scrim { opacity: 1; background: linear-gradient(180deg, rgba(14, 18, 42, 0.72) 0%, rgba(15, 19, 42, 0.2) 30%, rgba(13, 16, 36, 0.36) 66%, rgba(10, 13, 28, 0.74) 100%); }
      .panel.theme-gemini .mascot-sticker { display: block; }
      .pill { position: fixed; right: 18px; bottom: 18px; display: none; align-items: center; gap: 7px; padding: 7px 14px 7px 9px; background: rgba(15, 23, 42, 0.94); color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 999px; cursor: pointer; box-shadow: 0 10px 25px rgba(0,0,0,0.38); font-size: 12px; font-weight: 600; user-select: none; }
      .pill.theme-gemini { background: linear-gradient(135deg, rgba(20, 24, 52, 0.94), rgba(32, 26, 60, 0.94)); border-color: rgba(167, 139, 250, 0.45); box-shadow: 0 10px 28px rgba(10, 12, 30, 0.52), 0 0 12px rgba(139, 92, 246, 0.22); }
      .pill-mascot { width: 22px; height: 22px; border-radius: 50%; object-fit: cover; display: none; }
      .pill.theme-gemini .pill-mascot { display: block; }
      .header { display: flex; align-items: center; justify-content: space-between; padding: 11px 13px; background: rgba(30, 41, 59, 0.86); border-bottom: 1px solid rgba(148, 163, 184, 0.16); cursor: move; user-select: none; }
      .panel.theme-gemini .header { background: linear-gradient(90deg, rgba(28, 38, 76, 0.72), rgba(34, 28, 66, 0.62)); border-bottom: 1px solid rgba(167, 139, 250, 0.18); padding: 12px 14px 11px; }
      .brand-wrap { display: flex; align-items: center; gap: 9px; min-width: 0; }
      .brand-icon { width: 32px; height: 32px; border-radius: 50%; display: none; align-items: center; justify-content: center; flex-shrink: 0; background: radial-gradient(circle at 30% 30%, rgba(138, 180, 248, 0.26), rgba(88, 28, 135, 0.35)); border: 1px solid rgba(167, 139, 250, 0.45); box-shadow: 0 0 14px rgba(139, 92, 246, 0.28); }
      .panel.theme-gemini .brand-icon { display: flex; }
      .brand-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .title { display: flex; align-items: center; gap: 7px; font-weight: 700; font-size: 13.5px; color: #f8fafc; letter-spacing: 0.2px; }
      .panel.theme-gemini .title { color: rgba(248, 250, 252, var(--cx-text-alpha, 0.86)); }
      .panel.theme-gemini .brand-text .dot { display: none; }
      .subtitle { display: none; font-size: 9.5px; color: #cbd5e1; letter-spacing: 1px; opacity: 0.85; font-weight: 600; }
      .panel.theme-gemini .subtitle { display: block; color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.72)); opacity: 1; }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; flex-shrink: 0; }
      .dot.running { background: #10b981; box-shadow: 0 0 8px #10b981; }
      .dot.paused { background: #f59e0b; }
      .dot.captcha { background: #ef4444; box-shadow: 0 0 8px #ef4444; }
      .dot.done { background: #38bdf8; }
      .icon-btn { background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 14px; padding: 2px 7px; border-radius: 999px; transition: background 0.15s, color 0.15s; }
      .panel.theme-gemini .icon-btn { width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.52); border: 1px solid rgba(167, 139, 250, 0.36); color: #e2e8f0; position: relative; z-index: 8; }
      .icon-btn:hover { color: #f8fafc; background: rgba(148,163,184,0.22); }
      .status-bar { padding: 7px 12px; background: rgba(2, 6, 23, 0.35); border-bottom: 1px solid rgba(148, 163, 184, 0.12); display: flex; justify-content: space-between; align-items: center; gap: 8px; color: #cbd5e1; font-size: 11px; }
      .panel.theme-gemini .status-bar { margin: 8px 12px 0; padding: 7px 11px; border-radius: 11px; background: rgba(15, 19, 42, 0.48); border: 1px solid rgba(167, 139, 250, 0.22); backdrop-filter: blur(6px); color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); }
      .panel.theme-gemini .status-bar .status-text-classic { display: none; }
      .status-pill-badge { display: none; }
      .panel.theme-gemini .status-pill-badge { display: inline-flex; align-items: center; gap: 6px; }
      .status-label-gemini { display: none; color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); font-weight: 600; white-space: nowrap; }
      .panel.theme-gemini .status-label-gemini { display: inline; }
      .status-chip { padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 600; background: rgba(51, 65, 85, 0.55); border: 1px solid rgba(148, 163, 184, 0.25); color: #e2e8f0; white-space: nowrap; }
      .panel.theme-gemini .status-chip { color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); }
      .panel.theme-gemini .status-chip.running { background: rgba(16, 185, 129, 0.2); border-color: rgba(52, 211, 153, 0.45); color: #a7f3d0; }
      .panel.theme-gemini .status-chip.paused { background: rgba(245, 158, 11, 0.16); border-color: rgba(251, 191, 36, 0.4); color: #fde68a; }
      .panel.theme-gemini .status-chip.captcha { background: rgba(239, 68, 68, 0.2); border-color: rgba(248, 113, 113, 0.5); color: #fecaca; }
      .policy-bar { padding: 5px 12px; background: rgba(2, 132, 199, 0.12); border-bottom: 1px solid rgba(56, 189, 248, 0.18); color: #7dd3fc; font-size: 11px; display: none; }
      .panel.theme-gemini .policy-bar { margin: 6px 12px 0; border-radius: 9px; border: 1px solid rgba(138, 180, 248, 0.25); background: rgba(30, 58, 138, 0.34); color: #bfdbfe; }
      .tabs { display: grid; grid-template-columns: repeat(3, 1fr); border-bottom: 1px solid rgba(148, 163, 184, 0.14); }
      .panel.theme-gemini .tabs { margin: 9px 12px 0; padding: 3px; border-radius: 999px; background: rgba(15, 20, 44, 0.62); border: 1px solid rgba(167, 139, 250, 0.24); gap: 3px; }
      .tab { padding: 8px 0; text-align: center; cursor: pointer; color: #94a3b8; font-weight: 600; border-bottom: 2px solid transparent; transition: all 0.16s ease; }
      .tab.active { color: #38bdf8; border-bottom-color: #38bdf8; }
      .panel.theme-gemini .tab { padding: 6px 0; border-radius: 999px; border-bottom: none; color: rgba(226, 232, 240, var(--cx-subtext-alpha, 0.76)); font-size: 12px; }
      .panel.theme-gemini .tab.active { color: rgba(253, 230, 138, var(--cx-text-alpha, 0.88)); background: linear-gradient(135deg, rgba(251, 191, 36, 0.16), rgba(167, 139, 250, 0.22)); box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.42); }
      .body { padding: 11px 12px; max-height: 460px; overflow-y: auto; }
      .body::-webkit-scrollbar { width: 5px; }
      .body::-webkit-scrollbar-thumb { background: rgba(167, 139, 250, 0.32); border-radius: 999px; }
      .pane { display: none; }
      .pane.active { display: block; }
      .row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; gap: 8px; }
      .check-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 10px; }
      .panel.theme-gemini .check-grid { padding: 8px 10px; border-radius: 12px; background: rgba(15, 19, 42, 0.16); border: 1px solid rgba(167, 139, 250, 0.16); }
      label.chk { display: flex; align-items: center; gap: 5px; cursor: pointer; color: #e2e8f0; }
      .panel.theme-gemini label.chk { color: rgba(241, 245, 249, var(--cx-text-alpha, 0.86)); text-shadow: 0 1px 3px rgba(0, 0, 0, 0.55); }
      input[type="checkbox"] { accent-color: #38bdf8; }
      .panel.theme-gemini input[type="checkbox"] { accent-color: #fbbf24; }
      select, input[type="text"], input[type="password"], textarea { width: 100%; background: rgba(30, 41, 59, 0.9); color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.28); border-radius: 6px; padding: 5px 8px; font-size: 12px; outline: none; }
      .panel.theme-gemini select, .panel.theme-gemini input[type="text"], .panel.theme-gemini input[type="password"], .panel.theme-gemini textarea { background: rgba(18, 22, 48, 0.6); border-color: rgba(167, 139, 250, 0.28); border-radius: 10px; color: rgba(248, 250, 252, var(--cx-text-alpha, 0.86)); }
      .panel.theme-gemini select option { background: #131730; color: #f1f5f9; }
      .panel.theme-gemini input::placeholder, .panel.theme-gemini textarea::placeholder { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.65)); }
      select:focus, input:focus, textarea:focus { border-color: #38bdf8; }
      .panel.theme-gemini select:focus, .panel.theme-gemini input:focus, .panel.theme-gemini textarea:focus { border-color: #a78bfa; box-shadow: 0 0 0 2px rgba(167, 139, 250, 0.2); }
      .btn { border: none; border-radius: 7px; padding: 7px 11px; font-size: 12px; font-weight: 600; cursor: pointer; color: #f8fafc; background: #334155; transition: filter 0.15s, background 0.15s, border-color 0.15s; }
      .btn:hover:not(:disabled) { filter: brightness(1.12); }
      .btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .btn-primary { background: #0284c7; }
      .btn-success { background: #059669; }
      .btn-warn { background: #d97706; }
      .btn-danger { background: #dc2626; }
      .panel.theme-gemini .btn { border-radius: 999px; background: rgba(24, 28, 56, 0.58); border: 1px solid rgba(167, 139, 250, 0.3); color: rgba(241, 245, 249, var(--cx-text-alpha, 0.86)); backdrop-filter: blur(5px); text-shadow: 0 1px 2px rgba(0,0,0,0.35); }
      .panel.theme-gemini .btn:hover:not(:disabled) { background: rgba(45, 42, 86, 0.72); border-color: rgba(196, 181, 253, 0.58); filter: none; }
      .panel.theme-gemini .btn-success { background: linear-gradient(135deg, rgba(251, 191, 36, 0.2), rgba(167, 139, 250, 0.24)); border-color: rgba(251, 191, 36, 0.56); color: rgba(254, 243, 199, var(--cx-text-alpha, 0.88)); }
      .panel.theme-gemini .btn-primary { background: linear-gradient(135deg, rgba(96, 165, 250, 0.22), rgba(139, 92, 246, 0.26)); border-color: rgba(138, 180, 248, 0.5); color: rgba(224, 242, 254, var(--cx-text-alpha, 0.88)); }
      .panel.theme-gemini .btn-warn, .panel.theme-gemini .btn-danger { background: rgba(244, 114, 182, 0.14); border-color: rgba(244, 114, 182, 0.42); color: rgba(251, 207, 232, var(--cx-text-alpha, 0.88)); }
      .mode-switch { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; margin-bottom: 8px; }
      .mode-btn { padding: 5px 4px; border-radius: 6px; border: 1px solid rgba(148, 163, 184, 0.25); background: rgba(30, 41, 59, 0.75); color: #cbd5e1; font-size: 11px; font-weight: 600; cursor: pointer; text-align: center; transition: all 0.15s ease; }
      .mode-btn.active { background: rgba(2, 132, 199, 0.35); border-color: #38bdf8; color: #f8fafc; }
      .panel.theme-gemini .mode-btn { border-radius: 999px; background: rgba(20, 24, 50, 0.56); border-color: rgba(167, 139, 250, 0.26); color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.78)); }
      .panel.theme-gemini .mode-btn.active { background: linear-gradient(135deg, rgba(251, 191, 36, 0.2), rgba(167, 139, 250, 0.28)); border-color: rgba(251, 191, 36, 0.56); color: rgba(254, 243, 199, var(--cx-text-alpha, 0.88)); }
      .theme-switch { display: flex; gap: 7px; flex-wrap: wrap; margin-bottom: 6px; }
      .theme-btn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.32); background: rgba(24, 28, 54, 0.66); color: #e2e8f0; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: all 0.15s ease; }
      .theme-btn.active { border-color: #fde68a; background: linear-gradient(135deg, rgba(251, 191, 36, 0.2), rgba(167, 139, 250, 0.28)); color: #fef3c7; box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.35), 0 0 12px rgba(251, 191, 36, 0.16); }
      .theme-opacity-row { display: none; align-items: center; gap: 8px; margin: 6px 0 4px; padding: 6px 10px; border-radius: 10px; background: rgba(18, 22, 48, 0.48); border: 1px solid rgba(167, 139, 250, 0.2); }
      .panel.theme-gemini .theme-opacity-row { display: flex; }
      .theme-opacity-row input[type="range"] { flex: 1; accent-color: #fbbf24; cursor: pointer; height: 4px; padding: 0; border: none; background: transparent; }
      .theme-opacity-val { min-width: 34px; text-align: right; font-size: 11px; font-weight: 600; color: rgba(253, 230, 138, var(--cx-text-alpha, 0.88)); }
      .btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
      .btn-row .btn { flex: 1; }
      .section-title { font-size: 11px; color: #94a3b8; font-weight: 700; margin: 10px 0 5px; }
      .panel.theme-gemini .section-title { color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); }
      .section-title:first-child { margin-top: 0; }
      .catalog-box { margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(148, 163, 184, 0.16); }
      .panel.theme-gemini .catalog-box { border-top-color: rgba(167, 139, 250, 0.22); }
      .catalog-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; background: transparent; border: none; color: #f8fafc; font-size: 12px; font-weight: 700; padding: 2px 0 6px; cursor: pointer; text-align: left; }
      .panel.theme-gemini .catalog-toggle { color: rgba(248, 250, 252, var(--cx-text-alpha, 0.86)); text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5); }
      .catalog-toggle:hover { color: #fde68a; }
      .catalog-count-badge { font-size: 10.5px; color: #94a3b8; font-weight: 500; }
      .panel.theme-gemini .catalog-count-badge { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.72)); }
      .catalog-body { display: block; }
      .catalog-body.collapsed { display: none; }
      .catalog-actions { display: flex; gap: 6px; margin-bottom: 7px; }
      .catalog-pill-btn { border: 1px solid rgba(148, 163, 184, 0.32); border-radius: 999px; background: rgba(30, 41, 59, 0.72); color: #e2e8f0; font-size: 11px; font-weight: 600; padding: 5px 10px; cursor: pointer; white-space: nowrap; transition: background 0.15s, border-color 0.15s; }
      .panel.theme-gemini .catalog-pill-btn { background: rgba(22, 26, 54, 0.56); border-color: rgba(167, 139, 250, 0.32); color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); }
      .catalog-pill-btn:hover:not(:disabled) { background: rgba(51, 65, 85, 0.9); border-color: rgba(196, 181, 253, 0.65); }
      .catalog-pill-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .catalog-pill-btn.primary { border-color: rgba(251, 191, 36, 0.52); color: #fef3c7; }
      .panel.theme-gemini .catalog-pill-btn.primary { color: rgba(254, 243, 199, var(--cx-text-alpha, 0.88)); }
      .catalog-search { border-radius: 999px !important; padding: 6px 12px !important; margin-bottom: 7px; background: rgba(15, 23, 42, 0.56) !important; font-size: 11.5px !important; }
      .catalog-filter { margin-bottom: 8px; font-size: 11.5px; color: #cbd5e1; }
      .catalog-list { max-height: 210px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 4px; }
      .catalog-list::-webkit-scrollbar { width: 5px; }
      .catalog-list::-webkit-scrollbar-thumb { background: rgba(167, 139, 250, 0.34); border-radius: 999px; }
      .catalog-item { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
      .catalog-item-btn { max-width: 100%; border: 1px solid rgba(148, 163, 184, 0.3); border-radius: 999px; background: rgba(30, 41, 59, 0.66); color: #f1f5f9; font-size: 12px; font-weight: 600; padding: 6px 12px; cursor: pointer; text-align: left; line-height: 1.3; backdrop-filter: blur(4px); transition: background 0.15s, border-color 0.15s; }
      .panel.theme-gemini .catalog-item-btn { background: rgba(22, 26, 56, 0.52); border-color: rgba(167, 139, 250, 0.3); color: rgba(241, 245, 249, var(--cx-text-alpha, 0.86)); }
      .catalog-item-btn:hover { background: rgba(51, 65, 85, 0.92); border-color: rgba(196, 181, 253, 0.68); }
      .catalog-item-btn.active { background: linear-gradient(135deg, rgba(251, 191, 36, 0.2), rgba(167, 139, 250, 0.28)); border-color: rgba(251, 191, 36, 0.62); color: #fef3c7; }
      .panel.theme-gemini .catalog-item-btn.active { color: rgba(254, 243, 199, var(--cx-text-alpha, 0.88)); }
      .catalog-item-meta { padding-left: 6px; font-size: 10.5px; color: #94a3b8; text-shadow: 0 1px 2px rgba(0,0,0,0.45); }
      .catalog-item-meta.completed { color: #94a3b8; }
      .catalog-item-meta.unfinished { color: #cbd5e1; }
      .catalog-item-meta.unknown { color: #fbbf24; }
      .panel.theme-gemini .catalog-item-meta.completed { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.7)); }
      .panel.theme-gemini .catalog-item-meta.unfinished { color: rgba(226, 232, 240, var(--cx-subtext-alpha, 0.78)); }
      .panel.theme-gemini .catalog-item-meta.unknown { color: rgba(253, 230, 138, var(--cx-subtext-alpha, 0.8)); }
      .catalog-empty { font-size: 11px; color: #94a3b8; padding: 8px 4px; }
      .panel.theme-gemini .catalog-empty { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.72)); }
      .catalog-footer { margin-top: 8px; font-size: 11px; color: #94a3b8; text-shadow: 0 1px 2px rgba(0,0,0,0.45); }
      .panel.theme-gemini .catalog-footer { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.75)); }
      .log-list { max-height: 240px; overflow-y: auto; background: rgba(2, 6, 23, 0.62); border: 1px solid rgba(167, 139, 250, 0.22); border-radius: 10px; padding: 7px 9px; font-family: Consolas, monospace; font-size: 11px; line-height: 1.5; backdrop-filter: blur(6px); }
      .log-item { margin-bottom: 3px; word-break: break-all; }
      .log-info { color: #e2e8f0; }
      .panel.theme-gemini .log-info { color: rgba(226, 232, 240, var(--cx-text-alpha, 0.86)); }
      .log-success { color: #6ee7b7; }
      .log-warn { color: #fde68a; }
      .log-error { color: #fda4af; }
      .hint { font-size: 11px; color: #94a3b8; margin-top: 5px; line-height: 1.45; }
      .panel.theme-gemini .hint { color: rgba(203, 213, 225, var(--cx-subtext-alpha, 0.72)); text-shadow: 0 1px 2px rgba(0,0,0,0.45); }
    `;
      const geminiStarSvg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><defs><linearGradient id="cxGemGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#8ab4f8"/><stop offset="55%" stop-color="#a78bfa"/><stop offset="100%" stop-color="#f472b6"/></linearGradient></defs><path d="M12 2C12 8.2 15.8 12 22 12C15.8 12 12 15.8 12 22C12 15.8 8.2 12 2 12C8.2 12 12 8.2 12 2Z" fill="url(#cxGemGrad)"/></svg>`;
      const wrapper = document.createElement("div");
      wrapper.innerHTML = `
      <div class="pill" id="pill">
        <img class="pill-mascot" id="pillMascot" alt="" />
        <span class="dot" id="pillDot"></span>
        <span id="pillLabel">Gemini 助手</span>
      </div>
      <div class="panel" id="panel">
        <img class="mascot-sticker" id="mascotSticker" alt="" />
        <div class="panel-clip">
          <div class="panel-bg" id="panelBg"></div>
          <div class="panel-scrim"></div>
          <div class="panel-fg">
            <div class="header" id="dragHandle">
              <div class="brand-wrap">
                <div class="brand-icon">${geminiStarSvg}</div>
                <div class="brand-text">
                  <div class="title">
                    <span class="dot" id="statusDot"></span>
                    <span id="panelTitle">Gemini·学习助手</span>
                  </div>
                  <div class="subtitle">LEARNING ASSISTANT · ${escapeHtml(APP_VERSION)}${TARGET_LABEL ? ` · ${TARGET_LABEL}` : ""}</div>
                </div>
              </div>
              <div>
                <button class="icon-btn" id="btnCollapse" title="折叠">—</button>
              </div>
            </div>
            <div class="status-bar">
              <span class="status-label-gemini">运行状态</span>
              <span class="status-text-classic" id="statusText">待机中</span>
              <span id="taskSummary" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;opacity:0.9;">未扫描</span>
              <span class="status-pill-badge">
                <span class="status-chip" id="statusChip">待机中</span>
              </span>
            </div>
            <div class="policy-bar" id="policyBar"></div>
            <div class="tabs">
              <div class="tab active" data-tab="control">控制</div>
              <div class="tab" data-tab="bank">AI / 字体</div>
              <div class="tab" data-tab="logs">日志</div>
            </div>
            <div class="body">
          <div class="pane active" data-pane="control">
            <div class="btn-row" style="margin-bottom:10px;">
              <button class="btn btn-success" id="btnStart">启动助手</button>
              <button class="btn btn-warn" id="btnPause">暂停</button>
              <button class="btn btn-primary" id="btnQuiz">立即答题</button>
            </div>
            <div class="check-grid">
              <label class="chk"><input type="checkbox" id="chkAutoPlay">自动播视频</label>
              <label class="chk"><input type="checkbox" id="chkMute">视频静音</label>
              <label class="chk"><input type="checkbox" id="chkAutoDoc">翻阅文档</label>
              <label class="chk"><input type="checkbox" id="chkAutoQuiz">自动答题</label>
              <label class="chk"><input type="checkbox" id="chkAutoNext">自动下一节</label>
              <label class="chk"><input type="checkbox" id="chkSkipNonTask">跳过无任务点</label>
              <label class="chk"><input type="checkbox" id="chkAutoSeek" title="仅在平台未提示「不可拖拽」时尝试一次跳到末尾前 2 秒；如任务点未变绿请关闭并正常观看">可拖视频拖尾</label>
              <label class="chk"><input type="checkbox" id="chkAutoSubmit">自动提交</label>
            </div>
            <div class="row">
              <span>安全倍速</span>
              <select id="selRate" style="width:120px;">
                <option value="1">1.0x（推荐）</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2.0x</option>
              </select>
            </div>
            <div class="btn-row" style="margin-top:8px;">
              <button class="btn" id="btnScan">扫描本节</button>
              <button class="btn" id="btnDiagnose">诊断页/字体</button>
              <button class="btn" id="btnNext">下一节</button>
            </div>
            <div class="catalog-box">
              <button type="button" class="catalog-toggle" id="btnCatalogToggle">
                <span id="catalogToggleText">▾ 待刷列表与章节目录</span>
                <span id="catalogCountBadge" class="catalog-count-badge"></span>
              </button>
              <div class="catalog-body" id="catalogBody">
                <div class="catalog-actions">
                  <button type="button" class="catalog-pill-btn primary" id="btnCatalogStart">开始 / 继续</button>
                  <button type="button" class="catalog-pill-btn" id="btnCatalogPause">暂停</button>
                  <button type="button" class="catalog-pill-btn" id="btnCatalogSkip">跳过当前章节</button>
                </div>
                <input type="text" class="catalog-search" id="inpCatalogSearch" placeholder="搜索章节">
                <label class="chk catalog-filter"><input type="checkbox" id="chkCatalogUnfinished">只看未完成 / 待核对</label>
                <div class="catalog-list" id="catalogList"></div>
                <div class="catalog-footer" id="catalogFooter">正在扫描章节目录...</div>
              </div>
            </div>
            <div class="hint">
              默认「仅填不交」并高亮结果；支持视频弹题、讨论跨页闭环与无任务点跳过，「暂停」可随时中止。
            </div>
          </div>

          <div class="pane" data-pane="bank">
            <div class="section-title">1. AI 答题接口（双模式 · 多配置）</div>
            <label class="chk" style="margin-bottom:6px;"><input type="checkbox" id="chkUseLlm">启用 AI 自动答题</label>
            <div class="mode-switch" id="modeSwitch">
              <button type="button" class="mode-btn" data-mode="text">纯文字</button>
              <button type="button" class="mode-btn" data-mode="multimodal">文字+图片</button>
            </div>
            <div class="row" style="margin-bottom:5px;">
              <select id="selAiProfile" style="flex:1;"></select>
              <button class="btn" id="btnAddProfile" style="padding:5px 8px;white-space:nowrap;">+ 新增</button>
              <button class="btn btn-danger" id="btnDelProfile" style="padding:5px 8px;white-space:nowrap;">删除</button>
            </div>
            <input type="text" id="inpProfileName" placeholder="配置备注名，如 DeepSeek 主力" style="margin-bottom:5px;">
            <div class="row" style="margin-bottom:5px;">
              <span style="white-space:nowrap;">预设</span>
              <select id="selLlmPreset">
                <option value="deepseek">DeepSeek</option>
                <option value="deepseek_flash">DeepSeek-V4.1-Flash (图文/视觉)</option>
                <option value="siliconflow">硅基流动 (SiliconFlow)</option>
                <option value="qwen">通义千问 (DashScope)</option>
                <option value="zhipu">智谱 GLM</option>
                <option value="moonshot">Kimi (Moonshot)</option>
                <option value="gemini">Google Gemini (兼容端点)</option>
                <option value="openai">OpenAI</option>
                <option value="ollama">本地 Ollama (无需 Key)</option>
                <option value="custom">自定义端点</option>
              </select>
            </div>
            <input type="text" id="inpLlmUrl" placeholder="Base URL（填到 /v1 或完整 /chat/completions 均可）" style="margin-bottom:5px;">
            <input type="text" id="inpLlmModel" placeholder="模型名（视觉模式请选支持图片的模型）" style="margin-bottom:5px;">
            <input type="password" id="inpLlmKey" placeholder="API Key（本地 Ollama 可留空）" style="margin-bottom:6px;">
            <div class="btn-row">
              <button class="btn btn-primary" id="btnSaveApi">保存当前配置</button>
              <button class="btn" id="btnTestQuery">测试连通</button>
            </div>
            <div class="hint">
              已启用思维链（先输出简短 reason 再输出 answer），并兼容 <code>&lt;think&gt;</code> 推理模型；每个模式均可保存多个 AI 随时切换。
            </div>

            <div class="section-title">2. font-cxsecret 字体解码</div>
            <div class="row">
              <label class="chk"><input type="checkbox" id="chkFontDecode">启用内置字体解码</label>
              <span id="fontTableStatus" style="color:#94a3b8;">未加载</span>
            </div>
            <input type="text" id="inpFontTableUrl" placeholder="font-bitmap-16.json URL" style="margin-bottom:6px;">
            <input type="file" id="inpFontTableFile" accept=".json,application/json" style="display:none;">
            <div class="btn-row" style="margin-bottom:5px;">
              <button class="btn btn-primary" id="btnFetchFontTable">拉取并缓存</button>
              <button class="btn" id="btnImportFontFile">导入本地 JSON</button>
            </div>
            <div class="btn-row">
              <button class="btn" id="btnDiagnoseFont">诊断当前页字体</button>
              <button class="btn" id="btnClearFontTable">清空缓存</button>
            </div>
            <div class="hint">
              内置 16×16 二值位图 IoU 匹配（支持 TTF / WOFF 与自动 upm 归一化）；Chrome MV3 扩展会自动载入内置位图表。
            </div>

            <div class="section-title">3. 外观主题</div>
            <div class="theme-switch" id="themeSwitch">
              <button type="button" class="theme-btn" data-theme="classic"><span>经典深色</span></button>
              <button type="button" class="theme-btn" data-theme="gemini">${geminiStarSvg}<span>Gemini 主题</span></button>
            </div>
            <div class="theme-opacity-row" id="geminiOpacityRow">
              <span style="white-space:nowrap;font-size:11.5px;">文字透明度</span>
              <input type="range" id="rngGeminiTextOpacity" min="45" max="100" step="1" value="86" />
              <span class="theme-opacity-val" id="geminiTextOpacityVal">86%</span>
            </div>
            <div class="hint">默认使用经典深色；切换 Gemini 主题后可自由微调文字透明度，使文字与高清立绘更和谐融合。</div>
          </div>

          <div class="pane" data-pane="logs">
            <div class="log-list" id="logList"></div>
            <div class="btn-row" style="margin-top:8px;">
              <button class="btn" id="btnCopyLog">复制日志</button>
              <button class="btn" id="btnClearLog">清空</button>
            </div>
          </div>
        </div>
        </div>
        </div>
      </div>
    `;
      shadow.appendChild(style);
      shadow.appendChild(wrapper);
      const $ = (id) => shadow.getElementById(id);
      const panel = $("panel");
      const pill = $("pill");
      $("panelBg").style.backgroundImage = `url("${GEMINI_BG_DATA_URL}")`;
      $("mascotSticker").src = GEMINI_MASCOT_DATA_URL;
      $("pillMascot").src = GEMINI_MASCOT_DATA_URL;
      function applyGeminiTextOpacity(rawAlpha) {
        const alpha = Math.min(1, Math.max(0.45, Number(rawAlpha) || 0.86));
        const subAlpha = Math.max(0.35, Number((alpha * 0.78).toFixed(2)));
        panel.style.setProperty("--cx-text-alpha", String(alpha));
        panel.style.setProperty("--cx-subtext-alpha", String(subAlpha));
        const pct = Math.round(alpha * 100);
        const rng = $("rngGeminiTextOpacity");
        const valEl = $("geminiTextOpacityVal");
        if (rng && rng.value !== String(pct)) rng.value = String(pct);
        if (valEl) valEl.textContent = `${pct}%`;
      }
      function applyTheme() {
        const theme = state.config.theme === "gemini" ? "gemini" : "classic";
        panel.classList.toggle("theme-gemini", theme === "gemini");
        pill.classList.toggle("theme-gemini", theme === "gemini");
        $("panelTitle").textContent = theme === "gemini" ? "Gemini·学习助手" : `学习通助手 v${APP_VERSION}${TARGET_LABEL ? ` · ${TARGET_LABEL}` : ""}`;
        $("pillLabel").textContent = theme === "gemini" ? "Gemini 助手" : "CX 助手";
        shadow.querySelectorAll(".theme-btn").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.theme === theme);
        });
        applyGeminiTextOpacity(state.config.geminiTextOpacity);
      }
      applyTheme();
      if (state.config.panelLeft != null && state.config.panelTop != null) {
        panel.style.left = `${state.config.panelLeft}px`;
        panel.style.top = `${state.config.panelTop}px`;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
      }
      function applyCollapsed() {
        panel.style.display = state.config.panelCollapsed ? "none" : "block";
        pill.style.display = state.config.panelCollapsed ? "flex" : "none";
      }
      applyCollapsed();
      function switchTab(name) {
        shadow.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
        shadow.querySelectorAll(".pane").forEach((p) => p.classList.toggle("active", p.dataset.pane === name));
      }
      shadow.querySelectorAll(".tab").forEach((tab) => {
        tab.addEventListener("click", () => switchTab(tab.dataset.tab || "control"));
      });
      shadow.querySelectorAll(".theme-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nextTheme = btn.dataset.theme === "gemini" ? "gemini" : "classic";
          state.config.theme = nextTheme;
          saveConfig(state.config);
          applyTheme();
          log("info", `已切换外观主题：${nextTheme === "gemini" ? "Gemini 主题" : "经典深色"}`);
        });
      });
      const rngOpacity = $("rngGeminiTextOpacity");
      if (rngOpacity) {
        rngOpacity.addEventListener("input", (e) => {
          const pct = Number(e.target.value) || 86;
          const alpha = Math.min(1, Math.max(0.45, Number((pct / 100).toFixed(2))));
          state.config.geminiTextOpacity = alpha;
          applyGeminiTextOpacity(alpha);
        });
        rngOpacity.addEventListener("change", () => {
          saveConfig(state.config);
        });
      }
      let dragState = null;
      $("dragHandle").addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) return;
        const rect = panel.getBoundingClientRect();
        dragState = { offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragState) return;
        const left = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, e.clientX - dragState.offsetX));
        const minTop = state.config.theme === "gemini" ? 70 : 8;
        const top = Math.max(minTop, Math.min(window.innerHeight - 60, e.clientY - dragState.offsetY));
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
        state.config.panelLeft = left;
        state.config.panelTop = top;
      });
      window.addEventListener("mouseup", () => {
        if (dragState) {
          dragState = null;
          saveConfig(state.config);
        }
      });
      $("btnCollapse").addEventListener("click", () => {
        state.config.panelCollapsed = true;
        saveConfig(state.config);
        applyCollapsed();
      });
      pill.addEventListener("click", () => {
        state.config.panelCollapsed = false;
        saveConfig(state.config);
        applyCollapsed();
      });
      function renderAiSection() {
        const mode = AI_MODES.includes(state.config.aiMode) ? state.config.aiMode : "text";
        shadow.querySelectorAll(".mode-btn").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.mode === mode);
        });
        const list = state.config.aiProfiles && state.config.aiProfiles[mode] || [];
        const active = getActiveAiProfile(mode);
        const sel = $("selAiProfile");
        sel.innerHTML = "";
        for (const p of list) {
          const opt = document.createElement("option");
          opt.value = p.id;
          opt.textContent = p.name || p.model || "未命名配置";
          sel.appendChild(opt);
        }
        if (active) {
          sel.value = active.id;
          $("inpProfileName").value = active.name || "";
          $("selLlmPreset").value = active.preset || "custom";
          $("inpLlmUrl").value = active.baseUrl || "";
          $("inpLlmModel").value = active.model || "";
          $("inpLlmKey").value = active.apiKey || "";
        }
        $("btnDelProfile").disabled = list.length <= 1;
      }
      function commitCurrentProfileFields() {
        const active = getActiveAiProfile();
        if (!active) return null;
        active.name = $("inpProfileName").value.trim() || $("inpLlmModel").value.trim() || "未命名配置";
        active.preset = $("selLlmPreset").value;
        active.baseUrl = $("inpLlmUrl").value.trim();
        active.model = $("inpLlmModel").value.trim();
        active.apiKey = $("inpLlmKey").value.trim();
        state.config.useLlmApi = $("chkUseLlm").checked;
        saveConfig(state.config);
        return active;
      }
      function renderFontStatus() {
        const refMap = loadCachedFontRefMap();
        const el = $("fontTableStatus");
        if (!el) return;
        if (refMap) {
          if (refMap.format === "cx-bitmap-16" && typeof refMap.chars === "string") {
            el.textContent = `位图表 ${Array.from(refMap.chars).length} 字`;
          } else {
            el.textContent = `已缓存 ${Object.keys(refMap).length} 条`;
          }
          el.style.color = "#34d399";
        } else {
          el.textContent = "未加载";
          el.style.color = "#94a3b8";
        }
      }
      function syncInputs() {
        const c = state.config;
        $("chkAutoPlay").checked = !!c.autoPlay;
        $("chkMute").checked = !!c.mute;
        $("chkAutoDoc").checked = !!c.autoReadDoc;
        $("chkAutoQuiz").checked = !!c.autoQuiz;
        $("chkAutoNext").checked = !!c.autoNext;
        $("chkSkipNonTask").checked = !!c.skipNonTaskPoints;
        $("chkAutoSeek").checked = !!c.autoSeekAllowedVideo;
        $("chkAutoSubmit").checked = !!c.autoSubmit;
        $("selRate").value = String(c.playbackRate);
        $("chkUseLlm").checked = !!c.useLlmApi;
        renderAiSection();
        $("chkFontDecode").checked = !!c.enableFontDecode;
        $("inpFontTableUrl").value = c.fontTableUrl || "";
        $("chkCatalogUnfinished").checked = !!c.catalogOnlyUnfinished;
        renderFontStatus();
        renderCatalog();
      }
      syncInputs();
      const bindCheckbox = (id, key) => {
        $(id).addEventListener("change", (e) => {
          state.config[key] = e.target.checked;
          saveConfig(state.config);
        });
      };
      bindCheckbox("chkAutoPlay", "autoPlay");
      bindCheckbox("chkMute", "mute");
      bindCheckbox("chkAutoDoc", "autoReadDoc");
      bindCheckbox("chkAutoQuiz", "autoQuiz");
      bindCheckbox("chkAutoNext", "autoNext");
      bindCheckbox("chkSkipNonTask", "skipNonTaskPoints");
      bindCheckbox("chkAutoSeek", "autoSeekAllowedVideo");
      bindCheckbox("chkAutoSubmit", "autoSubmit");
      bindCheckbox("chkUseLlm", "useLlmApi");
      bindCheckbox("chkFontDecode", "enableFontDecode");
      shadow.querySelectorAll(".mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nextMode = btn.dataset.mode;
          if (!AI_MODES.includes(nextMode)) return;
          commitCurrentProfileFields();
          state.config.aiMode = nextMode;
          saveConfig(state.config);
          renderAiSection();
          log("info", `已切换 AI 模式：${AI_MODE_LABELS[nextMode]}`);
        });
      });
      $("selAiProfile").addEventListener("change", (e) => {
        const mode = state.config.aiMode;
        commitCurrentProfileFields();
        state.config.activeProfileIds[mode] = e.target.value;
        saveConfig(state.config);
        renderAiSection();
      });
      $("btnAddProfile").addEventListener("click", () => {
        const mode = state.config.aiMode;
        const list = state.config.aiProfiles[mode];
        const id = `${mode}-${Date.now()}`;
        const isVision = mode === "multimodal";
        const newProfile = {
          id,
          name: isVision ? `DeepSeek-V4.1-Flash #${list.length + 1}` : `${AI_MODE_LABELS[mode]} AI #${list.length + 1}`,
          preset: isVision ? "deepseek_flash" : "deepseek",
          baseUrl: "https://api.deepseek.com/v1",
          model: isVision ? "deepseek-flash" : "deepseek-chat",
          apiKey: ""
        };
        list.push(newProfile);
        state.config.activeProfileIds[mode] = id;
        saveConfig(state.config);
        renderAiSection();
        log("success", `已在「${AI_MODE_LABELS[mode]}」模式下新增配置：${newProfile.name}`);
      });
      $("btnDelProfile").addEventListener("click", () => {
        const mode = state.config.aiMode;
        const list = state.config.aiProfiles[mode];
        if (list.length <= 1) return;
        const activeId = state.config.activeProfileIds[mode];
        const idx = list.findIndex((p) => p.id === activeId);
        if (idx < 0) return;
        const removed = list.splice(idx, 1)[0];
        state.config.activeProfileIds[mode] = list[0].id;
        saveConfig(state.config);
        renderAiSection();
        log("info", `已删除配置：${removed.name}`);
      });
      $("selLlmPreset").addEventListener("change", (e) => {
        const presetKey = e.target.value;
        if (AI_PRESETS[presetKey]) {
          $("inpLlmUrl").value = AI_PRESETS[presetKey].baseUrl;
          $("inpLlmModel").value = AI_PRESETS[presetKey].model;
          if (!$("inpProfileName").value.trim()) {
            $("inpProfileName").value = AI_PRESETS[presetKey].label;
          }
          log("info", `已应用预设：${AI_PRESETS[presetKey].label}（点击保存生效）`);
        }
      });
      $("selRate").addEventListener("change", (e) => {
        state.config.playbackRate = Number(e.target.value) || 1;
        saveConfig(state.config);
        log("info", `播放倍速已设置为 ${state.config.playbackRate}x`);
      });
      $("btnStart").addEventListener("click", () => startLoop());
      $("btnPause").addEventListener("click", () => pauseAll("已点击暂停"));
      $("btnQuiz").addEventListener("click", () => processQuizzes());
      $("btnScan").addEventListener("click", () => runTick(true));
      $("btnDiagnose").addEventListener("click", async () => {
        await diagnosePage();
        switchTab("logs");
      });
      $("btnDiagnoseFont").addEventListener("click", async () => {
        await diagnosePage();
        switchTab("logs");
      });
      $("btnNext").addEventListener("click", () => clickNextChapter());
      $("btnCatalogToggle").addEventListener("click", () => {
        state.config.catalogCollapsed = !state.config.catalogCollapsed;
        saveConfig(state.config);
        renderCatalog();
      });
      $("btnCatalogStart").addEventListener("click", () => startLoop());
      $("btnCatalogPause").addEventListener("click", () => pauseAll("已点击暂停"));
      $("btnCatalogSkip").addEventListener("click", () => {
        if (state.nextCountdownTimer) {
          clearTimeout(state.nextCountdownTimer);
          state.nextCountdownTimer = null;
        }
        clickNextChapter(false);
      });
      $("inpCatalogSearch").addEventListener("input", (e) => {
        state.catalogSearchQuery = e.target.value || "";
        renderCatalog(false);
      });
      $("chkCatalogUnfinished").addEventListener("change", (e) => {
        state.config.catalogOnlyUnfinished = e.target.checked;
        saveConfig(state.config);
        renderCatalog(false);
      });
      $("btnSaveApi").addEventListener("click", () => {
        const saved = commitCurrentProfileFields();
        renderAiSection();
        log("success", `已保存 [${AI_MODE_LABELS[state.config.aiMode]}] ${saved ? saved.name : ""}`);
      });
      $("btnTestQuery").addEventListener("click", async () => {
        const profile = commitCurrentProfileFields();
        renderAiSection();
        if (!state.config.useLlmApi) {
          log("warn", "请先勾选「启用 AI 自动答题」");
          return;
        }
        const mode = state.config.aiMode;
        const testImg = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
        const sample = {
          question: "HTTP 协议默认使用的端口号是多少？",
          type: "single",
          options: [
            { label: "A", text: "21" },
            { label: "B", text: "80" },
            { label: "C", text: "443" }
          ]
        };
        log("info", `正在测试 [${AI_MODE_LABELS[mode]} · ${profile?.name || ""}]：${buildChatCompletionsUrl(profile?.baseUrl || "")}`);
        try {
          const res = await queryLlmApi(sample, {
            mode,
            profile,
            imageUrls: mode === "text" ? [] : [testImg],
            trackAbort: false
          });
          if (res) {
            log("success", `测试成功：${JSON.stringify(res.answer)}${res.reason ? `（理由：${res.reason}）` : ""}`);
          } else {
            log("warn", "AI 返回为空，请检查模型名或响应格式");
          }
        } catch (err) {
          log("error", `AI 测试失败：${err.message}`);
        }
      });
      $("btnFetchFontTable").addEventListener("click", async () => {
        const url = $("inpFontTableUrl").value.trim();
        state.config.fontTableUrl = url;
        saveConfig(state.config);
        try {
          log("info", "正在拉取字体映射表...");
          await fetchAndCacheFontTable(url);
          renderFontStatus();
        } catch (err) {
          log("error", `拉取字体映射表失败：${err.message}`);
        }
      });
      $("btnImportFontFile").addEventListener("click", () => $("inpFontTableFile").click());
      $("inpFontTableFile").addEventListener("change", async (e) => {
        const input = e.target;
        const file = input.files && input.files[0];
        input.value = "";
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("JSON 顶层必须是对象");
          }
          saveCachedFontRefMap(parsed);
          renderFontStatus();
          log("success", `已导入并缓存本地字体映射表：${file.name}（${countFontRefEntries(parsed)} 条）`);
        } catch (err) {
          log("error", `导入本地字体映射表失败：${err.message}`);
        }
      });
      $("btnClearFontTable").addEventListener("click", () => {
        state.fontRefMap = null;
        state.docDecodeMaps = /* @__PURE__ */ new WeakMap();
        bridge.setValue(FONT_TABLE_CACHE_KEY, "");
        renderFontStatus();
        log("info", "已清空字体映射表缓存");
      });
      $("btnCopyLog").addEventListener("click", () => {
        const text = state.logs.map((l) => `[${l.ts}] [${l.level}] ${l.message}`).join("\n");
        navigator.clipboard?.writeText(text).then(
          () => log("success", "日志已复制到剪贴板"),
          () => log("warn", "复制失败，请手动选中复制")
        );
      });
      $("btnClearLog").addEventListener("click", () => {
        state.logs = [];
        renderLogs();
      });
      function renderStatus() {
        const dotClass = `dot ${state.status}`;
        $("statusDot").className = dotClass;
        $("pillDot").className = dotClass;
        $("statusText").textContent = state.statusText;
        const statusChip = $("statusChip");
        if (statusChip) {
          statusChip.className = `status-chip ${state.status}`;
          statusChip.textContent = state.status === "running" ? "运行中" : state.status === "paused" ? "已暂停" : state.status === "captcha" ? "待验证" : state.status === "done" ? "已完成" : "待机中";
        }
        $("taskSummary").textContent = state.taskSummary;
        const policyBar = $("policyBar");
        if (state.videoPolicyText) {
          policyBar.style.display = "block";
          policyBar.textContent = state.videoPolicyText;
        } else {
          policyBar.style.display = "none";
        }
        const btnStart = $("btnStart");
        const btnPause = $("btnPause");
        const btnQuiz = $("btnQuiz");
        const isActive = state.running || state.quizInFlight || state.videoQuizInFlight || state.discussionInFlight || state.linkInFlight || state.voteInFlight || Boolean(state.pendingLinkTab) || Boolean(state.pendingVoteTab) || Boolean(state.nextCountdownTimer);
        if (btnStart) {
          btnStart.disabled = state.running;
          btnStart.textContent = state.running ? "运行中" : "启动助手";
        }
        if (btnPause) {
          btnPause.disabled = !isActive;
          btnPause.className = isActive ? "btn btn-danger" : "btn btn-warn";
        }
        if (btnQuiz) {
          btnQuiz.disabled = state.quizInFlight;
          btnQuiz.textContent = state.quizInFlight ? "答题中..." : "立即答题";
        }
        const btnCatalogStart = $("btnCatalogStart");
        const btnCatalogPause = $("btnCatalogPause");
        if (btnCatalogStart) btnCatalogStart.disabled = state.running;
        if (btnCatalogPause) btnCatalogPause.disabled = !isActive;
        renderCatalogFooterOnly();
      }
      function renderCatalogFooterOnly() {
        const footer = $("catalogFooter");
        if (!footer) return;
        footer.textContent = formatCatalogFooterStatus(state.status, state.catalogItems.length);
      }
      function renderCatalog(rescan = true) {
        const toggleText = $("catalogToggleText");
        const countBadge = $("catalogCountBadge");
        const bodyEl = $("catalogBody");
        const listEl = $("catalogList");
        if (!bodyEl || !listEl) return;
        const collapsed = Boolean(state.config.catalogCollapsed);
        if (toggleText) toggleText.textContent = `${collapsed ? "▸" : "▾"} 待刷列表与章节目录`;
        bodyEl.classList.toggle("collapsed", collapsed);
        const items = rescan ? collectChapterCatalog() : state.catalogItems;
        const filtered = filterChapterCatalog(
          items,
          state.catalogSearchQuery,
          Boolean(state.config.catalogOnlyUnfinished)
        );
        if (countBadge) {
          const unfinishedCount = items.filter((it) => it.status !== "completed").length;
          countBadge.textContent = items.length > 0 ? `未完成 ${unfinishedCount}/${items.length}` : "";
        }
        listEl.innerHTML = "";
        if (filtered.length === 0) {
          const empty = document.createElement("div");
          empty.className = "catalog-empty";
          empty.textContent = items.length === 0 ? "当前页面未检测到课程章节目录" : "没有符合筛选条件的章节";
          listEl.appendChild(empty);
        } else {
          for (const item of filtered) {
            const row = document.createElement("div");
            row.className = "catalog-item";
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `catalog-item-btn${item.active ? " active" : ""}`;
            btn.textContent = item.active ? `当前 · ${item.title}` : item.title;
            btn.title = item.unfinishedCount && item.unfinishedCount > 0 ? `${item.title}（未完成任务点：${item.unfinishedCount}）` : item.title;
            btn.addEventListener("click", () => jumpToCatalogItem(item));
            const meta = document.createElement("div");
            meta.className = `catalog-item-meta ${item.status}`;
            meta.textContent = item.statusLabel;
            row.appendChild(btn);
            row.appendChild(meta);
            listEl.appendChild(row);
          }
        }
        renderCatalogFooterOnly();
      }
      function renderLogs() {
        const list = $("logList");
        list.innerHTML = "";
        for (const item of state.logs.slice().reverse()) {
          const div = document.createElement("div");
          div.className = `log-item log-${item.level}`;
          div.textContent = `[${item.ts}] ${item.message}`;
          list.appendChild(div);
        }
      }
      uiRefs = { renderStatus, renderLogs, renderFontStatus, renderCatalog };
      renderStatus();
      renderCatalog();
      log("info", `学习通助手 v${APP_VERSION}（${bridge.target === "mv3" ? "Chrome MV3 扩展" : "油猴脚本"}）已就绪`);
    }
    createPanel();
    tryAutoLoadBundledFontTable();
    window.addEventListener("focus", () => {
      if (state.pendingDiscussionTab) {
        checkPendingDiscussionReturn();
      }
      if (state.pendingVoteTab) {
        checkPendingVoteReturn();
      }
    });
    maybeRunPendingDiscussionAutoFlow();
    maybeRunPendingVoteAutoFlow();
  }
  if (typeof module !== "undefined" && module && module.exports) {
    module.exports = CoreHelpers;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    startAssistant(createUserscriptBridge());
  }
})();

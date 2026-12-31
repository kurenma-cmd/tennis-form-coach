// AI 코치 총평: 비교 수치(숫자·문장)만 LLM API로 보내 코칭 문장을 만든다.
// 영상·이미지는 보내지 않는다. API 정보(URL·모델·키)는 앱 설정 화면에서 입력하며
// 서버의 coach-settings.json 에만 저장되고, 키는 브라우저로 다시 내려보내지 않는다.
import fs from "node:fs";
import path from "node:path";
import { loadEnv } from "vite";

const SETTINGS_FILE = path.join(process.cwd(), "coach-settings.json");
const PROVIDERS = {
  anthropic: {
    label: "Anthropic (Claude)",
    url: "https://api.anthropic.com/v1/messages",
    model: "claude-sonnet-5-5",
  },
  openai: {
    label: "OpenAI 호환 (OpenAI, Ollama, LM Studio 등)",
    url: "https://api.openai.com/v1/chat/completions",
    model: "",
  },
};
const LEVELS = { beginner: "초급", intermediate: "중급", advanced: "상급" };

const SYSTEM = `당신은 친절한 테니스 코치입니다. 사용자가 따라 하고 싶은 기준 영상의 스윙과 사용자의 스윙을 자세 추정으로 비교한 수치를 받습니다.
규칙:
- 제공된 수치와 항목 밖의 사실(라켓 면, 그립, 발 위치 등)은 추측해서 말하지 마세요.
- "차이 있음" 항목을 중심으로, 여러 수치를 엮어 원인을 설명하세요. (예: 무릎과 어깨 회전이 모두 부족하면 하체 힘 전달 문제)
- 의학적 진단이나 부상 조언은 하지 마세요.
- "백스윙 → 임팩트 시간"은 기준 영상이 슬로모션일 수 있어 참고만 하라고 덧붙이세요.
- 한국어, 마크다운 기호(#, *, 표) 없이 일반 문장으로, 전체 400~700자.
출력 형식:
총평: 한 문장
원인: 2~3문장
이번 연습 목표: 1~2개
연습 방법: 번호를 붙인 2~3개 (혼자 할 수 있는 구체적인 드릴)`;

const CHAT_SYSTEM = `${SYSTEM.split("출력 형식:")[0]}
대화 규칙:
- 지금은 사용자와 주고받는 대화입니다. 질문에 맞게 짧고 구체적으로(300자 안팎) 답하세요. 위의 "출력 형식"은 쓰지 마세요.
- 비교 결과 목록의 [키]는 항목 이름입니다: knee(무릎 굽힘), turn(어깨 회전), elbow(임팩트 팔꿈치), lean(몸통 기울기), contact(타점 높이), follow(팔로스루), tempo(스윙 시간).
- 고쳐야 할 동작을 그림으로 보여주면 이해가 쉬울 때, 답변 맨 끝에 [그림:키] 를 붙이세요. 예: [그림:knee]. knee, turn, elbow, lean, contact, follow 만 가능하고 한 번에 최대 2개입니다. 그림 태그는 설명 문장 안에 넣지 마세요.
- 비교 결과와 무관한 질문에는 테니스 자세와 연습 범위 안에서만 답하세요.`;

const VISION_SYSTEM = `당신은 친절한 테니스 코치입니다. 사용자가 따라 하고 싶은 기준 영상과 사용자 영상에서 뽑은 장면 이미지들을 받습니다. 각 이미지 앞에 "기준 영상" 또는 "내 영상", 장면 이름, 시각이 적혀 있습니다. 관절 수치 비교 결과도 함께 받습니다.
규칙:
- 이미지에서 실제로 보이는 것만 말하세요. 잘 안 보이는 것(라켓 면, 그립 등)은 "잘 보이지 않아요"라고 하세요.
- 관절 수치는 이미 계산된 값이니 그대로 신뢰하고, 이미지로는 수치로 알 수 없는 것(라켓 면과 궤적, 그립, 발 위치와 방향, 체중 이동, 공과의 거리, 시선, 전체 리듬)을 중심으로 비교하세요.
- 같은 장면 이름끼리 기준과 내 영상을 비교하세요. "사용자 선택" 장면은 사용자가 직접 고른 것이니 그 장면에 대한 질문 의도를 존중하세요.
- 의학적 진단이나 부상 조언은 하지 마세요.
- 한국어, 마크다운 기호(#, *, 표) 없이 일반 문장으로, 전체 500~900자.
출력 형식:
장면별 관찰: 기준과 내 영상의 눈에 띄는 차이 3~4가지 (어느 장면인지 밝히기)
핵심 교정 포인트: 1~2개
연습 방법: 번호를 붙인 2~3개`;

const SCENE_SYSTEM = `당신은 친절한 테니스 코치입니다. 사용자가 직접 고른 장면 이미지들을 받습니다. "장면 N · 기준 영상" 과 "장면 N · 내 영상" 이 한 쌍이며, 각 장면의 관절 수치(이미 계산된 값)도 함께 받습니다.
규칙:
- 이미지에서 실제로 보이는 것만 말하고, 안 보이는 것은 "잘 보이지 않아요"라고 하세요. 수치는 그대로 신뢰하세요.
- 장면마다 아래 형식으로 쓰세요. 장면 하나당 250자 안팎으로 구체적으로.
  장면 N:
  기준 자세: 보이는 특징
  내 자세: 보이는 특징
  차이와 이유: 수치와 이미지를 근거로
  교정 동작: 바로 해볼 수 있는 동작 큐 1~2개
- 마지막 줄에 "전체 요약:" 한 문장.
- 의학적 진단이나 부상 조언은 하지 마세요. 한국어, 마크다운 기호(#, *, 표) 없이 일반 문장으로.`;

const clip = (value, max) => String(value ?? "").slice(0, max);

function buildPrompt(body) {
  const level = LEVELS[body.level] ?? LEVELS.intermediate;
  const metrics = Array.isArray(body.metrics) ? body.metrics.slice(0, 12) : [];
  const lines = metrics.map((m, i) =>
    `${i + 1}. [${clip(m.key, 10)}] ${clip(m.title, 40)} | 기준 ${clip(m.refText, 20)} | 내 영상 ${clip(m.mineText, 20)} | ${m.close ? "비슷함" : "차이 있음"}${
      m.close ? "" : ` | 규칙 기반 힌트: ${clip(m.advice, 200)}`
    }`,
  );
  return `스윙 종류: ${clip(body.swingLabel, 10)}\n사용자 수준: ${level}\n\n비교 결과:\n${lines.join("\n")}`;
}

// 대화 요청 → LLM에 보낼 메시지 목록 (비교 결과를 첫 메시지로 넣고, 최근 대화만 유지)
function buildChatMessages(body) {
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-10)
    .map((m) => ({ role: m.role, content: clip(m.content, 1500) }));
  while (history.length && history[0].role !== "user") history.shift(); // 첫 메시지는 사용자여야 한다
  if (history.length === 0 || history[history.length - 1].role !== "user") return null;
  const summary = clip(body.summary, 1500).trim();
  const context = `[비교 결과 — 이후 대화의 근거]\n${buildPrompt(body)}${summary ? `\n\n[앞서 제공한 총평]\n${summary}` : ""}`;
  history[0] = { role: "user", content: `${context}\n\n[사용자 질문]\n${history[0].content}` };
  return history;
}

// 이미지+글 조각 → 서비스별 메시지 형식
const IMAGE_RE = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/;
function buildVisionMessage(provider, body) {
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 30);
  const sceneText = clip(body.sceneText, 4000).trim();
  const parts = [{ type: "text", text: buildPrompt(body) + (sceneText ? `\n\n장면별 계산 수치:\n${sceneText}` : "") + `\n\n아래는 장면 이미지 ${images.length}장입니다.` }];
  for (const image of images) {
    const match = IMAGE_RE.exec(String(image.dataUrl ?? ""));
    if (!match || image.dataUrl.length > 1_500_000) continue;
    parts.push({ type: "text", text: `[${clip(image.label, 80)}]` });
    parts.push(
      provider === "anthropic"
        ? { type: "image", source: { type: "base64", media_type: `image/${match[1]}`, data: match[2] } }
        : { type: "image_url", image_url: { url: image.dataUrl } },
    );
  }
  return parts.length > 1 ? [{ role: "user", content: parts }] : null;
}

// ---------- 설정 저장 ----------
function readSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    return typeof raw === "object" && raw ? raw : {};
  } catch {
    return {};
  }
}
function writeSettings(settings) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), { encoding: "utf8", mode: 0o600 });
}

const isLoopbackHost = (host) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
// 로컬·사설망 주소(Ollama 등을 다른 PC에서 돌리는 경우 포함)
const isPrivateHost = (host) =>
  isLoopbackHost(host) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith(".local");
const isLocalRequest = (req) => {
  const addr = req.socket.remoteAddress ?? "";
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
};

// 기본 주소(https://서비스/v1)만 넣어도 실제 호출 주소(/chat/completions, /messages)로 보정한다
function fullEndpoint(provider, text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { return String(text); }
  const path = url.pathname.replace(/\/+$/, "");
  if (provider === "openai") {
    if (!/\/completions$/.test(path)) url.pathname = `${path}/chat/completions`;
  } else if (!/\/messages$/.test(path)) {
    url.pathname = /\/v\d+$/.test(path) ? `${path}/messages` : `${path}/v1/messages`;
  }
  return url.toString();
}

function parseApiUrl(text) {
  try {
    const url = new URL(String(text).trim());
    if (url.protocol === "https:" || (url.protocol === "http:" && isPrivateHost(url.hostname))) return url;
  } catch { /* 아래에서 null */ }
  return null;
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readBody(req, max = 60_000) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > max) { reject(new Error("요청이 너무 커요.")); req.destroy(); }
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

export default function coachApi() {
  let env = {};

  // 저장된 설정 > .env > 기본값 순으로 적용
  const resolve = () => {
    const saved = readSettings();
    const provider = PROVIDERS[saved.provider] ? saved.provider : "anthropic";
    const base = PROVIDERS[provider];
    const fromEnv = provider === "anthropic" ? (env.ANTHROPIC_API_KEY ?? "").trim() : "";
    return {
      provider,
      url: fullEndpoint(provider, saved.url || base.url),
      model: saved.model || (provider === "anthropic" ? env.ANTHROPIC_MODEL || base.model : base.model),
      apiKey: (saved.apiKey ?? "").trim() || fromEnv,
    };
  };
  const isEnabled = (cfg) => {
    const parsed = parseApiUrl(cfg.url);
    if (!parsed || !cfg.model && cfg.provider === "openai") return false;
    // 키 없이 쓰는 로컬 모델(Ollama 등)은 openai 호환 + 로컬 주소일 때만 허용
    return Boolean(cfg.apiKey) || (cfg.provider === "openai" && isPrivateHost(parsed.hostname));
  };

  async function callLlm(cfg, system, messages, maxTokens = 1200) {
    const headers = { "content-type": "application/json" };
    let payload;
    if (cfg.provider === "anthropic") {
      headers["x-api-key"] = cfg.apiKey;
      headers["anthropic-version"] = "2023-06-01";
      payload = { model: cfg.model, max_tokens: maxTokens, system, messages };
    } else {
      if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
      payload = {
        model: cfg.model,
        messages: [{ role: "system", content: system }, ...messages],
      };
    }
    const response = await fetch(cfg.url, { method: "POST", headers, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = result?.error?.message ?? `HTTP ${response.status}`;
      const authFailed = response.status === 401 || response.status === 403;
      throw new Error(authFailed ? "API 키가 올바르지 않거나 권한이 없어요. 설정을 확인해 주세요." : `AI 코치 호출 실패: ${reason}`);
    }
    const text = cfg.provider === "anthropic"
      ? (result.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n")
      : result.choices?.[0]?.message?.content ?? "";
    return String(text).trim() || "응답이 비어 있어요.";
  }

  const handler = (req, res, next) => {
    const pathname = (req.url ?? "").split("?")[0];

    if (pathname === "/api/coach/settings" && req.method === "GET") {
      const cfg = resolve();
      return sendJson(res, 200, {
        provider: cfg.provider,
        url: cfg.url,
        model: cfg.model,
        hasKey: Boolean(cfg.apiKey),
        keyHint: cfg.apiKey ? `…${cfg.apiKey.slice(-4)}` : "",
        enabled: isEnabled(cfg),
        canEdit: isLocalRequest(req), // 설정 변경은 서버를 켠 노트북에서만 허용
        providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, url: v.url, model: v.model }])),
      });
    }

    if (pathname === "/api/coach/settings" && req.method === "POST") {
      (async () => {
        if (!isLocalRequest(req)) return sendJson(res, 403, { error: "설정은 서버를 실행한 노트북에서만 바꿀 수 있어요." });
        let body;
        try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: "잘못된 요청이에요." }); }

        const provider = PROVIDERS[body.provider] ? body.provider : "anthropic";
        const url = parseApiUrl(body.url || PROVIDERS[provider].url);
        if (!url) return sendJson(res, 400, { error: "API 주소는 https:// 로 시작해야 해요. (내 PC·같은 네트워크의 로컬 모델은 http:// 가능)" });

        const prev = readSettings();
        const next = { provider, url: fullEndpoint(provider, url.toString()), model: clip(body.model, 100).trim(), apiKey: prev.apiKey ?? "" };
        if (body.clearKey) next.apiKey = "";
        else if (typeof body.apiKey === "string" && body.apiKey.trim()) next.apiKey = body.apiKey.trim();
        // 주소(호스트)가 바뀌면 이전 키를 새 서버로 보내지 않도록 키를 다시 입력받는다
        const prevHost = (() => { try { return new URL(prev.url || PROVIDERS[prev.provider]?.url || "").host; } catch { return ""; } })();
        if (prevHost && prevHost !== url.host && !(typeof body.apiKey === "string" && body.apiKey.trim())) next.apiKey = "";

        writeSettings(next);
        const cfg = resolve();
        return sendJson(res, 200, { ok: true, enabled: isEnabled(cfg), hasKey: Boolean(cfg.apiKey), keyHint: cfg.apiKey ? `…${cfg.apiKey.slice(-4)}` : "" });
      })().catch((e) => sendJson(res, 500, { error: e.message }));
      return undefined;
    }

    if (pathname === "/api/coach/status" && req.method === "GET") {
      return sendJson(res, 200, { enabled: isEnabled(resolve()) });
    }

    if (pathname === "/api/coach/vision" && req.method === "POST") {
      (async () => {
        const cfg = resolve();
        if (!isEnabled(cfg)) {
          return sendJson(res, 503, { error: "AI 코치 설정이 필요해요. 화면 아래 'AI 코치 설정'에서 API 주소·모델·키를 입력해 주세요." });
        }
        let body;
        try { body = JSON.parse(await readBody(req, 25_000_000)); } catch { return sendJson(res, 400, { error: "잘못된 요청이에요. (이미지가 너무 크면 장면 수를 줄여 보세요)" }); }
        const messages = buildVisionMessage(cfg.provider, body);
        if (!messages || !Array.isArray(body.metrics) || body.metrics.length === 0) {
          return sendJson(res, 400, { error: "장면 이미지와 비교 결과가 필요해요." });
        }
        try {
          return sendJson(res, 200, { text: await (body.mode === "scenes" ? callLlm(cfg, SCENE_SYSTEM, messages, 2500) : callLlm(cfg, VISION_SYSTEM, messages)) });
        } catch (e) {
          return sendJson(res, 502, { error: e.message });
        }
      })().catch((e) => sendJson(res, 500, { error: `AI 시각 분석 호출에 실패했어요: ${e.message}` }));
      return undefined;
    }

    if (pathname === "/api/coach/chat" && req.method === "POST") {
      (async () => {
        const cfg = resolve();
        if (!isEnabled(cfg)) {
          return sendJson(res, 503, { error: "AI 코치 설정이 필요해요. 화면 아래 'AI 코치 설정'에서 API 주소·모델·키를 입력해 주세요." });
        }
        let body;
        try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: "잘못된 요청이에요." }); }
        const messages = buildChatMessages(body);
        if (!messages || !Array.isArray(body.metrics) || body.metrics.length === 0) {
          return sendJson(res, 400, { error: "질문과 비교 결과가 필요해요." });
        }
        try {
          return sendJson(res, 200, { text: await callLlm(cfg, CHAT_SYSTEM, messages) });
        } catch (e) {
          return sendJson(res, 502, { error: e.message });
        }
      })().catch((e) => sendJson(res, 500, { error: `AI 코치 호출에 실패했어요: ${e.message}` }));
      return undefined;
    }

    if (pathname !== "/api/coach" || req.method !== "POST") return next();

    (async () => {
      const cfg = resolve();
      if (!isEnabled(cfg)) {
        return sendJson(res, 503, { error: "AI 코치 설정이 필요해요. 화면 아래 'AI 코치 설정'에서 API 주소·모델·키를 입력해 주세요." });
      }
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: "잘못된 요청이에요." }); }
      if (!Array.isArray(body.metrics) || body.metrics.length === 0) {
        return sendJson(res, 400, { error: "비교 결과가 없어요." });
      }
      try {
        return sendJson(res, 200, { text: await callLlm(cfg, SYSTEM, [{ role: "user", content: buildPrompt(body) }]) });
      } catch (e) {
        return sendJson(res, 502, { error: e.message });
      }
    })().catch((e) => sendJson(res, 500, { error: `AI 코치 호출에 실패했어요: ${e.message}` }));
    return undefined;
  };

  return {
    name: "ai-coach",
    configResolved(config) { env = loadEnv(config.mode, config.root, ""); },
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

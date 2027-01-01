/**
 * 해수골프 v2 클라우드 프록시 — Google Apps Script 웹앱 (Code.gs) · 2026-12-31 v3.1 (1분 스피치 회원 메모 앵무새 읽기 제거 → 생각 오류·메커니즘·영상 문제 인과로 열기)
 * ------------------------------------------------------------------
 * 앱(WebView https://localhost) ── POST (Content-Type: text/plain, 몸통 JSON에 token) ──▶ 이 웹앱
 *   1) JSON 파싱 · token 상수시간 비교(Properties APP_TOKEN)
 *   2) 분당 요청 상한(캐시, 30/분) · 일일 상한(스크립트 속성 DAILY_CAP, 기본 100콜)
 *   3) 단계별 시스템 프롬프트(prompts.gs 상수) + 요청으로 Gemini 본문 조립
 *   4) UrlFetchApp → generativelanguage.googleapis.com ... :generateContent?key=GEMINI_API_KEY
 *   5) usage · 원가 계산 → 사용 로그 시트 한 줄 → {ok:true, stage, data, usage, costKrw}
 *
 * 계약 (앱 ↔ 프록시) — proto/proxy.py 와 동일
 *   요청 cut   : {v:2, endpoint:"cut", token, promptV:"2.2", view:"side"|"front", leftHanded:false,
 *                 clip:{t0,fps,n}, cues:"<시간 단서 표>", member:{pseudo, gender},
 *                 frames:[{i, t, mime, b64} × n]}
 *   요청 judge : {v:2, endpoint:"judge", token, promptV:"2.9", view, leftHanded, clip, lang:"ko"|"en",
 *                 cuts:[{no, frame, t} × 11], poseSummary:"<말로 쓴 포즈 요약>", member:{pseudo,gender},
 *                 memo:{think,how,heart,body,bodyState} (v2.6 2026-12-30 — 회원 메모 4줄, 있을 때만),
 *                 frames:[{no, frame, t, mime, b64} × 11]}
 *                 · lang (2026-12-26): 스피치 두 편(speech.script·speech.outro)의 언어. "en" 이면 영어,
 *                   그 밖의 값(ko·vi·th·fil·ja·목록 밖·없음)은 모두 한국어로 기본 처리한다(normSpeechLang_).
 *                   판정·문구(verdict·why·how·glance·cause·prescription)는 lang 과 상관없이 한국어.
 *   응답 성공  : {ok:true, stage:"cut"|"judge", model, promptV, lang?, data:{...}, usage:{...}, costKrw}
 *                 · lang 은 judge 성공 응답에만 붙는 되돌림 값("ko"|"en") — 실제로 적용된 스피치 언어.
 *   응답 실패  : {ok:false, error:"unauthorized|bad_request|too_large|busy|daily_cap|auth|upstream|config",
 *                 message, retryable}
 *
 *   요청 trace (v3.3, 2027-01-02): {v:2, endpoint:"trace", token, promptV:"3.3", view, leftHanded, no:1..11, arm:"left"|"right", frames:[{mime, b64} × 1]}
 *     → 그 컷 프레임 이미지 1장에서 보이는 **왼팔·오른팔 각각**·샤프트(그립·헤드)·머리 원 좌표(0~1000) {ok:true, stage:"trace", data:{arms:{left,right}, shaft, head}, usage, costKrw}
 *       (v3.2 이하 promptV 는 한 팔 data:{arm, shaft, head} 그대로)
 *   요청 tts   : {v:3, endpoint:"tts", token, lang:"ko"|"en"|"ja"|"vi"|"th"|"fil", gender:"male"|"female"|null,
 *                 text:"<읽을 원고, 1500자 이하>", kind:"speech"|"outro"(선택, 기록용)}
 *                 · v2.5 (2026-12-28) — 1분 스피치·마무리 스피치를 폰 TTS 대신 Gemini TTS(클라우드)로 읽는다.
 *                 · 목소리 규칙: 남성 회원 → 여성 목소리, 여성 회원 → 남성 목소리. gender 가 없으면 여성 목소리(기본).
 *                   언어별 목소리는 TTS_VOICES 표. 스크립트 속성 TTS_VOICE_<언어>_<F|M> 로 덮어쓸 수 있다.
 *                 · 하루 호출 수는 DAILY_CAP(기본 100) 안에서 cut/judge/refine 과 함께 센다.
 *   응답 tts   : {ok:true, stage:"tts", model, lang, voice, mime:"audio/mpeg", audioB64:"<mp3 base64>",
 *                 bytes, usage:{promptTokenCount, candidatesTokenCount, ...}, costKrw}
 *                 · mp3 44.1kHz 128kbps 모노(약 1분에 1MB). 같은 문장 캐시는 앱이 한다.
 *
 * 보안
 *   · GEMINI_API_KEY 는 스크립트 속성에만 둔다. 앱(APK)에는 절대 넣지 않는다.
 *   · 프레임 이미지는 메모리에서 읽고 버린다 — 어디에도 저장·로그하지 않는다.
 *   · 로그 시트에는 날짜·endpoint·view·토큰 수·원가·ok·ms 만 남긴다(token·이미지·회원 정보 없음).
 *   · 스크립트 속성: GEMINI_API_KEY(필수) · APP_TOKEN(필수) · DAILY_CAP(기본 100) ·
 *                    MODEL(기본 gemini-3.1-flash-lite) · LOG_SHEET_ID(선택, 없으면 자동 생성) ·
 *                    MEDIA_RESOLUTION(선택: LOW, 비우면 기본)
 */

var MODEL_DEFAULT = 'gemini-helium';
var PRICE_IN_PER_M = 1.50;    // USD / 1M tokens (gemini-helium, 2026-12-27 확인)
var PRICE_OUT_PER_M = 7.50;
var THINKING_LEVEL = 'low';   // v2.4 — thinkingLevel (minimal|low|medium|high)
var FX_KRW = 1335.0;
var MAX_BODY = 10 * 1024 * 1024;   // 10MB (cut 1.2MB · judge 1.7MB → 여유)
var RATE_PER_MIN = 30;
var LOG_SHEET_NAME = '해수골프_v2_클라우드_사용로그';
var LOG_HEADER = ['ts_kst', 'endpoint', 'view', 'ok', 'error', 'promptTokenCount', 'candidatesTokenCount',
  'costKrw', 'ms', 'model', 'promptV', 'frames', 'bytes'];

/* ── v2.5 (2026-12-28) 클라우드 TTS — 1분 스피치·마무리 스피치 목소리 교체 ──────────────
   · 모델: Gemini 3.8 Flash TTS (gemini-3.8-flash-tts) — unary generateContent 가 mp3 를 돌려준다.
   · 목소리: Gemini TTS Extended Voice Library 의 언어별 원어민 목소리(한국어·일본어·베트남어·태국어·필리핀어),
             영어는 사전 제공(prebuilt) 목소리.
   · 규칙(2026-12-23 확정): 남성 회원 → 여성 목소리 · 여성 회원 → 남성 목소리 · 성별을 모르면 여성 목소리(기본).
     TTS_VOICES[lang].female = 남성 회원에게 읽어 주는 목소리, .male = 여성 회원에게 읽어 주는 목소리.
   · 원가(2026-12-28 확인): 입력 $0.50/1M text tokens · 출력 $9.00/1M audio tokens(2026-12-31 까지 프로모션).
     2027-01-01 부터는 $1.00 / $18.00. 25 audio tokens ≈ 1초. 1분 스피치 실측 63~76초 · 1,574~1,898토큰 · 19~23원.
   · 스크립트 속성으로 덮어쓸 수 있다: TTS_MODEL(기본 gemini-3.8-flash-tts) ·
     TTS_VOICE_<언어>_<F|M> 예) TTS_VOICE_KO_F=ko-kr-assistant-11 (F=남성 회원용 여성 목소리, M=여성 회원용 남성 목소리) */
var TTS_MODEL_DEFAULT = 'gemini-3.8-flash-tts';
var TTS_PRICE_IN_PROMO = 0.50;   // USD / 1M text tokens (2026-12-31 까지)
var TTS_PRICE_OUT_PROMO = 9.00;  // USD / 1M audio tokens (2026-12-31 까지)
var TTS_PRICE_IN_STD = 1.00;     // 2027-01-01 부터
var TTS_PRICE_OUT_STD = 18.00;
var TTS_MAX_TEXT = 1500;         // 앱 1분 스피치 350~450자 · 여유 있게
/* v2.5.3 (2026-12-29) — 3차 후보 '빠릿한 연결형' 말투(가볍고 가늘고 빠릿하게 이어지는 톤). 2026-12-29 3차 비교(results.json brisk_A)의 01_ko-kr-assistant-11 에 쓴 style 문자열과 글자까지 같게 유지한다. */
var TTS_STYLE = 'Brisk, bright, light and natural everyday Korean conversational tone — a feminine young Korean woman in her mid-20s talking quickly, clearly and cheerfully to a student she knows well. Delicate, slender, girlish voice — thin, soft, light and airy, high and clear, with no thickness, depth, chesty resonance, huskiness or any masculine undertone. Lively and buoyant, energetic but plain and unforced — crisp, articulate Korean honorific speech (존댓말) where every phrase connects immediately to the next: quick, snappy, well-paced rhythm, steady momentum, short breaths, no long pauses, never slow, drawling, grave or solemn. Warm and friendly like a real person chatting, not performing. NO exaggeration, NO overacting, NO forced laughter, NO announcer voice, NO broadcaster or theatrical intonation, NO script reading, NO sing-song influencer tone.';
var TTS_VOICES = {
  ko:  { female: 'ko-kr-assistant-11', male: 'ko-kr-tutor-9' },
  en:  { female: 'Leda', male: 'Puck' },
  ja:  { female: 'ja-jp-csagent-11', male: 'ja-jp-advisor-10' },
  vi:  { female: 'vi-vn-assistant-4', male: 'vi-vn-assistant-5' },
  th:  { female: 'th-th-podcaster-1', male: 'th-th-storyteller-1' },
  fil: { female: 'fil-ph-assistant-1', male: 'fil-ph-assistant-2' }
};

/* ── 진입점 ─────────────────────────────────────────────── */
function doGet(e) {
  return jsonOut_({ ok: true, service: 'haesu-cloud-v2-proxy', mode: 'live', time: new Date().toISOString() });
}

function doPost(e) {
  var t0 = Date.now();
  var logCtx = { endpoint: '', view: '', ok: false, error: '', pt: 0, ct: 0, cost: 0, model: '', pv: '', frames: 0, bytes: 0 };
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: 'bad_request', message: 'no body', retryable: false });
    }
    var raw = e.postData.contents;
    logCtx.bytes = raw.length;
    if (raw.length > MAX_BODY) {
      return jsonOut_({ ok: false, error: 'too_large', message: 'body > ' + MAX_BODY, retryable: false });
    }
    var req;
    try { req = JSON.parse(raw); } catch (err) {
      return jsonOut_({ ok: false, error: 'bad_request', message: 'invalid json', retryable: false });
    }
    if (!req || typeof req !== 'object') {
      return jsonOut_({ ok: false, error: 'bad_request', message: 'not object', retryable: false });
    }
    var expected = prop_('APP_TOKEN', '');
    if (!expected || typeof req.token !== 'string' || !constTimeEq_(req.token, expected)) {
      logCtx.error = 'unauthorized'; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'unauthorized', message: 'token mismatch', retryable: false });
    }
    var endpoint = req.endpoint;
    if (endpoint !== 'cut' && endpoint !== 'judge' && endpoint !== 'refine' && endpoint !== 'tts' && endpoint !== 'trace') {
      return jsonOut_({ ok: false, error: 'bad_request', message: 'bad endpoint', retryable: false });
    }
    logCtx.endpoint = endpoint;
    if (endpoint === 'tts') {
      logCtx.view = ttsLang_(req.lang);
      logCtx.frames = 0;
      logCtx.pv = 'tts';
    } else if (endpoint === 'trace') {
      logCtx.view = String(req.view || '');
      logCtx.frames = (req.frames && req.frames.length) || 0;
      logCtx.pv = 'trace';
    } else {
      logCtx.view = String(req.view || '');
      logCtx.frames = (req.frames && req.frames.length) || 0;
      logCtx.pv = String(req.promptV || '2.4');
    }

    var bad = (endpoint === 'tts') ? validateTts_(req) : validateReq_(endpoint, req);
    if (bad) {
      logCtx.error = bad; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'bad_request', message: bad, retryable: false });
    }

    /* 분당 상한 */
    var cache = CacheService.getScriptCache();
    var minuteKey = 'rl_' + Math.floor(Date.now() / 60000);
    var cur = Number(cache.get(minuteKey) || 0);
    if (cur >= RATE_PER_MIN) {
      logCtx.error = 'busy'; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'busy', message: 'per-minute limit', retryable: true });
    }
    cache.put(minuteKey, String(cur + 1), 120);

    /* 일일 상한 (스크립트 잠금 안에서 카운트) */
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    var dayKey = 'cnt_' + kstDate_();
    var dailyCap = Number(prop_('DAILY_CAP', '100'));
    var today = Number(props_().getProperty(dayKey) || 0);
    if (!(dailyCap > 0)) dailyCap = 100;
    if (today >= dailyCap) {
      lock.releaseLock();
      logCtx.error = 'daily_cap'; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'daily_cap', message: 'daily cap reached', retryable: false });
    }
    props_().setProperty(dayKey, String(today + 1));
    lock.releaseLock();

    var apiKey = prop_('GEMINI_API_KEY', '');
    if (!apiKey) {
      return jsonOut_({ ok: false, error: 'config', message: 'GEMINI_API_KEY missing', retryable: false });
    }
    if (endpoint === 'tts') return handleTts_(req, apiKey, logCtx, t0);
    var model = prop_('MODEL', MODEL_DEFAULT);
    logCtx.model = model;
    /* v3.1 (2026-12-31 밤) — 2.6→v2.6 · 2.7→v2.7 · 2.8→v2.8 · 2.9→v2.9(보관) · 3.0→v3.0(보관) · 그 밖(3.1)·없음→v3.1(PROMPT_STAGE_B) */
    /* v3.3 (2027-01-02) — trace: pvB '3.3' → PROMPT_TRACE_V2(두 팔) · 그 밖 → PROMPT_TRACE(한 팔, 보관)
       judge: pvB '3.3' → PROMPT_STAGE_B_V33 · '3.2' → V32 · … · 그 밖 → PROMPT_STAGE_B(v3.1)
       cut: PROMPT_STAGE_A = stageA v2.5 (템포 규칙, 2027-01-02 — 모든 앱 버전 공통) */
    var pvB = String(req.promptV || '');
    /* v1.6.25 (2027-01-02) — 새 프롬프트(stageA v2.5 · stageB v3.3 · trace v2)는 별도 파일 prompts_v33.gs 에도 들어간다.
       있으면 그것을 쓰고, 없으면(로컬 시험·옛 배포) prompts.gs 쪽 상수로 내려간다 — typeof 로 안전하게 확인한다. */
    var HAS_A25 = (typeof PROMPT_STAGE_A_V25 !== 'undefined'), HAS_B33 = (typeof PROMPT_STAGE_B_V33 !== 'undefined'), HAS_TR2 = (typeof PROMPT_TRACE_V2 !== 'undefined');
    var sysPrompt = endpoint === 'trace' ? ((pvB === '3.3' && HAS_TR2) ? PROMPT_TRACE_V2 : PROMPT_TRACE) : (endpoint === 'cut' ? (HAS_A25 ? PROMPT_STAGE_A_V25 : PROMPT_STAGE_A) : (endpoint === 'judge'
      ? (pvB === '2.6' ? PROMPT_STAGE_B_V26
        : pvB === '2.7' ? PROMPT_STAGE_B_V27
        : pvB === '2.8' ? PROMPT_STAGE_B_V28
        : pvB === '2.9' ? PROMPT_STAGE_B_V29
        : pvB === '3.0' ? PROMPT_STAGE_B_V30
        : pvB === '3.2' ? PROMPT_STAGE_B_V32
        : pvB === '3.3' ? (HAS_B33 ? PROMPT_STAGE_B_V33 : PROMPT_STAGE_B) : PROMPT_STAGE_B)
      : (Number(req.no) === 11 ? PROMPT_REFINE_11 : PROMPT_REFINE_05)));
    var body = buildBody_(endpoint, req, sysPrompt, prop_('MEDIA_RESOLUTION', ''));

    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) +
      ':generateContent?key=' + encodeURIComponent(apiKey);
    var out = callGemini_(url, body, endpoint, model);
    if (out.ok) {
      logCtx.ok = true; logCtx.pt = out.usage.promptTokenCount || 0; logCtx.ct = out.usage.candidatesTokenCount || 0;
      logCtx.cost = out.costKrw;
      if (endpoint === 'judge') out.lang = normSpeechLang_(req.lang);
      logRow_(logCtx, t0);
      return jsonOut_(out);
    }
    logCtx.error = out.error; logRow_(logCtx, t0);
    return jsonOut_(out);
  } catch (err) {
    logCtx.error = 'exception';
    try { logRow_(logCtx, t0); } catch (e2) {}
    return jsonOut_({ ok: false, error: 'upstream', message: String(err && err.message || err).slice(0, 200), retryable: true });
  }
}

/* ── 도우미 ─────────────────────────────────────────────── */
function props_() { return PropertiesService.getScriptProperties(); }
function prop_(k, dflt) {
  var v = props_().getProperty(k);
  return (v === null || v === undefined || v === '') ? dflt : v;
}
function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function kstDate_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); }
function constTimeEq_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  var n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  }
  return diff === 0;
}
function krwOf_(usage) {
  var i = Number(usage.promptTokenCount || 0);
  var c = Number(usage.cachedContentTokenCount || 0);
  var o = Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0);
  return Math.round(((i - c) * PRICE_IN_PER_M + c * PRICE_IN_PER_M * 0.1 + o * PRICE_OUT_PER_M) / 1e6 * FX_KRW * 100) / 100;
}
/* 스피치 언어 (2026-12-26): 지금은 en 만 따로, 그 밖은 모두 ko 로 기본 처리 */
function normSpeechLang_(x) {
  return String(x == null ? '' : x).trim().toLowerCase() === 'en' ? 'en' : 'ko';
}
function parseJsonText_(t) {
  t = String(t || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  var i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) throw new Error('no json object');
  return JSON.parse(t.slice(i, j + 1));
}

/* ── v2.5 클라우드 TTS ─────────────────────────────────────────────── */
function ttsLang_(x) {
  var s = String(x == null ? '' : x).trim().toLowerCase();
  if (s === 'en' || s.indexOf('en-') === 0) return 'en';
  if (s === 'ja' || s.indexOf('ja-') === 0 || s === 'jp') return 'ja';
  if (s === 'vi' || s.indexOf('vi-') === 0) return 'vi';
  if (s === 'th' || s.indexOf('th-') === 0) return 'th';
  if (s === 'fil' || s === 'tl' || s.indexOf('fil-') === 0 || s.indexOf('tl-') === 0) return 'fil';
  return 'ko';
}
function ttsVoiceOf_(lang, gender) {
  var g = String(gender == null ? '' : gender).trim().toLowerCase();
  var isFemaleMember = (g === 'female' || g === 'f' || g === 'woman' || g === '여' || g === '여성');
  var slot = isFemaleMember ? 'M' : 'F';
  var ov = prop_('TTS_VOICE_' + lang.toUpperCase() + '_' + slot, '');
  if (ov) return ov;
  var t = TTS_VOICES[lang] || TTS_VOICES.ko;
  return isFemaleMember ? t.male : t.female;
}
function validateTts_(req) {
  if (typeof req.text !== 'string' || !req.text.replace(/\s+/g, '')) return 'no_text';
  if (req.text.length > TTS_MAX_TEXT) return 'text_too_long_' + req.text.length;
  return '';
}
function ttsBody_(text, voice) {
  return {
    contents: [{ role: 'user', parts: [{ text: text, speech_metadata: { style: TTS_STYLE } }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { voice: voice } },
      responseFormat: { audio: { mimeType: 'AUDIO_MP3', sampleRate: 44100 } }
    }
  };
}
function ttsRates_(model) {
  var y = Number(Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy'));
  var lite = String(model || '').indexOf('flash-lite') >= 0;
  if (y >= 2027) return lite ? { i: TTS_PRICE_IN_STD, o: 12.00 } : { i: TTS_PRICE_IN_STD, o: TTS_PRICE_OUT_STD };
  return lite ? { i: TTS_PRICE_IN_PROMO, o: 6.00 } : { i: TTS_PRICE_IN_PROMO, o: TTS_PRICE_OUT_PROMO };
}
function krwOfTts_(usage, model) {
  var r = ttsRates_(model);
  var i = Number(usage.promptTokenCount || 0);
  var o = Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0);
  return Math.round((i * r.i + o * r.o) / 1e6 * FX_KRW * 100) / 100;
}
function handleTts_(req, apiKey, logCtx, t0) {
  var lang = ttsLang_(req.lang);
  var voice = ttsVoiceOf_(lang, req.gender);
  var model = prop_('TTS_MODEL', TTS_MODEL_DEFAULT);
  logCtx.view = lang; logCtx.pv = voice; logCtx.model = model;
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) +
    ':generateContent?key=' + encodeURIComponent(apiKey);
  var payload = JSON.stringify(ttsBody_(String(req.text).trim(), voice));
  var last = '';
  for (var attempt = 1; attempt <= 2; attempt++) {
    var resp;
    try {
      resp = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: payload, muteHttpExceptions: true });
    } catch (err) {
      last = 'fetch:' + String(err && err.message || err).slice(0, 120);
      if (attempt === 1) { Utilities.sleep(1500); continue; }
      logCtx.error = 'upstream'; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'upstream', message: last, retryable: true });
    }
    var code = resp.getResponseCode();
    var txt = resp.getContentText();
    if (code !== 200) {
      last = 'gemini HTTP ' + code + ' ' + String(txt || '').slice(0, 160);
      if ((code === 429 || code === 500 || code === 503) && attempt === 1) { Utilities.sleep(4000); continue; }
      var errId = code === 429 ? 'busy' : ((code === 401 || code === 403) ? 'auth' : 'upstream');
      logCtx.error = errId; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: errId, message: 'gemini HTTP ' + code, retryable: (code === 429 || code >= 500) });
    }
    try {
      var j = JSON.parse(txt);
      var cand = j.candidates && j.candidates[0];
      var parts = (cand && cand.content && cand.content.parts) || [];
      var audio = null;
      for (var i = 0; i < parts.length; i++) { if (parts[i].inlineData && parts[i].inlineData.data) audio = parts[i].inlineData; }
      if (!audio) {
        logCtx.error = 'no_audio'; logRow_(logCtx, t0);
        return jsonOut_({ ok: false, error: 'upstream', message: 'no audio in response', retryable: true });
      }
      var usage = j.usageMetadata || {};
      var cost = krwOfTts_(usage, model);
      logCtx.ok = true; logCtx.pt = usage.promptTokenCount || 0; logCtx.ct = usage.candidatesTokenCount || 0;
      logCtx.cost = cost; logCtx.model = j.modelVersion || model;
      logRow_(logCtx, t0);
      return jsonOut_({ ok: true, stage: 'tts', model: j.modelVersion || model, lang: lang, voice: voice,
        mime: audio.mimeType || 'audio/mpeg', audioB64: audio.data, bytes: Math.floor(audio.data.length * 3 / 4),
        usage: usage, costKrw: cost });
    } catch (err2) {
      last = 'parse:' + String(err2 && err2.message || err2).slice(0, 120);
      logCtx.error = 'upstream'; logRow_(logCtx, t0);
      return jsonOut_({ ok: false, error: 'upstream', message: last, retryable: true });
    }
  }
  logCtx.error = 'upstream'; logRow_(logCtx, t0);
  return jsonOut_({ ok: false, error: 'upstream', message: last, retryable: true });
}

/* v2.6 (2026-12-30) — 회원 메모 4줄(생각·방법·마음·몸) → 판정 프롬프트 블록.
   값이 하나도 없으면 빈 문자열(프롬프트에 아무것도 붙이지 않는다 — 지어내지 않게). */
function memoBlock_(m) {
  if (!m || typeof m !== 'object') return '';
  function mv_(x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, 300); }
  var think = mv_(m.think), how = mv_(m.how), heart = mv_(m.heart), body = mv_(m.body), bs = mv_(m.bodyState);
  if (bs === 'hard' || bs === 'no') body = body || '불편하다고 답함(몸 상태 나쁨)';
  else if (bs === 'ok' && !body) body = '괜찮다고 답함';
  if (!think && !how && !heart && !body) return '';
  /* v2.9 (2026-12-31 프로 재지시) — 줄 순서를 생각 → 마음 → 방법 → 몸 상태로 바꾸고, 이 블록을 판정 본문 맨 앞에 둔다. */
  return '\n[회원이 앱 첫 화면 질문 4줄에 직접 적거나 말한 내용 — 회원의 생각·마음·방법·몸 상태 · 이것을 가장 먼저 읽는다]\n' +
    '1. 생각(회원이 알고 있는 스윙 이론·생각): ' + (think || '(비어 있음)') + '\n' +
    '2. 마음(마음가짐): ' + (heart || '(비어 있음)') + '\n' +
    '3. 방법(지금까지 해온 방식): ' + (how || '(비어 있음)') + '\n' +
    '4. 몸 상태: ' + (body || '(비어 있음)') + '\n' +
    '이 내용은 회원이 한 말이다. 프롬프트 「반드시 지킬 레슨 순서」 1~5단계와 「회원 먼저 읽기」 순서대로 — 이 생각·마음·방법·몸 상태를 가장 먼저 읽어 이 사람을 파악하고(member_read) → 생각이 해수골프 기준과 어긋나면 생각을 먼저 바꿔 주고 → 그다음 컷에서 찾은 문제를 「이 사람이 이런 생각과 이런 마음과 이런 행동으로 인해서 이런 문제가 생겼구나」하는 인과로 풀고 → 해수 방식의 한 가지 해법으로 끝낸다. 회원의 말을 그대로 옮기지 말고 뜻을 살려 바꿔 쓴다. 회원이 적지 않은 생각·의도·느낌은 지어내지 않는다.';
}

/* v2.7 (2026-12-30) — 해수골프 이론 대목 검색: 회원 메모 4줄 + 촬영 방향에서 키워드를 뽑아
   prompts.gs 의 THEORY_KB(34개 대목)에서 점수가 높은 대목을 골라 프롬프트에 붙인다.
   (외부 검색 엔진 없이 Apps Script 안에서 도는 키워드 검색 — 정확도가 우선이라 길이 비용은 감수) */
function theoryBlock_(req) {
  if (typeof THEORY_KB === 'undefined' || !THEORY_KB || !THEORY_KB.length) return '';
  var m = req.memo || {};
  var memoText = [m.think, m.how, m.heart, m.body, m.bodyState === 'hard' ? '아파 불편 뻐근' : '']
    .map(function (x) { return String(x == null ? '' : x); }).join(' ').replace(/\s+/g, ' ');
  var viewText = req.view === 'front' ? '정면 정면' : '측면 측면';
  var all = (memoText + ' ' + viewText).toLowerCase();
  if (!memoText.trim()) return '';        /* 회원 메모가 없으면 이론 대목도 붙이지 않는다(영상만으로 판단 — 코어만) */
  var scored = [];
  for (var i = 0; i < THEORY_KB.length; i++) {
    var e = THEORY_KB[i];
    var sc = 0, hit = [];
    for (var k = 0; k < (e.k || []).length; k++) {
      var kw = String(e.k[k]).toLowerCase();
      if (!kw) continue;
      var pos = all.indexOf(kw);
      if (pos >= 0) {
        var inMemo = memoText.toLowerCase().indexOf(kw) >= 0;
        sc += inMemo ? 3 : 1;
        hit.push(e.k[k]);
        while (inMemo) { pos = all.indexOf(kw, pos + kw.length); if (pos < 0) break; sc += 1; }
        if (sc > 12) sc = 12;
      }
    }
    if (sc > 0) scored.push({ id: e.id, sc: sc, hit: hit, t: e.t });
  }
  if (!scored.length) return '';
  scored.sort(function (a, b) { return b.sc - a.sc; });
  var picked = [], total = 0, MAXC = 2400;
  for (var j = 0; j < scored.length && picked.length < 5; j++) {
    if (total + scored[j].t.length > MAXC && picked.length >= 2) break;
    picked.push(scored[j]); total += scored[j].t.length;
  }
  var lines = [];
  for (var q = 0; q < picked.length; q++) lines.push('- [' + picked[q].id + '] ' + picked[q].t);
  return '\n[이 회원에게 해당하는 해수골프 이론 대목 — 회원 메모·방향 키워드로 서버가 고른 것 · 판단 근거로 그대로 활용]\n' + lines.join('\n') + '\n';
}

/* v2.7 (2026-12-30) — 회원의 지난 기록(앱에 저장된 이전 회차 요약, 익명 — 실명 없음) 블록.
   클라이언트가 history:[{r, d, p, c, x}] 로 보낸 것(최대 4개). 서버에는 저장하지 않는다(그대로 통과). */
function historyBlock_(h) {
  if (!h || !(h instanceof Array) || !h.length) return '';
  function cv_(x, n) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n || 120); }
  var L = [];
  for (var i = 0; i < h.length && i < 4; i++) {
    var it = h[i] || {};
    var row = '- ' + (it.r ? it.r + '회차' : '이전') + (it.d ? '(' + cv_(it.d, 10) + ')' : '') + ':';
    if (it.p) row += ' 문제 — ' + cv_(it.p, 90) + ' /';
    if (it.c) row += ' 원인 — ' + cv_(it.c, 110) + ' /';
    if (it.x) row += ' 처방 — ' + cv_(it.x, 110);
    L.push(row.replace(/\s*\/\s*$/, ''));
  }
  if (!L.length) return '';
  return '\n[이 회원의 지난 기록 — 앱에 저장된 이전 회차 진단 요약(수치 없음 · 회원 식별 정보 없음)]\n' + L.join('\n') +
    '\n오늘 판정과 이어서 말한다 — 같은 문제면 달라진 점·그대로인 점을, 다른 문제면 오늘 문제에 집중한다. 이 기록에 없는 말은 지어내지 않는다.\n';
}

/* ── 요청 검증 (proto/proxy.py validate_req 와 같은 규칙) ── */
function validateReq_(stage, req) {
  if (req.view !== 'side' && req.view !== 'front') return 'bad_view';
  var clip = req.clip;
  if (stage !== 'trace' && (!clip || typeof clip !== 'object' || !('t0' in clip) || !('fps' in clip) || !('n' in clip))) return 'bad_clip';
  var fr = req.frames;
  if (!fr || !fr.length) return 'no_frames';
  if (stage === 'cut') {
    if (fr.length !== Number(clip.n)) return 'frames_' + fr.length + '_vs_clip_n_' + clip.n;
    for (var i = 0; i < fr.length; i++) {
      if (!fr[i] || typeof fr[i].b64 !== 'string' || fr[i].b64.length < 16) return 'bad_frame_b64';
    }
  } else if (stage === 'trace') {
    /* v3.2 (2027-01-01) — 컷 프레임 1장에서 「보이는」 팔·샤프트·머리 좌표(0~1000)를 받는다 */
    if (fr.length !== 1) return 'trace_frames_' + fr.length;
    if (!fr[0] || typeof fr[0].b64 !== 'string' || fr[0].b64.length < 16) return 'bad_frame_b64';
    if (req.no != null && !(Number(req.no) >= 1 && Number(req.no) <= 11)) return 'trace_bad_no';
  } else if (stage === 'refine') {
    if (req.no !== 5 && req.no !== 11) return 'bad_refine_no';
    if (fr.length < 6 || fr.length > 40) return 'refine_frames_' + fr.length;
    for (var r = 0; r < fr.length; r++) {
      if (!fr[r] || typeof fr[r].b64 !== 'string' || fr[r].b64.length < 16) return 'bad_frame_b64';
    }
  } else {
    var cuts = req.cuts;
    if (!cuts || cuts.length !== 11) return 'bad_cuts';
    if (fr.length !== 11) return 'judge_frames_' + fr.length;
    for (var k = 0; k < fr.length; k++) {
      if (!fr[k] || typeof fr[k].b64 !== 'string' || fr[k].b64.length < 16) return 'bad_frame_b64';
    }
  }
  return '';
}

/* ── Gemini 요청 본문 (run_stageA.py / proxy.py 와 같은 모양) ── */
function buildBody_(stage, req, sysPrompt, mediaResolution) {
  var parts, temp, maxout;
  if (stage === 'trace') {
    /* v3.2 (2027-01-01) — 골프 스윙 한 프레임에서 보이는 팔(어깨·팔꿈치·손목)·샤프트(그립·헤드)·머리 원 좌표.
       팔·샤프트 선은 관절 추정으로 짐작하지 않고 이 좌표로만 그린다(프로 지시: 「보이는 대로 선을 그어라」). */
    var tf = req.frames[0];
    var noT = (req.no != null) ? ('0' + Number(req.no)).slice(-2) : '--';
    var vTxt = (req.view === 'front') ? '정면' : '측면';
    var armTxt = (req.arm === 'left') ? '왼팔' : '오른팔';
    var trV2 = (String(req.promptV || '') === '3.3');
    var hT;
    if (trV2) {
      /* v3.3 (2027-01-02 프로 지시) — 「측면에 팔 라인이 안 그어졌다」: 한 팔만 물어 그 팔이 가려진 컷이 통째로 비었다.
         이제 **왼팔·오른팔을 각각 따로** 찍어 받고, 앱이 그 컷의 지정 팔(02~07 왼팔 · 08~11 오른팔)을 먼저,
         그 팔이 안 보이면 보이는 다른 팔을 그린다(없는 팔을 지어내지 않는다). */
      hT = '골프 스윙 ' + vTxt + ' 영상의 ' + noT + '번 컷 프레임 이미지 1장이다. 이 한 장 이미지에서 눈에 보이는 것을 찍어라.\n' +
        '1) **arms** — 회원의 **왼팔(left)** 과 **오른팔(right)** 을 각각 따로: 어깨 → 팔꿈치 → 손목(그립 잡은 손) 세 점. ' +
        '(회원 기준 왼쪽/오른쪽 팔이다. 정면 영상이면 화면 오른쪽이 회원의 왼쪽 팔. 이 컷에서 앱이 먼저 쓰려는 팔은 ' + armTxt + '이지만, **보이는 팔은 둘 다** 찍는다.) ' +
        '한쪽 팔이 몸에 가려져 안 보여도 다른 쪽 팔이 보이면 그것은 반드시 찍는다. 그 팔이 정말 안 보이면 visible=false 와 reason, 좌표는 [0,0].\n' +
        '2) **샤프트** — 그립 → 클럽 헤드 두 점. 이 프레임에서 보이면 찍고, 안 보이면 visible=false 와 reason.\n' +
        '3) **머리** 원 — center 와 radius(이미지 가로 폭 기준 0~1000).\n' +
        '좌표는 이미지 기준 정규화 0~1000 정수(x 왼쪽 0→오른쪽 1000, y 위 0→아래 1000). JSON 으로만 답하라.';
    } else {
      hT = '골프 스윙 ' + vTxt + ' 영상의 ' + noT + '번 컷 프레임 이미지 1장이다. 이 한 장 이미지에서 눈에 보이는 것을 찍어라.\n' +
        '1) 회원의 **' + armTxt + '** — 회원 자신의 ' + (req.arm === 'left' ? '왼' : '오른') + '쪽 팔(정면 영상이면 화면 오른쪽이 회원의 왼쪽이다): 어깨 → 팔꿈치 → 손목(그립 잡은 손) 세 점.\n' +
        '2) **샤프트** — 그립 → 클럽 헤드 두 점. 이 프레임에서 보이면 찍고, 안 보이면 visible=false 와 reason.\n' +
        '3) **머리** 원 — center 와 radius(이미지 가로 폭 기준 0~1000).\n' +
        '좌표는 이미지 기준 정규화 0~1000 정수(x 왼쪽 0→오른쪽 1000, y 위 0→아래 1000). JSON 으로만 답하라.';
    }
    parts = [{ text: hT }, { inline_data: { mime_type: tf.mime || 'image/jpeg', data: tf.b64 } }];
    temp = 0.0; maxout = 2048;
  } else if (stage === 'refine') {
    var rf = req.frames, no = Number(req.no);
    var nm = no === 5 ? '05 백스윙 탑' : '11 피니시';
    var wh = (req.win && req.win.length === 2) ? req.win : [0, 0];
    var rh = '촬영 방향: view=' + req.view + '. 아래는 고밀도 30fps 프레임 ' + rf.length + '장(0.033초 간격)이다. ' +
      '구간 t=' + Number(wh[0]).toFixed(2) + 's ~ ' + Number(wh[1]).toFixed(2) + 's.\n' +
      '1차(15fps) 후보 시각: ' + Number(req.cand_t || 0).toFixed(2) + 's — 참고용이다. 화면을 보고 ' + nm + '에 가장 정확히 맞는 프레임 하나를 고른다.';
    var rl = [rh];
    for (var q = 0; q < rf.length; q++) rl.push('frame ' + rf[q].i + ' — t=' + Number(rf[q].t).toFixed(2) + 's');
    parts = [{ text: rl.join('\n') }];
    for (var r2 = 0; r2 < rf.length; r2++) {
      var rf1 = rf[r2];
      parts.push({ text: '[frame ' + rf1.i + '] t=' + Number(rf1.t).toFixed(2) + 's' });
      parts.push({ inline_data: { mime_type: rf1.mime || 'image/jpeg', data: rf1.b64 } });
    }
    temp = 0.1; maxout = 4096;
  } else if (stage === 'cut') {
    var frames = req.frames, clip = req.clip;
    var cueTxt = String(req.cues || '').replace(/^\s+|\s+$/g, '');
    var head = '촬영 방향: view=' + req.view + '. 총 ' + frames.length + '프레임(' + clip.fps +
      'fps, 스윙 구간). 아래 순서대로 이미지가 붙는다.\n\n';
    if (cueTxt) {
      head += '[이 영상의 시간 단서 — 포즈 랜드마크(MediaPipe)와 프레임 차이로 자동 계산]\n' + cueTxt +
        '\n\n[프레임 목록 — 위 단서 표의 frame 번호와 같다]';
    } else {
      /* v2.3 (2026-12-26): 시간 단서 없이 화면만 보고 자세로 고른다 */
      head += '[시간 단서 없음 — 프레임 화면에서 동작 자세를 눈으로 보고 고른다. 시각 t 는 참고용이다]';
    }
    var lines = [head];
    for (var i = 0; i < frames.length; i++) lines.push('frame ' + frames[i].i + ' — t=' + Number(frames[i].t).toFixed(2) + 's');
    parts = [{ text: lines.join('\n') }];
    for (var j = 0; j < frames.length; j++) {
      var f = frames[j];
      parts.push({ text: '[frame ' + f.i + '] t=' + Number(f.t).toFixed(2) + 's' });
      parts.push({ inline_data: { mime_type: f.mime || 'image/jpeg', data: f.b64 } });
    }
    temp = 0.15; maxout = 8192;
  } else {
    var jf = req.frames;
    var lg = normSpeechLang_(req.lang);
    /* v2.9 (2026-12-31 프로 지시) — 회원이 적은 생각·마음·방법·몸 상태를 판정 본문 맨 앞에 둔다(11컷 목록·포즈 요약보다 먼저).
       레슨 순서: 회원을 먼저 읽고 → 생각을 바꾸고 → 그다음 영상(컷)을 본다. */
    var h = '앱 언어: lang=' + lg + ' — speech.script 와 speech.outro 를 ' + (lg === 'en' ? '영어' : '한국어') + '로 쓴다(나머지 문구는 한국어).\n' +
      memoBlock_(req.memo) +
      theoryBlock_(req) +
      historyBlock_(req.history) +
      '\n촬영 방향: view=' + req.view + '. 총 ' + jf.length + '장 — 1단계가 고른 11컷의 high 프레임이다.\n' +
      '[기기 포즈 실측 — 어드레스 기준값과 컷별 변화(참고용, 회원 문구에 수치를 쓰지 말 것; v3.2 부터 실제 측정값)]\n' + (req.poseSummary || '(없음)') +
      '\n[컷 목록 — 회원을 먼저 읽고 생각을 점검한 다음에 본다]\n';
    var cl = [];
    for (var c = 0; c < req.cuts.length; c++) cl.push('cut ' + req.cuts[c].no + ' — frame ' + req.cuts[c].frame + ' t=' + Number(req.cuts[c].t).toFixed(2) + 's');
    parts = [{ text: h + cl.join('\n') }];
    for (var k = 0; k < jf.length; k++) {
      var g = jf[k];
      parts.push({ text: '[cut ' + g.no + '] frame ' + g.frame + ' t=' + Number(g.t).toFixed(2) + 's' });
      parts.push({ inline_data: { mime_type: g.mime || 'image/jpeg', data: g.b64 } });
    }
    temp = 0.2; maxout = 16384;
  }
  var gen = { temperature: temp, maxOutputTokens: maxout, responseMimeType: 'application/json' };
  if (THINKING_LEVEL) gen.thinkingConfig = { thinkingLevel: THINKING_LEVEL };
  if (stage === 'trace') gen.mediaResolution = 'MEDIA_RESOLUTION_HIGH';
  else if (mediaResolution && stage === 'cut') gen.mediaResolution = 'MEDIA_RESOLUTION_' + String(mediaResolution).toUpperCase();
  return {
    system_instruction: { parts: [{ text: sysPrompt }] },
    contents: [{ role: 'user', parts: parts }],
    generationConfig: gen
  };
}

/* ── 실제 Gemini 호출 (429/500/503 은 5초 뒤 1회 재시도) ── */
function callGemini_(url, body, stage, model) {
  var payload = JSON.stringify(body);
  var last = '';
  for (var attempt = 1; attempt <= 2; attempt++) {
    var resp;
    try {
      resp = UrlFetchApp.fetch(url, {
        method: 'post', contentType: 'application/json', payload: payload,
        muteHttpExceptions: true
      });
    } catch (err) {
      last = 'fetch:' + String(err && err.message || err).slice(0, 120);
      if (attempt === 1) { Utilities.sleep(3000); continue; }
      return { ok: false, error: 'upstream', message: last, retryable: true };
    }
    var code = resp.getResponseCode();
    var txt = resp.getContentText();
    if (code !== 200) {
      last = 'gemini HTTP ' + code + ' ' + String(txt || '').slice(0, 160);
      if ((code === 429 || code === 500 || code === 503) && attempt === 1) { Utilities.sleep(5000); continue; }
      var errId = code === 429 ? 'busy' : ((code === 401 || code === 403) ? 'auth' : 'upstream');
      return { ok: false, error: errId, message: 'gemini HTTP ' + code, retryable: (code === 429 || code >= 500) };
    }
    try {
      var j = JSON.parse(txt);
      var cand = j.candidates && j.candidates[0];
      var ps = (cand && cand.content && cand.content.parts) || [];
      var out = '';
      for (var i = 0; i < ps.length; i++) { if (!ps[i].thought && ps[i].text) out += ps[i].text; }
      var data = parseJsonText_(out);
      var usage = j.usageMetadata || {};
      return { ok: true, stage: stage, model: model, data: data, usage: usage, costKrw: krwOf_(usage) };
    } catch (err2) {
      last = 'parse:' + String(err2 && err2.message || err2).slice(0, 120);
      return { ok: false, error: 'upstream', message: last, retryable: true };
    }
  }
  return { ok: false, error: 'upstream', message: last, retryable: true };
}

/* ── 사용 로그 시트 (날짜·view·토큰수·원가만. 이미지·토큰값·회원정보 없음) ── */
function logRow_(ctx, t0) {
  try {
    var id = prop_('LOG_SHEET_ID', '');
    var ss = null;
    if (id) {
      ss = SpreadsheetApp.openById(id);
    } else {
      ss = SpreadsheetApp.create(LOG_SHEET_NAME);
      props_().setProperty('LOG_SHEET_ID', ss.getId());
    }
    var sh = ss.getSheets()[0];
    if (sh.getLastRow() === 0) {
      sh.appendRow(LOG_HEADER);
      sh.setFrozenRows(1);
    }
    var ts = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    sh.appendRow([ts, ctx.endpoint, ctx.view, ctx.ok, ctx.error || '', ctx.pt, ctx.ct, ctx.cost,
      Date.now() - t0, ctx.model || '', ctx.pv || '', ctx.frames || 0, ctx.bytes || 0]);
  } catch (e) {
    /* 로그 실패가 응답을 막지 않는다 */
  }
}

/* ── 편집기에서 한 번 실행하는 설정 점검 (배포 전) ────────────────── */
function setup() {
  var p = props_();
  var missing = [];
  if (!p.getProperty('GEMINI_API_KEY')) missing.push('GEMINI_API_KEY');
  if (!p.getProperty('APP_TOKEN')) missing.push('APP_TOKEN');
  if (!p.getProperty('DAILY_CAP')) p.setProperty('DAILY_CAP', '100');
  if (!p.getProperty('MODEL')) p.setProperty('MODEL', MODEL_DEFAULT);
  var id = p.getProperty('LOG_SHEET_ID');
  var url = '';
  try {
    if (!id) {
      var ss = SpreadsheetApp.create(LOG_SHEET_NAME);
      p.setProperty('LOG_SHEET_ID', ss.getId());
      ss.getSheets()[0].appendRow(LOG_HEADER);
      id = ss.getId();
      url = ss.getUrl();
    } else {
      url = SpreadsheetApp.openById(id).getUrl();
    }
  } catch (e) { url = 'sheet:' + e.message; }
  var out = { missing: missing, dailyCap: p.getProperty('DAILY_CAP'), model: p.getProperty('MODEL'),
    ttsModel: p.getProperty('TTS_MODEL') || TTS_MODEL_DEFAULT,
    ttsVoices: TTS_VOICES,
    logSheetId: id, logSheetUrl: url, promptAChars: PROMPT_STAGE_A.length, promptBChars: PROMPT_STAGE_B.length };
  Logger.log(JSON.stringify(out));
  return out;
}

function resetDailyCounter() {
  props_().deleteProperty('cnt_' + kstDate_());
  return 'reset ' + kstDate_();
}

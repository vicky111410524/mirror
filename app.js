/**
 * Modern Magic Mirror - 家用小魔鏡
 * --------------------------------------------------
 * MVP 功能：
 * - 即時時鐘與問安語音 (Web Speech API)
 * - 天氣/體感/降雨/UV/空氣品質 (Open-Meteo, 免費免金鑰)
 * - 依天氣給出穿搭與出門建議
 * - 本機行事曆提醒 (localStorage)
 * - 新聞/賽事資訊面板 (可替換為真實 API / 爬蟲後端)
 * - 今日運勢小互動
 *
 * 擴充點：
 * - Voice Recognition：接 Web Speech Recognition（瀏覽器內建）
 * - （可擴充）IoT / 通知服務：由後端串接
 */

// =====================
// Config & persistence
// =====================
const STORAGE_KEY = "modern-magic-mirror-settings-v1";
const EVENTS_KEY = "modern-magic-mirror-events-v1";

const DEFAULT_SETTINGS = {
  name: "家人",
  locationName: "台北市",
  lat: 25.0330,
  lon: 121.5654,
  autoSpeak: false,
  zodiac: "aries",
};

const LOCATION_PRESETS = [
  { name: "台北市", lat: 25.0330, lon: 121.5654 },
  { name: "新北市", lat: 25.0124, lon: 121.4657 },
  { name: "桃園市", lat: 24.9936, lon: 121.3010 },
  { name: "新竹市", lat: 24.8138, lon: 120.9675 },
  { name: "台中市", lat: 24.1477, lon: 120.6736 },
  { name: "彰化縣", lat: 24.0518, lon: 120.5161 },
  { name: "南投縣", lat: 23.9609, lon: 120.9719 },
  { name: "嘉義市", lat: 23.4801, lon: 120.4491 },
  { name: "台南市", lat: 22.9997, lon: 120.2270 },
  { name: "高雄市", lat: 22.6273, lon: 120.3014 },
  { name: "台東縣", lat: 22.7613, lon: 121.1439 },
  { name: "花蓮縣", lat: 24.2332, lon: 121.4936 },
  { name: "宜蘭縣", lat: 24.7021, lon: 121.7378 },
  { name: "苗栗縣", lat: 24.5655, lon: 120.8207 },
  { name: "雲林縣", lat: 23.7080, lon: 120.5420 },
  { name: "屏東縣", lat: 22.6690, lon: 120.4864 },
  { name: "金門縣", lat: 24.4321, lon: 118.3171 },
  { name: "澎湖縣", lat: 23.5711, lon: 119.5793 },
];

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

let settings = loadSettings();

let recognition = null;
let recognizing = false;
let scoresCache = [];

// =====================
// News data (live via local backend API, with fallback demo data)
// Backend endpoint: /api/news?category=domestic|global|sports
// =====================
const NEWS_FEEDS = {
  domestic: [
    { source: "中央社", time: "今日", tag: "local", title: "北部晚間降溫，通勤族記得攜帶薄外套與雨具。", url: "https://www.cna.com.tw/" },
    { source: "地方政府", time: "今日", tag: "local", title: "週末市集與親子活動登場，出門前可先確認交通與停車資訊。", url: "https://news.google.com/home?hl=zh-TW&gl=TW&ceid=TW:zh-Hant" },
    { source: "生活資訊", time: "今日", tag: "local", title: "流感季節留意手部清潔與室內通風，家中長輩可提前備妥口罩。", url: "https://www.mohw.gov.tw/" },
    { source: "交通提醒", time: "今日", tag: "local", title: "尖峰時段部分路段車流量大，建議提早 10 分鐘出門。", url: "https://news.google.com/home?hl=zh-TW&gl=TW&ceid=TW:zh-Hant" },
  ],
  global: [
    { source: "Reuters", time: "Global", tag: "global", title: "Global markets watch inflation and policy signals as investors weigh next moves.", url: "https://www.reuters.com/world/" },
    { source: "BBC", time: "Global", tag: "global", title: "Climate and extreme weather remain key topics for cities planning resilient infrastructure.", url: "https://www.bbc.com/news" },
    { source: "World", time: "Global", tag: "global", title: "Technology leaders discuss practical AI adoption for homes, health, and accessibility.", url: "https://news.google.com/home?hl=en-US&gl=US&ceid=US:en" },
    { source: "Science", time: "Global", tag: "global", title: "Researchers share new findings on sleep quality and daily wellbeing habits.", url: "https://www.sciencedaily.com/" },
  ],
  sports: [
    { source: "賽事中心", time: "今晚", tag: "sport", title: "中華職棒例行賽今晚開打，記得查看先發名單與轉播時間。", url: "https://news.google.com/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp1ZEdvU0FtVnVHZ0pWVXlnQVAB?hl=zh-TW&gl=TW&ceid=TW%3Azh-Hant" },
    { source: "NBA", time: "Morning", tag: "sport", title: "NBA regular season continues with key matchups; check your favorite team's tip-off time.", url: "https://www.nba.com/schedule" },
    { source: "足球", time: "週末", tag: "sport", title: "週末國際足球賽事精選，適合和家人一起看球放鬆。", url: "https://news.google.com/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp1ZEdvU0FtVnVHZ0pWVXlnQVAB?hl=zh-TW&gl=TW&ceid=TW%3Azh-Hant" },
    { source: "體育快訊", time: "今日", tag: "sport", title: "關注賽事比分可在此模組串接即時 API 或爬蟲資料來源。", url: "https://news.google.com/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp1ZEdvU0FtVnVHZ0pWVXlnQVAB?hl=zh-TW&gl=TW&ceid=TW%3Azh-Hant" },
  ],
};

// Tracks last successful fetch per category
const NEWS_META = {
  domestic: { updatedAt: null, source: "demo", error: null },
  global: { updatedAt: null, source: "demo", error: null },
  sports: { updatedAt: null, source: "demo", error: null },
};

// =====================
// Utilities
// =====================
const $ = (id) => document.getElementById(id);

function pad(n) {
  return String(n).padStart(2, "0");
}

function formatDate(d) {
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日（週${weekdays[d.getDay()]}）`;
}

function getGreeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return { text: "夜深了", sub: "記得好好休息", mood: "放鬆休息" };
  if (h < 11) return { text: "早安", sub: "迎接美好的一天", mood: "準備出門" };
  if (h < 14) return { text: "午安", sub: "記得補充水分", mood: "能量補給" };
  if (h < 18) return { text: "午安", sub: "保持專注也別忘了休息", mood: "穩定前進" };
  if (h < 23) return { text: "晚安", sub: "今天辛苦了", mood: "放鬆一下" };
  return { text: "夜深了", sub: "記得好好休息", mood: "準備休息" };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// =====================
// Clock & greeting
// =====================
function updateClock() {
  const now = new Date();
  $("clock").textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  $("dateText").textContent = formatDate(now);

  const g = getGreeting(now);
  const name = settings.name ? `，${settings.name}` : "";
  $("greetingText").textContent = `${g.text}${name}`;
  $("lunarHint").textContent = g.sub;
  $("dayMood").textContent = g.mood;
}

function speakText(message, onEndStatus = "魔鏡運作中") {
  if (!("speechSynthesis" in window)) {
    setStatus("此瀏覽器不支援語音朗讀（Web Speech API）。");
    alert("此瀏覽器不支援語音朗讀。建議使用 Chrome / Edge。");
    return false;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(message);
  utter.lang = "zh-TW";
  utter.rate = 1;
  utter.pitch = 1;
  utter.volume = 1;
  const voices = window.speechSynthesis.getVoices();
  const zhVoice = voices.find(v => /zh|Chinese|Taiwan/i.test(v.lang + " " + v.name));
  if (zhVoice) utter.voice = zhVoice;
  utter.onstart = () => setStatus("語音播放中…");
  utter.onend = () => setStatus(onEndStatus);
  utter.onerror = () => setStatus("語音播放失敗（可能被瀏覽器阻擋）。");
  window.speechSynthesis.speak(utter);
  return true;
}

function speakGreeting() {
  const now = new Date();
  const g = getGreeting(now);
  const name = settings.name || "家人";
  const weatherBrief = window.__weatherBrief ? ` ${window.__weatherBrief}` : "";
  const message = `${g.text}，${name}。現在時間 ${now.getHours()} 點 ${pad(now.getMinutes())} 分。${weatherBrief}`;
  speakText(message);
}

function speakDailyBriefing() {
  const now = new Date();
  const g = getGreeting(now);
  const name = settings.name || "家人";
  const weatherBrief = window.__weatherBrief || "目前尚未取得天氣資訊。";
  const eventLines = (events || []).slice().sort((a,b)=>(a.time||"").localeCompare(b.time||"")).slice(0,3)
    .map(e => `${e.time || ""} ${e.text}`).join("。");
  const newsTop = (NEWS_FEEDS.domestic || []).slice(0,2).map(n => n.title).join("。");
  const msg = `${g.text}，${name}。這是你的今日晨報。${weatherBrief}。` +
    (eventLines ? `今日提醒有：${eventLines}。` : "今天目前沒有行事曆提醒。") +
    (newsTop ? `重點新聞：${newsTop}。` : "") +
    "祝你有美好的一天。";
  speakText(msg);
}

function speakCurrentNews() {
  const items = (NEWS_FEEDS[currentNewsTab] || []).slice(0, 5);
  if (!items.length) { speakText("目前沒有可播報的新聞。"); return; }
  const label = currentNewsTab === "global" ? "國際新聞" : currentNewsTab === "sports" ? "賽事新聞" : "國內新聞";
  const lines = items.map((n, i) => `第${i+1}則，${n.title}`).join("。");
  speakText(`${label}重點播報。${lines}。`);
}

// =====================
// Weather (Open-Meteo)
// =====================
const WEATHER_CODE_MAP = {
  0:  { desc: "晴朗", icon: "☀️" },
  1:  { desc: "大致晴朗", icon: "🌤️" },
  2:  { desc: "多雲時晴", icon: "⛅" },
  3:  { desc: "陰天", icon: "☁️" },
  45: { desc: "有霧", icon: "🌫️" },
  48: { desc: "霧凇", icon: "🌫️" },
  51: { desc: "毛毛雨", icon: "🌦️" },
  53: { desc: "細雨", icon: "🌦️" },
  55: { desc: "細雨偏大", icon: "🌧️" },
  56: { desc: "凍雨", icon: "🌧️" },
  57: { desc: "凍雨偏強", icon: "🌧️" },
  61: { desc: "小雨", icon: "🌧️" },
  63: { desc: "中雨", icon: "🌧️" },
  65: { desc: "大雨", icon: "🌧️" },
  66: { desc: "凍雨", icon: "🌧️" },
  67: { desc: "強凍雨", icon: "🌧️" },
  71: { desc: "小雪", icon: "🌨️" },
  73: { desc: "中雪", icon: "🌨️" },
  75: { desc: "大雪", icon: "❄️" },
  77: { desc: "雪粒", icon: "🌨️" },
  80: { desc: "短暫陣雨", icon: "🌦️" },
  81: { desc: "陣雨", icon: "🌧️" },
  82: { desc: "強陣雨", icon: "⛈️" },
  85: { desc: "陣雪", icon: "🌨️" },
  86: { desc: "強陣雪", icon: "❄️" },
  95: { desc: "雷雨", icon: "⛈️" },
  96: { desc: "雷雨伴冰雹", icon: "⛈️" },
  99: { desc: "強雷雨冰雹", icon: "⛈️" },
};

function weatherInfo(code) {
  return WEATHER_CODE_MAP[code] || { desc: "天氣變化", icon: "🌡️" };
}

function uvLevel(uv) {
  if (uv == null || Number.isNaN(uv)) return { label: "--", className: "" };
  if (uv < 3) return { label: `${uv.toFixed(1)} 低`, className: "good" };
  if (uv < 6) return { label: `${uv.toFixed(1)} 中`, className: "warn" };
  if (uv < 8) return { label: `${uv.toFixed(1)} 高`, className: "warn" };
  if (uv < 11) return { label: `${uv.toFixed(1)} 很高`, className: "bad" };
  return { label: `${uv.toFixed(1)} 危險`, className: "bad" };
}

function aqiLevel(aqi) {
  if (aqi == null || Number.isNaN(aqi)) return { label: "--", className: "" };
  const v = Math.round(aqi);
  if (v <= 50) return { label: `${v} 良好`, className: "good" };
  if (v <= 100) return { label: `${v} 普通`, className: "warn" };
  if (v <= 150) return { label: `${v} 對敏感族群不健康`, className: "warn" };
  if (v <= 200) return { label: `${v} 不健康`, className: "bad" };
  return { label: `${v} 非常不健康`, className: "bad" };
}

async function fetchWeather() {
  const { lat, lon } = settings;
  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&current=temperature_2m,apparent_temperature,weather_code,precipitation` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max` +
    `&timezone=auto&forecast_days=1`;

  const airUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&current=us_aqi,pm2_5,pm10,uv_index&timezone=auto`;

  $("weatherUpdated").textContent = "更新中…";

  try {
    const [weatherRes, airRes] = await Promise.all([
      fetch(weatherUrl, { cache: "no-store" }),
      fetch(airUrl, { cache: "no-store" }).catch(() => null),
    ]);

    if (!weatherRes.ok) throw new Error(`Weather HTTP ${weatherRes.status}`);
    const weather = await weatherRes.json();
    const air = airRes && airRes.ok ? await airRes.json() : null;

    const current = weather.current || {};
    const daily = weather.daily || {};
    const info = weatherInfo(current.weather_code);

    const temp = current.temperature_2m;
    const feels = current.apparent_temperature;
    const tMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : null;
    const tMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : null;
    const rainProb = Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[0] : null;
    const uvMax = Array.isArray(daily.uv_index_max) ? daily.uv_index_max[0] : (air?.current?.uv_index ?? null);
    const aqi = air?.current?.us_aqi ?? null;
    const pm25 = air?.current?.pm2_5 ?? null;

    $("weatherIcon").textContent = info.icon;
    $("weatherDesc").textContent = info.desc;
    $("tempNow").textContent = temp != null ? `${Math.round(temp)}°C` : "--°C";
    $("feelsLike").textContent = feels != null ? `${Math.round(feels)}°C` : "--°C";
    $("tempRange").textContent = (tMax != null && tMin != null)
      ? `${Math.round(tMin)}° / ${Math.round(tMax)}°`
      : "-- / --";
    $("rainProb").textContent = rainProb != null ? `${Math.round(rainProb)}%` : "--%";

    const uv = uvLevel(uvMax);
    $("uvIndex").textContent = uv.label;
    $("uvIndex").className = `badge-value ${uv.className}`.trim();

    const aqiInfo = aqiLevel(aqi);
    $("aqiValue").textContent = aqiInfo.label;
    $("aqiValue").className = `badge-value ${aqiInfo.className}`.trim();

    const now = new Date();
    $("weatherUpdated").textContent = `更新 ${pad(now.getHours())}:${pad(now.getMinutes())}`;

    const snapshot = {
      temp, feels, tMax, tMin, rainProb, uvMax, aqi, pm25,
      code: current.weather_code,
      desc: info.desc,
    };

    window.__weatherBrief = buildWeatherBrief(snapshot);
    renderAdvice(snapshot);
    renderOutfit(snapshot);
    setStatus("魔鏡運作中");
    $("lastRefresh").textContent = `最後更新：${pad(now.getHours())}:${pad(now.getMinutes())}`;
  } catch (err) {
    console.error("Weather fetch failed:", err);
    $("weatherUpdated").textContent = "更新失敗";
    $("weatherDesc").textContent = "無法取得天氣資料";
    setStatus("天氣資料讀取失敗，請檢查網路。");
    // Still render sensible defaults
    renderAdvice({});
    renderOutfit({});
  }
}

function buildWeatherBrief(s) {
  const parts = [];
  if (s.desc) parts.push(`今天${s.desc}`);
  if (s.temp != null) parts.push(`氣溫約 ${Math.round(s.temp)} 度`);
  if (s.rainProb != null && s.rainProb >= 30) parts.push(`降雨機率 ${Math.round(s.rainProb)}%，記得帶傘`);
  if (s.uvMax != null && s.uvMax >= 6) parts.push("紫外線偏強，注意防曬");
  if (s.aqi != null && s.aqi > 100) parts.push("空氣品質不佳，外出建議戴口罩");
  return parts.join("，") + "。";
}

// =====================
// Advice
// =====================
function renderAdvice(s) {
  const items = [];

  // Temperature
  const t = s.feels ?? s.temp;
  if (t != null) {
    if (t < 14) items.push({ icon: "🧥", text: `體感偏冷（約 ${Math.round(t)}°C），建議洋蔥式穿搭，外出加件保暖外套。`, level: "warn" });
    else if (t < 20) items.push({ icon: "🍃", text: `早晚稍涼（約 ${Math.round(t)}°C），帶一件薄外套會比較舒適。`, level: "" });
    else if (t > 30) items.push({ icon: "🥵", text: `天氣偏熱（約 ${Math.round(t)}°C），穿著以透氣輕薄為主，記得補充水分。`, level: "warn" });
    else items.push({ icon: "👌", text: `氣溫舒適（約 ${Math.round(t)}°C），一般穿著即可。`, level: "" });
  } else {
    items.push({ icon: "🌡️", text: "尚未取得氣溫資料，出門前可再確認天氣。", level: "" });
  }

  // Rain
  if (s.rainProb != null) {
    if (s.rainProb >= 60) items.push({ icon: "☂️", text: `降雨機率 ${Math.round(s.rainProb)}%，建議帶傘，鞋子選防潑水款。`, level: "warn" });
    else if (s.rainProb >= 30) items.push({ icon: "🌂", text: `降雨機率 ${Math.round(s.rainProb)}%，可能有局部降雨，可備輕便雨具。`, level: "" });
  }

  // UV
  if (s.uvMax != null) {
    if (s.uvMax >= 8) items.push({ icon: "🧴", text: `紫外線很高（UV ${s.uvMax.toFixed(1)}），建議防曬、墨鏡與帽子。`, level: "bad" });
    else if (s.uvMax >= 6) items.push({ icon: "😎", text: `紫外線偏高（UV ${s.uvMax.toFixed(1)}），外出記得防曬。`, level: "warn" });
  }

  // AQI
  if (s.aqi != null) {
    if (s.aqi > 150) items.push({ icon: "😷", text: `空氣品質不健康（AQI ${Math.round(s.aqi)}），建議減少戶外活動並配戴口罩。`, level: "bad" });
    else if (s.aqi > 100) items.push({ icon: "🌬️", text: `空氣品質對敏感族群不佳（AQI ${Math.round(s.aqi)}），敏感族群外出請戴口罩。`, level: "warn" });
  }

  const container = $("adviceList");
  container.innerHTML = items.map(it => `
    <div class="advice-item ${it.level}">
      <span class="advice-icon">${it.icon}</span>
      <span>${escapeHtml(it.text)}</span>
    </div>
  `).join("");
}

// =====================
// Outfit suggestion
// =====================
function renderOutfit(s) {
  const t = s.feels ?? s.temp;
  const rain = s.rainProb ?? 0;
  const uv = s.uvMax ?? 0;
  const aqi = s.aqi ?? 0;
  const hot = t != null && t >= 28;
  const warm = t != null && t >= 22 && t < 28;
  const mild = t != null && t >= 16 && t < 22;
  const cool = t != null && t >= 10 && t < 16;
  const cold = t != null && t < 10;
  const unknown = t == null;

  let summary = "舒適休閒風";
  let top = "透氣上衣";
  let bottom = "舒適長褲";
  let shoes = "好走的休閒鞋";
  let extra = "可依個人喜好加配件";
  let note = "";
  const accessories = [];

  if (hot) {
    summary = "清爽透氣風";
    top = "短袖 / 吸濕排汗上衣";
    bottom = "短褲 / 輕薄長褲 / 裙裝";
    shoes = "透氣鞋或涼鞋";
    extra = "帶水瓶，避免長時間曝曬";
  } else if (warm) {
    summary = "輕便舒適風";
    top = "短袖或薄長袖上衣";
    bottom = "薄長褲 / 牛仔褲 / 裙裝";
    shoes = "休閒鞋";
    extra = "室內冷氣強可帶薄罩衫";
  } else if (mild) {
    summary = "輕層次穿搭";
    top = "長袖上衣 + 薄外套";
    bottom = "長褲 / 牛仔褲";
    shoes = "休閒鞋";
    extra = "早晚溫差大，建議洋蔥式穿法";
  } else if (cool) {
    summary = "保暖層次風";
    top = "針織衫 / 衛衣 + 防風外套";
    bottom = "長褲（可加厚款）";
    shoes = "包覆性好的鞋款";
    extra = "可加圍巾或帽子保暖";
  } else if (cold) {
    summary = "禦寒保暖風";
    top = "發熱衣 + 毛衣 + 厚外套";
    bottom = "厚長褲";
    shoes = "保暖鞋款";
    extra = "注意手腳保暖，外出帶暖暖包";
  } else if (unknown) {
    summary = "百搭安全穿搭";
    top = "舒適上衣 + 薄外套（備用）";
    bottom = "長褲";
    shoes = "好走的鞋";
    extra = "天氣資料未載入，建議出門前再確認";
  }

  if (rain >= 60) {
    accessories.push("☂️");
    shoes += "（建議防潑水）";
    note = "高降雨機率：記得帶傘，包包可加防水套。";
  } else if (rain >= 30) {
    accessories.push("🌂");
    if (!note) note = "可能有雨：帶把輕便傘比較安心。";
  }

  if (uv >= 6) {
    accessories.push("🕶️");
    accessories.push("🧴");
    note = (note ? note + " " : "") + "紫外線偏高：記得防曬與墨鏡。";
  } else if (uv >= 3) {
    accessories.push("🧴");
  }

  if (aqi > 100) {
    accessories.push("😷");
    note = (note ? note + " " : "") + "空氣品質不佳：外出建議戴口罩。";
  }

  if (cold || cool) accessories.push("🧣");

  $("outfitSummary").textContent = summary;
  $("outfitItems").innerHTML = [
    `<li><strong>上衣：</strong>${escapeHtml(top)}</li>`,
    `<li><strong>下身：</strong>${escapeHtml(bottom)}</li>`,
    `<li><strong>鞋子：</strong>${escapeHtml(shoes)}</li>`,
    `<li><strong>加分：</strong>${escapeHtml(extra)}</li>`,
  ].join("");
  $("outfitNote").textContent = note;
  $("outfitAccessories").innerHTML = accessories.map(a => `<span class="acc-chip" title="配件">${a}</span>`).join("");

  // Update SVG mannequin illustration
  renderOutfitFigure({ hot, warm, mild, cool, cold, unknown, rain, uv, aqi, t });
}

function setSvgDisplay(id, show) {
  const el = $(id);
  if (el) el.style.display = show ? "" : "none";
}

function renderOutfitFigure(state) {
  const { hot, warm, mild, cool, cold, unknown, rain, uv, aqi } = state;
  const showOuter = mild || cool || cold || unknown;
  const showScarf = cold || (cool && (state.t != null && state.t < 13));
  const showHat = uv >= 6;
  const showSunglasses = uv >= 6;
  const showMask = aqi > 100;
  const showUmbrella = rain >= 30;
  const showShorts = hot;
  const showPants = !hot;
  const showLongSleeves = !hot && !warm; // mild/cool/cold/unknown
  const showShortSleeves = hot || warm;

  // Sleeves
  setSvgDisplay("svgSleeveL", showShortSleeves);
  setSvgDisplay("svgSleeveR", showShortSleeves);
  setSvgDisplay("svgSleeveLLong", showLongSleeves);
  setSvgDisplay("svgSleeveRLong", showLongSleeves);

  // Outer / scarf
  setSvgDisplay("svgOuter", showOuter);
  setSvgDisplay("svgScarf", showScarf);

  // Bottoms
  setSvgDisplay("svgPants", showPants);
  setSvgDisplay("svgShorts", showShorts);

  // Shoes position (for shorts, show ankle shoes; for pants keep bottom shoes)
  setSvgDisplay("svgShoeLShort", showShorts);
  setSvgDisplay("svgShoeRShort", showShorts);
  // main shoes (long) hidden when shorts? keep them but adjust visibility
  const shoeMainL = $("svgShoes") ? $("svgShoes").querySelectorAll("ellipse")[0] : null;
  const shoeMainR = $("svgShoes") ? $("svgShoes").querySelectorAll("ellipse")[1] : null;
  if (shoeMainL) shoeMainL.style.display = showShorts ? "none" : "";
  if (shoeMainR) shoeMainR.style.display = showShorts ? "none" : "";

  // Accessories
  setSvgDisplay("svgUmbrella", showUmbrella);
  setSvgDisplay("svgSunglasses", showSunglasses);
  setSvgDisplay("svgMask", showMask);
  setSvgDisplay("svgHat", showHat);

  // Labels
  const topLabel = $("svgLabelTop");
  const bottomLabel = $("svgLabelBottom");
  const outerLabel = $("svgLabelOuter");
  if (topLabel) topLabel.textContent = hot ? "短袖上衣" : (warm ? "薄長袖/短袖" : "長袖上衣");
  if (bottomLabel) {
    bottomLabel.textContent = showShorts ? "短褲/薄褲" : "長褲";
    bottomLabel.setAttribute("y", showShorts ? "205" : "228");
  }
  if (outerLabel) {
    outerLabel.style.display = showOuter ? "" : "none";
    outerLabel.textContent = cold ? "厚外套" : (cool ? "防風外套" : "薄外套");
  }

  // Adjust top color slightly by temperature (simple visual cue)
  const top = $("svgTop");
  const sleeveL = $("svgSleeveL");
  const sleeveR = $("svgSleeveR");
  const sleeveLL = $("svgSleeveLLong");
  const sleeveRL = $("svgSleeveRLong");
  const topColor = hot ? "#7fd6c9" : warm ? "#86d2c8" : mild ? "#7fc6d6" : cool ? "#8aaed6" : "#9a9fd6";
  [top, sleeveL, sleeveR, sleeveLL, sleeveRL].forEach(el => { if (el) el.setAttribute("fill", topColor); });
}

// =====================
// Calendar / reminders (localStorage)
// =====================
function ymd(d) {
  const dt = (d instanceof Date) ? d : new Date(d);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
function parseYmd(s) {
  const m = /^(d{4})-(d{2})-(d{2})$/.exec(String(s || "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
function formatDateZh(ymdStr) {
  const d = parseYmd(ymdStr);
  if (!d) return ymdStr || "";
  const wk = ["日","一","二","三","四","五","六"][d.getDay()];
  return `${d.getFullYear()} 年 ${d.getMonth()+1} 月 ${d.getDate()} 日（週${wk}）`;
}
function normalizeEvent(ev) {
  const today = ymd(new Date());
  const o = ev && typeof ev === "object" ? ev : {};
  return {
    id: o.id || uid(),
    date: o.date || today,
    time: o.time || "00:00",
    text: String(o.text || "").trim(),
  };
}
function migrateEvents(rawList) {
  const today = ymd(new Date());
  return (rawList || []).map(ev => {
    if (ev && typeof ev === "object" && ev.date) return normalizeEvent(ev);
    return normalizeEvent({ ...(ev || {}), date: today });
  }).filter(ev => ev.text);
}

function loadEvents() {
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    if (!raw) return getDefaultEvents();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return getDefaultEvents();
    const migrated = migrateEvents(parsed);
    saveEvents(migrated);
    return migrated;
  } catch {
    return getDefaultEvents();
  }
}

function getDefaultEvents() {
  const today = ymd(new Date());
  return [
    { id: uid(), date: today, time: "07:30", text: "出門前檢查鑰匙、雨傘、悠遊卡" },
    { id: uid(), date: today, time: "12:30", text: "午餐後補水，休息 10 分鐘" },
    { id: uid(), date: today, time: "20:00", text: "陪家人聊天 / 運動 20 分鐘" },
  ];
}

function saveEvents(list) {
  localStorage.setItem(EVENTS_KEY, JSON.stringify(list));
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

let events = loadEvents();
let selectedDate = ymd(new Date());
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

function getEventsForDate(dateStr) {
  return events
    .filter(ev => ev.date === dateStr)
    .sort((a,b) => (a.time||"").localeCompare(b.time||"") || String(a.text||"").localeCompare(String(b.text||"")));
}

function renderCalendar() {
  const grid = $("calendarGrid");
  const label = $("calendarMonthLabel");
  if (!grid || !label) return;

  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  label.textContent = `${year} 年 ${month + 1} 月`;

  const first = new Date(year, month, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();
  const today = ymd(new Date());

  const cells = [];
  for (let i = startDow - 1; i >= 0; i--) {
    const day = prevDays - i;
    const d = new Date(year, month - 1, day);
    cells.push({ date: ymd(d), day, other: true });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, month, day);
    cells.push({ date: ymd(d), day, other: false });
  }
  while (cells.length % 7 !== 0 || cells.length < 42) {
    const nextIndex = cells.length - (startDow + daysInMonth) + 1;
    const d = new Date(year, month + 1, nextIndex);
    cells.push({ date: ymd(d), day: d.getDate(), other: true });
  }

  grid.innerHTML = cells.map(cell => {
    const dayEvents = getEventsForDate(cell.date);
    const count = dayEvents.length;
    const dots = dayEvents.slice(0, 3).map(() => '<span class="cal-dot"></span>').join("");
    const classes = [
      "cal-cell",
      cell.other ? "other-month" : "",
      cell.date === today ? "is-today" : "",
      cell.date === selectedDate ? "is-selected" : "",
      count ? "has-events" : ""
    ].filter(Boolean).join(" ");
    const badge = count ? `<span class="cal-count">${count}</span>` : "";
    return `
      <button type="button" class="${classes}" data-date="${cell.date}" aria-label="${cell.date}，${count} 個行程">
        <div class="cal-cell-top">
          <span class="cal-day-num">${cell.day}</span>
          ${badge}
        </div>
        <div class="cal-dots">${dots}</div>
      </button>
    `;
  }).join("");

  grid.querySelectorAll("[data-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      const picked = btn.getAttribute("data-date");
      if (!picked) return;
      selectedDate = picked;
      const d = parseYmd(selectedDate);
      if (d) calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      renderCalendar();
      renderEvents();
    });
  });
}

function renderUpcomingEvents() {
  const box = $("upcomingList");
  if (!box) return;
  const today = ymd(new Date());
  const upcoming = events
    .filter(ev => ev.date >= today)
    .sort((a,b) => (a.date||"").localeCompare(b.date||"") || (a.time||"").localeCompare(b.time||""))
    .slice(0, 6);

  if (!upcoming.length) {
    box.innerHTML = '<div class="muted small-note">目前沒有近期行程。</div>';
    return;
  }

  box.innerHTML = upcoming.map(ev => {
    const isToday = ev.date === today;
    const dateLabel = isToday ? "今天" : ev.date.slice(5).replace("-", "/");
    return `
      <button type="button" class="upcoming-item" data-jump-date="${escapeHtml(ev.date)}">
        <span class="upcoming-date">${dateLabel}</span>
        <span class="upcoming-time">${escapeHtml(ev.time || "--:--")}</span>
        <span class="upcoming-text">${escapeHtml(ev.text)}</span>
      </button>
    `;
  }).join("");

  box.querySelectorAll("[data-jump-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      const picked = btn.getAttribute("data-jump-date");
      if (!picked) return;
      selectedDate = picked;
      const d = parseYmd(selectedDate);
      if (d) calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      renderCalendar();
      renderEvents();
    });
  });
}

function renderEvents() {
  const container = $("eventList");
  const title = $("selectedDateTitle");
  const meta = $("selectedDateMeta");
  if (!container) return;

  if (title) title.textContent = selectedDate === ymd(new Date()) ? "今日行程" : "當日行程";
  if (meta) meta.textContent = formatDateZh(selectedDate);

  const dayEvents = getEventsForDate(selectedDate);
  if (!dayEvents.length) {
    container.innerHTML = `<div class="event-empty">這一天還沒有行程，點擊右上角「新增提醒」。</div>`;
  } else {
    container.innerHTML = dayEvents.map(ev => `
      <div class="event-item">
        <div class="event-time">${escapeHtml(ev.time || "--:--")}</div>
        <div class="event-body">
          <div class="event-text">${escapeHtml(ev.text)}</div>
          <div class="event-tag">${escapeHtml(selectedDate === ymd(new Date()) ? "今日提醒" : "行程提醒")}</div>
        </div>
        <button class="event-del" data-del-id="${escapeHtml(ev.id)}" title="刪除" aria-label="刪除">✕</button>
      </div>
    `).join("");

    container.querySelectorAll("[data-del-id]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-del-id");
        if (!id) return;
        events = events.filter(e => e.id !== id);
        saveEvents(events);
        renderCalendar();
        renderEvents();
      });
    });
  }

  renderUpcomingEvents();
}

function addEvent(time, text, dateStr = selectedDate) {
  const date = parseYmd(dateStr) ? dateStr : ymd(new Date());
  const cleanText = String(text || "").trim();
  if (!cleanText) return;
  events.push(normalizeEvent({ id: uid(), date, time: time || "00:00", text: cleanText }));
  saveEvents(events);
  selectedDate = date;
  const d = parseYmd(date);
  if (d) calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  renderCalendar();
  renderEvents();
}

function shiftCalendarMonth(delta) {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1);
  renderCalendar();
}

function goToTodayCalendar() {
  const now = new Date();
  selectedDate = ymd(now);
  calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  renderCalendar();
  renderEvents();
}

// =====================
// News
// =====================
let currentNewsTab = "domestic";

function renderNews(tab = currentNewsTab) {
  currentNewsTab = tab;
  const list = $("newsList");
  const items = NEWS_FEEDS[tab] || [];

  // update tab active state
  document.querySelectorAll(".tab[data-tab]").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
  });

  const meta = NEWS_META[tab];
  const metaLine = meta && meta.updatedAt
    ? `<li class="news-item" style="padding:8px 0 10px;">
         <div class="news-meta">
           <span class="news-source">${meta.source === "live" ? "即時來源：Google News RSS" : "示範資料"}</span>
           <span>更新 ${escapeHtml(formatMetaTime(meta.updatedAt))}</span>
         </div>
       </li>`
    : (meta && meta.error
      ? `<li class="news-item" style="padding:8px 0 10px;">
           <div class="news-meta"><span class="news-source">即時新聞暫不可用，顯示示範資料</span></div>
         </li>`
      : "");

  list.innerHTML = metaLine + items.map(item => {
    const tagClass = item.tag === "sport" ? "sport" : item.tag === "global" ? "global" : "local";
    const titleHtml = item.url
      ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>`
      : escapeHtml(item.title);
    return `
      <li class="news-item">
        <div class="news-meta">
          <span class="news-source">${escapeHtml(item.source)}</span>
          <span>${escapeHtml(item.time || "")}</span>
          <span class="news-tag ${tagClass}">${escapeHtml(tagLabel(item.tag))}</span>
        </div>
        <p class="news-title">${titleHtml}</p>
      </li>
    `;
  }).join("");
}

function formatMetaTime(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return "";
  }
}

function tagLabel(tag) {
  if (tag === "sport") return "賽事";
  if (tag === "global") return "國際";
  return "國內";
}

/**
 * Fetch news from local backend API (/api/news).
 * Falls back to built-in demo data when API is unavailable (e.g. opened as file://).
 */
async function loadNewsFromApi(category = currentNewsTab) {
  try {
    const res = await fetch(`/api/news?category=${encodeURIComponent(category)}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && Array.isArray(data.items) && data.items.length > 0) {
      NEWS_FEEDS[category] = data.items;
      NEWS_META[category] = { updatedAt: data.updatedAt || new Date().toISOString(), source: "live", error: null };
    } else {
      NEWS_META[category] = { updatedAt: null, source: "demo", error: "empty" };
    }
  } catch (err) {
    // Keep fallback demo data; mark as demo/error
    NEWS_META[category] = { ...(NEWS_META[category] || {}), source: NEWS_META[category]?.source || "demo", error: err.message };
    console.warn(`[news] ${category} feed unavailable, using fallback:`, err.message);
  }
  if (category === currentNewsTab) renderNews(category);
}

async function loadAllNews() {
  const cats = ["domestic", "global", "sports"];
  await Promise.all(cats.map(c => loadNewsFromApi(c)));
  renderNews(currentNewsTab);
}

// =====================
// Fortune (daily analysis)
// =====================
const ZODIAC_SIGNS = {
  aries:       { name: "牡羊座", icon: "♈" },
  taurus:      { name: "金牛座", icon: "♉" },
  gemini:      { name: "雙子座", icon: "♊" },
  cancer:      { name: "巨蟹座", icon: "♋" },
  leo:         { name: "獅子座", icon: "♌" },
  virgo:       { name: "處女座", icon: "♍" },
  libra:       { name: "天秤座", icon: "♎" },
  scorpio:     { name: "天蠍座", icon: "♏" },
  sagittarius: { name: "射手座", icon: "♐" },
  capricorn:   { name: "摩羯座", icon: "♑" },
  aquarius:    { name: "水瓶座", icon: "♒" },
  pisces:      { name: "雙魚座", icon: "♓" },
};

const FORTUNE_TEXT = {
  high: [
    "今天狀態很不錯，適合主動出擊，把重要事情往前推進。",
    "運勢順暢，適合溝通協調與做決定，成功率高。",
    "你的表現容易被看見，適合展現優點與成果。",
  ],
  mid: [
    "整體平穩，按部就班就會有不錯的進展。",
    "今天適合穩紮穩打，先把手邊小事做好。",
    "運勢中等偏上，保持耐心會有好結果。",
  ],
  low: [
    "今天節奏偏慢，先整理思緒再行動會更順。",
    "容易有小干擾，放慢步調、確認細節比較保險。",
    "適合保守應對，避免臨時做重大決定。",
  ],
};

const LUCKY_COLORS = ["白色", "米色", "藍色", "綠色", "黃色", "橘色", "粉色", "紫色", "灰色", "黑色"];
const LUCKY_FOCUS = ["整理環境", "補充水分", "提早出門", "先做最難的事", "傾聽他人", "確認行程", "休息充電", "運動伸展", "記帳規劃", "清理訊息"];

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h) + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function seededPick(arr, seed) {
  return arr[seed % arr.length];
}

function scoreLabel(score) {
  if (score >= 4) return { text: "★★★★☆（順利）", level: "high" };
  if (score === 3) return { text: "★★★☆☆（平穩）", level: "mid" };
  return { text: "★★☆☆☆（放慢）", level: "low" };
}

function starsHtml(score) {
  let out = "";
  for (let i = 1; i <= 5; i++) {
    out += `<span class="star ${i <= score ? "on" : ""}">★</span>`;
  }
  return out;
}

function getDailyFortune(signKey, date = new Date()) {
  const sign = ZODIAC_SIGNS[signKey] || ZODIAC_SIGNS.aries;
  const dateKey = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  const base = hashString(`${signKey}|${dateKey}`);

  const scores = {
    overall: (base % 3) + 3,                 // 3-5
    career: ((Math.floor(base / 7)) % 3) + 2, // 2-4
    love: ((Math.floor(base / 13)) % 3) + 2,  // 2-4
    money: ((Math.floor(base / 17)) % 3) + 2, // 2-4
    health: ((Math.floor(base / 19)) % 3) + 2 // 2-4
  };
  // slightly vary overall feel
  if ((base % 5) === 0) scores.overall = Math.min(5, scores.overall + 1);
  if ((base % 11) === 0) scores.health = Math.max(2, scores.health - 1);

  const level = scoreLabel(scores.overall).level;
  const summary = seededPick(FORTUNE_TEXT[level], base);
  const color = seededPick(LUCKY_COLORS, Math.floor(base / 3));
  const number = (base % 9) + 1;
  const focus = seededPick(LUCKY_FOCUS, Math.floor(base / 5));

  const adviceMap = {
    high: `今天適合把握 ${focus} 的機會，行動力會帶來好結果。`,
    mid: `今天以 ${focus} 為主，穩穩做就能累積好運。`,
    low: `今天先從 ${focus} 開始，避免太趕，反而更順利。`,
  };

  return {
    signKey,
    signName: sign.name,
    signIcon: sign.icon,
    dateKey,
    scores,
    summary,
    luckyColor: color,
    luckyNumber: number,
    focus,
    advice: adviceMap[level],
  };
}

function renderFortune(result) {
  if (!result) return;
  $("fortuneDate").textContent = formatDate(new Date());
  $("fortuneSignBadge").textContent = result.signIcon;
  $("fortuneTitle").textContent = `${result.signName} 今日運勢`;
  $("fortuneSub").textContent = result.summary;
  $("fortuneStars").innerHTML = starsHtml(result.scores.overall);

  $("fortuneOverall").textContent = scoreLabel(result.scores.overall).text;
  $("fortuneCareer").textContent = scoreLabel(result.scores.career).text;
  $("fortuneLove").textContent = scoreLabel(result.scores.love).text;
  $("fortuneMoney").textContent = scoreLabel(result.scores.money).text;
  $("fortuneHealth").textContent = scoreLabel(result.scores.health).text;
  $("fortuneLucky").textContent = `${result.luckyColor} / ${result.luckyNumber}`;

  $("fortuneAdviceText").textContent = result.advice;
}

function showFortune() {
  const signKey = $("fortuneSign") ? $("fortuneSign").value : (settings.zodiac || "aries");
  settings.zodiac = signKey;
  saveSettings(settings);
  const result = getDailyFortune(signKey, new Date());
  renderFortune(result);
}

function initFortuneUI() {
  const signSelect = $("fortuneSign");
  if (signSelect) {
    signSelect.value = settings.zodiac && ZODIAC_SIGNS[settings.zodiac] ? settings.zodiac : "aries";
  }
  $("fortuneDate").textContent = formatDate(new Date());
  // Render default preview for saved zodiac
  renderFortune(getDailyFortune((signSelect && signSelect.value) || "aries", new Date()));
}

// =====================
// Page navigation
// =====================
let currentPage = "home";

function switchPage(page) {
  currentPage = page;

  document.querySelectorAll(".nav-btn[data-page]").forEach(btn => {
    const isActive = btn.getAttribute("data-page") === page;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-current", isActive ? "page" : "false");
  });

  document.querySelectorAll(".page[data-page]").forEach(section => {
    section.classList.toggle("active", section.getAttribute("data-page") === page);
  });

  // When switching to news page, make sure current tab content is rendered
  if (page === "news") {
    renderNews(currentNewsTab);
  }
}

// =====================
// Settings modal
// =====================
function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add("show");
  el.setAttribute("aria-hidden", "false");
}
function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove("show");
  el.setAttribute("aria-hidden", "true");
}

function openFigureModal() {
  const modal = $("figureModal");
  const mount = $("figureModalMount");
  const svg = $("mannequinSvg");
  if (!modal || !mount || !svg) return;
  if (!mount.contains(svg)) mount.appendChild(svg);
  modal.classList.add("show");
  modal.setAttribute("aria-hidden", "false");
}

function closeFigureModal() {
  const modal = $("figureModal");
  const homeMount = $("mannequinMount");
  const svg = $("mannequinSvg");
  if (homeMount && svg && !homeMount.contains(svg)) {
    homeMount.appendChild(svg);
  }
  if (modal) {
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  }
}

function syncSettingsForm() {
  $("inputName").value = settings.name;
  $("inputAutoSpeak").checked = !!settings.autoSpeak;

  const select = $("inputLocationSelect");
  if (select) {
    const target = `${Number(settings.lat).toFixed(4)},${Number(settings.lon).toFixed(4)},${settings.locationName}`;
    // try exact match by lat/lon/name
    let found = false;
    for (const opt of select.options) {
      const [lat, lon, name] = opt.value.split(",");
      if (name === settings.locationName || (Math.abs(Number(lat) - Number(settings.lat)) < 0.05 && Math.abs(Number(lon) - Number(settings.lon)) < 0.05)) {
        select.value = opt.value;
        found = true;
        break;
      }
    }
    if (!found) {
      // fallback to Taipei
      select.selectedIndex = 0;
    }
  }
}

function applySettingsToUI() {
  $("userLabel").textContent = settings.name || "家人";
  $("locationLabel").textContent = settings.locationName || "—";

  document.title = `Modern Magic Mirror - ${settings.locationName || "Home"}`;
}

function openSettings() {
  syncSettingsForm();
  openModal("settingsModal");
}

function saveSettingsFromForm() {
  const locVal = $("inputLocationSelect") ? $("inputLocationSelect").value : "";
  let lat = DEFAULT_SETTINGS.lat;
  let lon = DEFAULT_SETTINGS.lon;
  let locationName = DEFAULT_SETTINGS.locationName;
  if (locVal) {
    const parts = locVal.split(",");
    lat = parseFloat(parts[0]) || DEFAULT_SETTINGS.lat;
    lon = parseFloat(parts[1]) || DEFAULT_SETTINGS.lon;
    locationName = (parts.slice(2).join(",") || DEFAULT_SETTINGS.locationName).trim();
  }

  const next = {
    ...settings,
    name: $("inputName").value.trim() || "家人",
    locationName,
    lat,
    lon,
    autoSpeak: $("inputAutoSpeak").checked,
  };
  settings = next;
  saveSettings(settings);
  applySettingsToUI();
  closeModal("settingsModal");
  updateClock();
  fetchWeather();
  setStatus("設定已儲存");
}

function resetSettings() {
  settings = { ...DEFAULT_SETTINGS };
  saveSettings(settings);
  syncSettingsForm();
  applySettingsToUI();
  updateClock();
  fetchWeather();
  setStatus("已恢復預設設定");
}

// =====================
// Event modal
// =====================
function openEventModal() {
  const dateInput = $("inputEventDate");
  if (dateInput) dateInput.value = selectedDate || ymd(new Date());
  $("inputEventTime").value = "";
  $("inputEventText").value = "";
  openModal("eventModal");
  $("inputEventTime").focus();
}

function saveEventFromForm() {
  const date = ($("inputEventDate")?.value || selectedDate || ymd(new Date())).trim();
  const time = $("inputEventTime").value;
  const text = $("inputEventText").value.trim();
  if (!text) {
    $("inputEventText").focus();
    return;
  }
  addEvent(time, text, date);
  closeModal("eventModal");
}

// =====================
// Status
// =====================
function setStatus(msg) {
  $("statusText").textContent = msg;
}

// =====================
// Scores (sports results)
// =====================
async function loadScores() {
  const box = $("scoresList");
  if (!box) return;
  try {
    const res = await fetch("/api/scores", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    scoresCache = Array.isArray(data.items) ? data.items : [];
    renderScores(scoresCache, data.source || "demo");
  } catch (e) {
    console.warn("Scores unavailable:", e.message);
    if (!scoresCache.length) {
      scoresCache = [
        { league: "CPBL", home: "統一獅", away: "中信兄弟", homeScore: 4, awayScore: 2, status: "已結束", time: "今晚 18:35" },
        { league: "NBA", home: "Lakers", away: "Warriors", homeScore: 112, awayScore: 108, status: "已結束", time: "Today" },
      ];
    }
    renderScores(scoresCache, "demo");
  }
}

function renderScores(items, source = "demo") {
  const box = $("scoresList");
  if (!box) return;
  if (!items.length) {
    box.innerHTML = `<div class="muted">目前沒有比分資料。</div>`;
    return;
  }
  box.innerHTML = items.map(it => `
    <div class="score-item">
      <div class="score-top"><span>${escapeHtml(it.league || "賽事")}</span><span>${escapeHtml(it.time || "")}</span></div>
      <div class="score-main">
        <div class="score-team home">${escapeHtml(it.home || "")}</div>
        <div class="score-val">${escapeHtml(String(it.homeScore ?? "-"))} : ${escapeHtml(String(it.awayScore ?? "-"))}</div>
        <div class="score-team away">${escapeHtml(it.away || "")}</div>
      </div>
      <div class="score-status">${escapeHtml(it.status || "")}${source === "demo" ? " · 示範資料" : ""}</div>
    </div>
  `).join("");
}

// =====================
// Media player
// =====================
function handleMediaFile(file) {
  const audio = $("audioPlayer");
  const video = $("videoPlayer");
  const status = $("mediaStatus");
  if (!file || !audio || !video) return;
  const url = URL.createObjectURL(file);
  const isVideo = file.type.startsWith("video/");
  const isAudio = file.type.startsWith("audio/");
  audio.pause(); video.pause();
  audio.style.display = "none"; video.style.display = "none";
  audio.removeAttribute("src"); video.removeAttribute("src");
  if (isVideo) {
    video.src = url; video.style.display = "block"; video.load();
    if (status) status.textContent = `已載入影片：${file.name}`;
  } else {
    audio.src = url; audio.style.display = "block"; audio.load();
    if (status) status.textContent = `已載入音訊：${file.name}`;
  }
  setStatus("媒體檔案已載入");
}

// =====================
// Voice commands (Web Speech Recognition)
// =====================
function setVoiceStatus(msg) {
  const el = $("voiceStatus");
  if (el) el.textContent = msg;
}

function setAssistantReply(msg) {
  const el = $("assistantReply");
  if (el) el.textContent = msg;
}

function startVoiceCommand() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert("此瀏覽器不支援語音辨識（建議 Chrome）。");
    setVoiceStatus("此瀏覽器不支援語音辨識");
    return;
  }
  if (recognizing && recognition) {
    try { recognition.stop(); } catch {}
    return;
  }
  recognition = new SR();
  recognition.lang = "zh-TW";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognizing = true;
  setVoiceStatus("聆聽中…請說指令");
  setStatus("語音辨識中…");

  recognition.onresult = (event) => {
    const text = (event.results?.[0]?.[0]?.transcript || "").trim();
    setVoiceStatus(`辨識：${text}`);
    const input = $("assistantTextInput");
    if (input) input.value = text;
    handleVoiceCommand(text, { source: "voice" });
  };
  recognition.onerror = (e) => {
    console.warn("Speech recognition error", e.error);
    setVoiceStatus(`語音辨識錯誤：${e.error || "unknown"}`);
    setStatus("語音辨識失敗");
  };
  recognition.onend = () => {
    recognizing = false;
    setStatus("魔鏡運作中");
  };
  try { recognition.start(); } catch (e) { recognizing = false; setVoiceStatus("無法啟動語音辨識"); }
}

function handleVoiceCommand(text, opts = {}) {
  const raw = (text || "").trim();
  const t = raw.toLowerCase();
  const speak = opts.speak !== false; // text commands also reply by voice by default
  if (!t) return;

  const has = (...words) => words.some(w => t.includes(w));
  const reply = (msg) => {
    setAssistantReply(msg);
    setVoiceStatus(`已處理指令：${raw}`);
    if (speak) speakText(msg);
  };

  if (has("天氣", "氣溫", "下雨", "會不會冷", "幾度")) {
    switchPage("home");
    reply(window.__weatherBrief || "目前尚未取得天氣資訊。");
    return;
  }
  if (has("新聞", "播報", "報新聞")) {
    switchPage("news");
    const items = (NEWS_FEEDS[currentNewsTab] || []).slice(0, 3);
    const label = currentNewsTab === "global" ? "國際新聞" : currentNewsTab === "sports" ? "賽事新聞" : "國內新聞";
    if (!items.length) {
      reply("目前沒有可播報的新聞。");
      return;
    }
    const lines = items.map((n, i) => `${i + 1}. ${n.title}`).join("\n");
    setAssistantReply(`${label}重點：\n${lines}`);
    setVoiceStatus(`已處理指令：${raw}`);
    if (speak) speakCurrentNews();
    return;
  }
  if (has("行程", "行事曆", "提醒")) {
    switchPage("calendar");
    const list = (events || []).slice().sort((a,b)=>(a.time||"").localeCompare(b.time||"")).slice(0,5);
    if (!list.length) {
      reply("今天目前沒有提醒事項。");
      return;
    }
    const lines = list.map(e => `${e.time || "--:--"} ${e.text}`).join("\n");
    setAssistantReply(`今日提醒：\n${lines}`);
    setVoiceStatus(`已處理指令：${raw}`);
    if (speak) speakText(`你今天的提醒有：${list.map(e => `${e.time}${e.text}`).join("。")}`);
    return;
  }
  if (has("穿搭", "穿什麼", "衣服")) {
    switchPage("outfit");
    const summary = $("outfitSummary")?.textContent || "穿搭建議已顯示。";
    const note = $("outfitNote")?.textContent || "";
    reply(`今日穿搭建議：${summary}${note ? `\n${note}` : ""}`);
    return;
  }
  if (has("運勢")) {
    switchPage("fortune");
    showFortune();
    const title = $("fortuneTitle")?.textContent || "今日運勢";
    const advice = $("fortuneAdviceText")?.textContent || "";
    reply(`${title}\n${advice}`);
    return;
  }
  if (has("比分", "賽事結果")) {
    switchPage("news");
    loadScores();
    const top = scoresCache.slice(0,3).map(s => `${s.home} ${s.homeScore}:${s.awayScore} ${s.away}（${s.status}）`);
    if (top.length) {
      reply(`賽事比分：\n${top.join("\n")}`);
    } else {
      reply("目前顯示的是示範比分，請到新聞賽事頁查看。");
    }
    return;
  }
  if (has("總覽", "首頁")) { switchPage("home"); reply("已切換到總覽頁。"); return; }
  if (has("智慧生活", "小助理", "助理頁")) { switchPage("smart"); reply("已切換到智慧生活頁。"); return; }
  if (has("新聞頁", "新聞賽事")) { switchPage("news"); reply("已切換到新聞賽事頁。"); return; }
  if (has("穿搭頁")) { switchPage("outfit"); reply("已切換到穿搭建議頁。"); return; }
  if (has("行事曆頁")) { switchPage("calendar"); reply("已切換到行事曆頁。"); return; }
  if (has("運勢頁")) { switchPage("fortune"); reply("已切換到運勢分析頁。"); return; }

  setVoiceStatus(`未辨識指令：${raw}`);
  setAssistantReply(`我聽到了：「${raw}」\n但還不認識這個指令。\n可試試：今天天氣、播報新聞、我的行程、今日穿搭、今日運勢、賽事比分。\n也可說：切換到總覽/新聞賽事/運勢分析/智慧生活。`);
  if (speak) speakText("我聽到了，但還不認識這個指令。你可以試試看說今天天氣、播報新聞、我的行程、今日穿搭或今日運勢。");
}

function handleAssistantTextSubmit() {
  const input = $("assistantTextInput");
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }
  setAssistantReply(`你輸入：${text}\n處理中...`);
  handleVoiceCommand(text, { source: "text", speak: true });
}

function showVoiceHelp() {
  alert("可用指令範例（語音/打字都可）：\n- 今天天氣 / 會不會下雨\n- 播報新聞\n- 我的行程 / 行事曆\n- 今日穿搭 / 今天穿什麼\n- 今日運勢\n- 賽事比分\n- 切換到總覽/新聞賽事/運勢分析/智慧生活");
}

// =====================
// Wiring
// =====================
function bindEvents() {
  // Page nav
  document.querySelectorAll(".nav-btn[data-page]").forEach(btn => {
    btn.addEventListener("click", () => {
      const page = btn.getAttribute("data-page");
      if (page) switchPage(page);
    });
  });

  $("btnGreeting")?.addEventListener("click", speakGreeting);
  $("btnBriefing")?.addEventListener("click", speakDailyBriefing);
  $("btnVoiceCommand")?.addEventListener("click", startVoiceCommand);
  $("btnVoiceCommand2")?.addEventListener("click", startVoiceCommand);
  $("btnAssistantSend")?.addEventListener("click", handleAssistantTextSubmit);
  $("assistantTextInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAssistantTextSubmit();
    }
  });

  $("btnSettings")?.addEventListener("click", openSettings);
  $("btnCloseSettings")?.addEventListener("click", () => closeModal("settingsModal"));
  $("btnSaveSettings")?.addEventListener("click", saveSettingsFromForm);
  $("btnResetSettings")?.addEventListener("click", resetSettings);

  $("btnAddEvent")?.addEventListener("click", openEventModal);
  $("btnCloseEvent")?.addEventListener("click", () => closeModal("eventModal"));
  $("btnSaveEvent")?.addEventListener("click", saveEventFromForm);
  $("btnCalPrev")?.addEventListener("click", () => shiftCalendarMonth(-1));
  $("btnCalNext")?.addEventListener("click", () => shiftCalendarMonth(1));
  $("btnCalToday")?.addEventListener("click", goToTodayCalendar);

  $("btnFortune")?.addEventListener("click", showFortune);
  $("btnSpeakNews")?.addEventListener("click", speakCurrentNews);
  $("btnRefreshScores")?.addEventListener("click", loadScores);
  $("btnVoiceHelp")?.addEventListener("click", showVoiceHelp);

  // Media
  $("mediaFile")?.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleMediaFile(file);
  });

  // Outfit figure zoom
  $("btnZoomFigure")?.addEventListener("click", openFigureModal);
  const mannequinSvg = $("mannequinSvg");
  if (mannequinSvg) {
    mannequinSvg.addEventListener("click", () => {
      const modalMount = $("figureModalMount");
      if (modalMount && !modalMount.contains(mannequinSvg)) openFigureModal();
    });
    mannequinSvg.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const modalMount = $("figureModalMount");
        if (modalMount && !modalMount.contains(mannequinSvg)) openFigureModal();
      }
    });
  }
  $("btnCloseFigure")?.addEventListener("click", closeFigureModal);
  $("figureModal")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeFigureModal(); });

  // Tabs
  document.querySelectorAll(".tab[data-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      renderNews(btn.getAttribute("data-tab"));
    });
  });

  // Close modals on overlay click
  $("settingsModal")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeModal("settingsModal"); });
  $("eventModal")?.addEventListener("click", (e) => { if (e.target === e.currentTarget) closeModal("eventModal"); });

  // Close on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal("settingsModal");
      closeModal("eventModal");
      closeFigureModal();
    }
    if (e.key === "Enter" && $("eventModal")?.classList.contains("show")) {
      if (document.activeElement && document.activeElement.id === "inputEventText") {
        saveEventFromForm();
      }
    }
  });
}

// =====================
// Init
// =====================
function init() {
  applySettingsToUI();
  updateClock();
  bindEvents();
  try { renderCalendar(); } catch (e) { console.warn("renderCalendar failed:", e); }
  try { renderEvents(); } catch (e) { console.warn("renderEvents failed:", e); }
  renderNews("domestic");
  renderAdvice({});
  renderOutfit({});
  initFortuneUI();
  loadScores();

  // Update clock every second
  setInterval(updateClock, 1000);

  // Fetch weather now and every 10 minutes
  fetchWeather();
  setInterval(fetchWeather, 10 * 60 * 1000);

  // Load live news from local backend (falls back to demo data if unavailable)
  loadAllNews();
  setInterval(() => { loadAllNews(); loadScores(); }, 5 * 60 * 1000);

  // Auto speak greeting (may be blocked by browser until user gesture)
  if (settings.autoSpeak) {
    // Delay slightly so voices can load
    setTimeout(() => {
      try { speakGreeting(); } catch { /* ignore autoplay restrictions */ }
    }, 800);
  }

  // Some browsers load voices async
  if ("speechSynthesis" in window) {
    window.speechSynthesis.onvoiceschanged = () => {
      // voices loaded; no-op, we pick on demand
    };
  }

  console.log("[MagicMirror] Ready. Settings:", settings);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
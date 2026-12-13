# Modern Magic Mirror（家用小魔鏡）

一個可直接在瀏覽器執行的「智慧魔鏡」MVP 儀表板，適合放在平板、電腦螢幕或樹莓派 + 顯示器上當作家用小魔鏡。

## 已實作

- **即時時鐘 / 日期 / 問安語**：依時間顯示早安、午安、晚安。
- **語音問安（TTS）**：使用瀏覽器 Web Speech API 朗讀問安與天氣摘要。
- **今日晨報 / 新聞播報**：可語音播報天氣、行程與新聞重點。
- **天氣與環境資訊**：使用 [Open-Meteo](https://open-meteo.com/)（免 API Key）取得
  - 即時氣溫 / 體感溫度
  - 今日最高最低
  - 降雨機率
  - 紫外線 UV
  - 空氣品質 AQI（US AQI / PM2.5）
- **智慧提醒**：依天氣自動產生「帶傘 / 加衣 / 防曬 / 戴口罩」建議。
- **今日穿搭建議**：依氣溫、降雨、UV、空氣品質給出穿搭與配件建議，並提供可放大的穿搭示意圖。
- **今日行事曆提醒**：可新增/刪除提醒事項，儲存在瀏覽器 localStorage。
- **重點訊息面板（真實新聞）**：透過本機後端 `/api/news` 抓取 RSS，提供「國內 / 國際 / 賽事」即時標題與連結（含快取）。
- **賽事比分（示範）**：透過 `/api/scores` 提供示範比分資料（可改接真實來源）。
- **今日運勢分析**：可選星座並產生今日運勢分析。
- **AI / 語音助理**：支援語音指令與文字輸入指令（例如天氣、新聞、行程、穿搭、運勢、比分、切換頁面）。
- **音樂 / 影片播放器**：可播放本機音訊或影片檔。
- **設定面板**：可設定名稱、地點（下拉選單）、自動語音問安。

## 快速開始（建議：含本機後端）

### 方法 1：啟動 Python 本機後端（推薦）
這個專案提供 **Python 後端**（`server.py`，只使用標準函式庫，不用另外安裝套件）。

```powershell
cd "C:UsersickyOneDrive文件預設專案"
python server.py
```

然後用瀏覽器打開：`http://localhost:3000`

可用 API：
- `http://localhost:3000/api/health`
- `http://localhost:3000/api/news?category=domestic`（國內）
- `http://localhost:3000/api/news?category=global`（國際）
- `http://localhost:3000/api/news?category=sports`（賽事）
- `http://localhost:3000/api/scores`（賽事比分示範）

> 如果你的電腦是用 `py` 啟動 Python，可改用：`py server.py`

### 方法 2：直接打開前端（不啟動後端）
直接用瀏覽器開啟 `index.html` 也可使用天氣、穿搭、行事曆、語音等功能；但新聞/比分區會因為沒有後端 API 而退回內建示範資料。

> 建議使用 Chrome / Edge。語音功能可能需要使用者先點擊一次頁面按鈕才可播放。

## 專案結構

```text
.
├── index.html   # 頁面結構（含上方分頁切換）
├── styles.css   # 魔鏡深色 UI 樣式
├── app.js       # 前端邏輯（天氣、建議、行事曆、語音、新聞載入、分頁切換）
├── server.py    # Python 本機後端（靜態檔案 + /api/news + /api/scores）
├── server.js    #（舊版 Node.js 後端，可留存參考）
└── README.md    # 說明文件
```

## 介面說明（已分頁）

上方導覽列可切換頁面（不會把所有功能擠在同一頁）：
- **總覽**：時間/問安 + 天氣與環境提醒
- **穿搭建議**：依天氣產生穿搭與配件建議（示意圖可放大）
- **行事曆**：新增/刪除今日提醒（localStorage）
- **新聞賽事**：國內/國際/賽事即時新聞 + 賽事比分
- **運勢分析**：星座選擇與今日運勢分析
- **智慧生活**：語音/文字助理、媒體播放

## AI / 語音助理可用指令（範例）

可用語音或打字輸入：
- 今天天氣 / 會不會下雨
- 播報新聞
- 我的行程 / 行事曆
- 今日穿搭 / 今天穿什麼
- 今日運勢
- 賽事比分
- 切換到總覽 / 新聞賽事 / 運勢分析 / 智慧生活

## 如何客製化

### 1) 修改預設位置與名稱
- 在畫面右上角「⚙ 設定」中修改（會存到 localStorage）。
- 或直接修改 `app.js` 裡的 `DEFAULT_SETTINGS`。

### 2) 真實新聞 / 賽事 / 爬蟲資料
已實作本機後端 `server.py`（Python 標準函式庫，無需 pip 安裝套件）：
- `GET /api/news?category=domestic|global|sports`
- 後端會依分類嘗試多個 RSS 來源，合併去重後回傳 JSON 給前端
- 內建快取，避免頻繁請求來源
- 前端 `app.js` 會自動呼叫 API；若後端沒開，會退回示範資料

目前內建來源（可在 `server.py` 的 `FEEDS` 修改）：
- **國內**：Google News(TW) + 自由時報 RSS + 聯合新聞網 RSS
- **國際**：Google News(US) + BBC World RSS
- **賽事**：Google News Sports(TW) + UDN 運動 RSS + ESPN RSS

**想改成「真正爬特定網站」的做法（下一步可做）：**
- 在 `server.py` 新增來源抓取函式（HTML 頁面）
- 用 Python 抓 HTML → 解析（可用 `beautifulsoup4` / `requests` / `playwright`）→ 整理成同樣的 `items` 格式
- 注意來源網站的使用條款、robots 規範與請求頻率限制

### 3) 接上 Google 行事曆
- MVP 目前用 localStorage。正式版可改為：
  - Google Calendar API（OAuth）
  - 或自建後端同步行事曆，再由前端顯示

### 4) 加入語音辨識（Voice Recognition）
可用 Web Speech Recognition（瀏覽器內建，Chrome 支援較佳）：
- 問「今天天氣如何？」→ 朗讀天氣摘要
- 問「我今天有什麼行程？」→ 朗讀行事曆

### 5) 接通知服務（可選）
- 可接 Email / Telegram Bot / 其他通知 API：推播提醒、遠端新增行事曆、查天氣
- 這個魔鏡頁面可作為家庭資訊看板的前端

## 注意事項

- 天氣與空氣品質資料來源為 Open-Meteo，實際可用性依網路與服務狀態而定。
- 新聞來源透過後端彙整 RSS；若要上線或商用，請確認來源授權與使用規範。
- 運勢等模組建議以「生活娛樂與提醒」為定位，不作醫療或專業決策依據。

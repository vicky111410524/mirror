/**
 * Modern Magic Mirror - Local backend (no external dependencies)
 *
 * Provides:
 * - Static hosting for the frontend (index.html, styles.css, app.js)
 * - /api/news?category=domestic|global|sports  (fetches Google News RSS and returns JSON)
 * - /api/health
 *
 * Run:
 *   node server.js
 * Then open:
 *   http://localhost:3000
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const ROOT = __dirname;

const FEEDS = {
  domestic: "https://news.google.com/rss?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
  global: "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en",
  sports: "https://news.google.com/rss/headlines/section/topic/SPORTS?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
};

const CATEGORY_LABEL = {
  domestic: "國內",
  global: "國際",
  sports: "賽事",
};

// Simple in-memory cache to avoid hammering feeds
const cache = new Map(); // key -> { ts, data }
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(payload);
}

function serveStatic(reqUrl, res) {
  let filePath = reqUrl.pathname === "/" ? "/index.html" : reqUrl.pathname;
  // prevent path traversal
  const safePath = path.normalize(filePath).replace(/^([.][.][/\\])+/, "");
  const fullPath = path.join(ROOT, safePath);

  if (!fullPath.startsWith(ROOT)) {
    return send(res, 403, "Forbidden");
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      return send(res, 404, "Not Found");
    }
    const ext = path.extname(fullPath).toLowerCase();
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
    };
    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=300",
    });
    res.end(data);
  });
}

function decodeHtmlEntities(str) {
  if (!str) return "";
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function extractTag(block, tag) {
  // Handles <tag>...</tag> and <tag attr="...">...</tag>
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeHtmlEntities(m[1]) : "";
}

function extractSource(block) {
  // Google News RSS often includes <source url="...">Source Name</source>
  const m = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
  if (m) return decodeHtmlEntities(m[1]);
  // fallback: try to parse from title " - Source"
  const title = extractTag(block, "title");
  const parts = title.split(" - ");
  if (parts.length > 1) return parts.slice(-1)[0].trim();
  return "Google News";
}

function cleanTitle(rawTitle, source) {
  if (!rawTitle) return "";
  let t = rawTitle.trim();
  // Google News titles often end with " - SourceName"
  if (source) {
    const suffix = ` - ${source}`;
    if (t.toLowerCase().endsWith(suffix.toLowerCase())) {
      t = t.slice(0, -suffix.length).trim();
    }
  } else {
    const idx = t.lastIndexOf(" - ");
    if (idx > 0) t = t.slice(0, idx).trim();
  }
  return t;
}

function parseRss(xml, category) {
  const items = [];
  const itemBlocks = xml.match(/<item>([\s\S]*?)<\/item>/gi) || [];
  for (const block of itemBlocks.slice(0, 12)) {
    const rawTitle = extractTag(block, "title");
    const link = extractTag(block, "link");
    const pubDate = extractTag(block, "pubDate");
    const source = extractSource(block);
    const title = cleanTitle(rawTitle, source);

    let time = "";
    if (pubDate) {
      const d = new Date(pubDate);
      if (!Number.isNaN(d.getTime())) {
        // display in local time
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        const month = d.getMonth() + 1;
        const day = d.getDate();
        time = `${month}/${day} ${hh}:${mm}`;
      }
    }

    if (title) {
      items.push({
        source: source || "Google News",
        time: time || "最新",
        tag: category === "sports" ? "sport" : category === "global" ? "global" : "local",
        title,
        url: link || "",
      });
    }
  }
  return items;
}

async function fetchFeed(category) {
  const feedUrl = FEEDS[category];
  if (!feedUrl) throw new Error("Unknown category");

  const cached = cache.get(category);
  const now = Date.now();
  if (cached && now - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(feedUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "ModernMagicMirror/1.0 (+local)",
        "Accept": "application/rss+xml, application/xml, text/xml, */*",
      },
    });
    if (!resp.ok) {
      throw new Error(`Feed HTTP ${resp.status}`);
    }
    const xml = await resp.text();
    const items = parseRss(xml, category);
    const payload = {
      ok: true,
      category,
      label: CATEGORY_LABEL[category] || category,
      updatedAt: new Date().toISOString(),
      count: items.length,
      items,
    };
    cache.set(category, { ts: now, data: payload });
    return payload;
  } finally {
    clearTimeout(timeout);
  }
}

async function handleApi(reqUrl, res) {
  if (reqUrl.pathname === "/api/health") {
    return send(res, 200, { ok: true, service: "modern-magic-mirror", time: new Date().toISOString() });
  }

  if (reqUrl.pathname === "/api/news") {
    const category = (reqUrl.searchParams.get("category") || "domestic").toLowerCase();
    if (!FEEDS[category]) {
      return send(res, 400, { ok: false, error: "Invalid category. Use domestic|global|sports" });
    }
    try {
      const data = await fetchFeed(category);
      return send(res, 200, data);
    } catch (err) {
      console.error("[/api/news] error:", err.message);
      // fallback: return empty but structured response
      return send(res, 200, {
        ok: false,
        category,
        label: CATEGORY_LABEL[category] || category,
        updatedAt: new Date().toISOString(),
        error: "Failed to fetch feed",
        items: [],
      });
    }
  }

  return send(res, 404, { ok: false, error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    return send(res, 204, "");
  }

  const reqUrl = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);

  if (reqUrl.pathname.startsWith("/api/")) {
    return handleApi(reqUrl, res);
  }

  // Only allow GET/HEAD for static
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method Not Allowed");
  }

  return serveStatic(reqUrl, res);
});

server.listen(PORT, () => {
  console.log(`Modern Magic Mirror server running at http://localhost:${PORT}`);
  console.log("Endpoints:");
  console.log(`  - http://localhost:${PORT}/`);
  console.log(`  - http://localhost:${PORT}/api/news?category=domestic`);
  console.log(`  - http://localhost:${PORT}/api/news?category=global`);
  console.log(`  - http://localhost:${PORT}/api/news?category=sports`);
});

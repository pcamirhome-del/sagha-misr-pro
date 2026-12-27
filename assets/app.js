"use strict";
/* صاغة مصر برو — أسعار الذهب والعملات البنكية في مصر
   مصادر البيانات (كلها مجانية وبدون مفاتيح):
   - الذهب المصري: Gramaty API (CC BY 4.0) — تحديث كل دقيقة
   - أسعار البنوك: 3omlla — تُجمع كل ساعة وتُبث مع الموقع
   - العالمي: gold-api.com
   الموقع ثابت بالكامل على GitHub Pages: لا خادم ولا Vercel. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem("sagha:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sagha:" + k, JSON.stringify(v)); } catch {} }
};
const fmt = (n, dec = 0) => n === null || n === undefined || !isFinite(n) ? "—" :
  Number(n).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const fmtRate = n => fmt(n, Math.abs(n) >= 100 ? 2 : 4).replace(/0+$/, "").replace(/\.$/, "");
const cairoTime = iso => new Date(iso).toLocaleString("ar-EG", {
  timeZone: "Africa/Cairo", day: "numeric", month: "long", hour: "numeric", minute: "2-digit"
});
function toast(msg, ms = 4200) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, ms);
}
async function fetchJSON(url, timeout = 12000) {
  const c = new AbortController(); const h = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { signal: c.signal, cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } finally { clearTimeout(h); }
}

const state = {
  gold: store.get("gold", null),          // آخر أسعار ذهب محفوظة
  goldDay: null, global: store.get("global", null),
  banks: store.get("banks", null), history: store.get("history", null),
  currency: store.get("currency", "USD"),
  goldDays: 30, chartCache: {}, convReverse: false, prev21: null,
  lastLiveAt: 0, banksLiveAt: null, silver: store.get("silver", null)
};
const KARATS = [
  ["24", "عيار 24", "ذهب خالص 999 — للسبائك"],
  ["22", "عيار 22", "916"],
  ["21", "عيار 21", "875 — الأكثر تداولاً"],
  ["18", "عيار 18", "750 — للمشغولات"],
  ["14", "عيار 14", "585"]
];
const CURRENCY_NAMES = {
  USD: "الدولار الأمريكي", EUR: "اليورو", GBP: "الجنيه الإسترليني", SAR: "الريال السعودي",
  AED: "الدرهم الإماراتي", KWD: "الدينار الكويتي", QAR: "الريال القطري", BHD: "الدينار البحريني",
  OMR: "الريال العماني", JOD: "الدينار الأردني", CHF: "الفرنك السويسري", CAD: "الدولار الكندي",
  AUD: "الدولار الأسترالي", JPY: "الين الياباني (100 ين)", SEK: "الكرونة السويدية",
  NOK: "الكرونة النرويجية", DKK: "الكرونة الدنماركية", CNY: "اليوان الصيني"
};
const CURRENCY_ORDER = ["USD","EUR","GBP","SAR","AED","KWD","QAR","GBP","CHF","CAD","AUD","JPY","CNY","JOD","BHD","OMR","SEK","NOK","DKK"];

/* ================= الذهب ================= */
async function loadGold() {
  /* نفس أرقام eDahab بالحرف: الأساس سعر عيار 24 الحي، وباقي الأعيرة
     محسوبة منه بنفس معادلة eDahab (النسبة من 24 مع حذف الكسور). */
  try {
    const d = await fetchJSON("https://api.gramaty.app/v1/latest.json");
    const base = d && d.prices && d.prices["24"];
    if (!base || !(base.buy > 0)) throw new Error("bad");
    const prices = { "24": { buy: base.buy, sell: base.sell } };
    [22, 21, 18, 14].forEach(k => {
      prices[String(k)] = {
        buy: Math.floor(base.buy * k / 24),
        sell: Math.floor(base.sell * k / 24)
      };
    });
    prices.gold_pound = {
      buy: Math.floor(base.buy * 21 / 24 * 8),
      sell: Math.floor(base.sell * 21 / 24 * 8)
    };
    state.gold = {
      prices, source: "eDahab",
      checked_at: d.checked_at, price_changed_at: d.price_changed_at
    };
    store.set("gold", state.gold);
    state.lastLiveAt = Date.now();
    renderGold(); checkAlert(); tickLive();
    return;
  } catch {}
  /* احتياطي: شاشة سوق الصاغة الحية */
  try {
    const rows = await fetchJSON("https://egyprice.com/api/gold-prices/latest");
    const byKarat = {};
    rows.forEach(r => { if (r.source === "سوق الصاغة") byKarat[r.karat] = r; });
    if (!byKarat[21] || !byKarat[24]) throw new Error("bad");
    const prices = {};
    [14, 18, 21, 22, 24].forEach(k => {
      if (byKarat[k]) prices[String(k)] = { buy: byKarat[k].sellPrice, sell: byKarat[k].buyPrice };
    });
    prices.gold_pound = byKarat[100]
      ? { buy: byKarat[100].sellPrice, sell: byKarat[100].buyPrice }
      : { buy: prices["21"].buy * 8, sell: prices["21"].sell * 8 };
    state.gold = {
      prices, source: "شاشة سوق الصاغة",
      checked_at: byKarat[21].createdAtUtc, price_changed_at: byKarat[21].createdAtUtc
    };
    store.set("gold", state.gold);
    state.lastLiveAt = Date.now();
    renderGold(); checkAlert(); tickLive();
  } catch {
    if (state.gold) renderGold();
    tickLive();
  }
}
async function loadGoldDay() {
  try {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
    const [y, m, dd] = today.split("-");
    state.goldDay = await fetchJSON(`https://api.gramaty.app/v1/archive/${y}/${m}/${dd}.json`);
    renderGold();
  } catch {}
}
function tickLive() {
  const dot = $("#liveDot"), txt = $("#liveText");
  const offlineBar = $("#offlineBar");
  if (!navigator.onLine && !(state.lastLiveAt && Date.now() - state.lastLiveAt < 90000)) {
    dot.className = "dot stale";
    txt.textContent = "غير متصل بالإنترنت — آخر أسعار محفوظة، وهنرجع لحظي أول ما النت يرجع";
    offlineBar.hidden = false; offlineBar.style.display = "";
    return;
  }
  offlineBar.hidden = true; offlineBar.style.display = "none";
  const ageSec = state.lastLiveAt ? Math.floor((Date.now() - state.lastLiveAt) / 1000) : null;
  if (ageSec !== null && ageSec <= 90) {
    dot.className = "dot live";
    txt.textContent = `متصل أونلاين لحظي • آخر تحديث قبل ${ageSec} ثانية`;
  } else if (ageSec !== null) {
    dot.className = "dot stale";
    txt.textContent = "جاري إعادة الاتصال بالسوق…";
    if (ageSec > 95 && !tickLive._retrying) {
      tickLive._retrying = true;
      refreshAll(false).finally(() => tickLive._retrying = false);
    }
  } else {
    dot.className = "dot";
    txt.textContent = "جاري الاتصال بالسوق…";
  }
}
function renderGold() {
  const g = state.gold; if (!g) return;
  const p = g.prices, k21 = p["21"];
  const hero = $("#hero21");
  hero.textContent = fmt(k21.buy);
  if (state.prev21 !== null && state.prev21 !== k21.buy) {
    hero.classList.remove("flash-up", "flash-down"); void hero.offsetWidth;
    hero.classList.add(k21.buy > state.prev21 ? "flash-up" : "flash-down");
  }
  state.prev21 = k21.buy;
  $("#hero21Buy").textContent = fmt(k21.buy) + " ج";
  $("#hero21Sell").textContent = fmt(k21.sell) + " ج";
  $("#heroPound").textContent = fmt(p.gold_pound.buy) + " ج";
  const prevClose = state.goldDay && state.goldDay.change_21k && state.goldDay.change_21k.previous_close;
  const chEl = $("#heroChange");
  if (prevClose) {
    const amount = k21.buy - prevClose, percent = amount / prevClose * 100;
    const arrow = amount > 0 ? "▲" : amount < 0 ? "▼" : "●";
    chEl.className = "change " + (amount > 0 ? "up" : amount < 0 ? "down" : "flat");
    chEl.textContent = `${arrow} ${fmt(Math.abs(amount))} جنيه (${fmt(Math.abs(percent), 2)}%) عن إغلاق أمس`;
  } else chEl.textContent = "—";
  $("#goldUpdated").textContent =
    `متصل أونلاين لحظي — نفس أرقام ${g.source || "eDahab"} بالحرف · آخر تحديث: ${cairoTime(g.checked_at)} بتوقيت القاهرة`;

  const rows = KARATS.map(([k, name, sub]) => {
    const v = p[k]; if (!v) return "";
    return `<tr${k === "21" ? ' class="best-row"' : ""}>
      <td><b>${name}</b><span class="sub">${sub}</span></td>
      <td class="num"><b>${fmt(v.buy)}</b></td>
      <td class="num">${fmt(v.sell)}</td>
      <td class="num">${fmt(v.buy - v.sell)}</td></tr>`;
  }).join("") + `<tr>
      <td><b>الجنيه الذهب</b><span class="sub">8 جرام عيار 21 — بدون مصنعية</span></td>
      <td class="num"><b>${fmt(p.gold_pound.buy)}</b></td>
      <td class="num">${fmt(p.gold_pound.sell)}</td>
      <td class="num">${fmt(p.gold_pound.buy - p.gold_pound.sell)}</td></tr>
    <tr>
      <td><b>الأوقية بالجنيه</b><span class="sub">31.1035 جرام عيار 24</span></td>
      <td class="num"><b>${fmt(p["24"].buy * 31.1035)}</b></td>
      <td class="num">${fmt(p["24"].sell * 31.1035)}</td>
      <td class="num">${fmt((p["24"].buy - p["24"].sell) * 31.1035)}</td></tr>`;
  $("#goldTable tbody").innerHTML = rows;
  renderBars(); renderCalc(); renderInvoice(); renderZakat(); renderWallet(); renderGlobal();
}

/* ================= العالمي ================= */
async function loadGlobal() {
  try {
    const [xau, xag] = await Promise.all([
      fetchJSON("https://api.gold-api.com/price/XAU"),
      fetchJSON("https://api.gold-api.com/price/XAG")
    ]);
    state.global = { xau: xau.price, xag: xag.price, at: xau.updatedAt };
    state.lastLiveAt = Date.now();
    store.set("global", state.global); renderGlobal(); tickLive();
  } catch { renderGlobal(); }
}
function bestRate(code, side) {
  const rows = state.banks && state.banks.data[code];
  if (!rows || !rows.length) return null;
  const valid = rows.filter(r => !r.frozenSince && r.buyRate > 0 && r.sellRate > 0);
  if (!valid.length) return null;
  return side === "buy"
    ? valid.reduce((a, b) => b.buyRate > a.buyRate ? b : a)
    : valid.reduce((a, b) => b.sellRate < a.sellRate ? b : a);
}
function renderGlobal() {
  const gl = state.global, usd = bestRate("USD", "buy");
  if (gl) {
    $("#ounceUsd").textContent = "$" + fmt(gl.xau, 2);
    $("#silverUsd").textContent = "$" + fmt(gl.xag, 2);
    if (usd) {
      $("#ounceEgp").textContent = fmt(gl.xau * usd.buyRate) + " ج";
      $("#silverGram").textContent = fmt(gl.xag * usd.buyRate / 31.1035, 2) + " ج";
    }
  }
  if (usd) $("#usdBest").textContent = fmtRate(usd.buyRate) + " ج";
  const OFFICIAL = [["USD","الدولار الأمريكي"],["EUR","اليورو"],["SAR","الريال السعودي"],["AED","الدرهم الإماراتي"],["GBP","الجنيه الإسترليني"],["KWD","الدينار الكويتي"],["QAR","الريال القطري"]];
  const offEl = $("#officialRates");
  if (offEl && state.banks) {
    offEl.innerHTML = OFFICIAL.map(([code, name]) => {
      const r = (state.banks.data[code] || []).find(x => x.bankSlug === "cbe");
      return r ? `<div class="stat"><span>${name} ${code}</span><b dir="ltr">${fmt(r.sellRate, 2)} ج</b></div>` : "";
    }).join("");
  }
  const cbeUsd = state.banks && (state.banks.data.USD || []).find(r => r.bankSlug === "cbe");
  if (cbeUsd) $("#usdOfficial").textContent = fmt(cbeUsd.sellRate, 2) + " ج";
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
  const h = now.getHours();
  $("#marketState").textContent = h >= 11 ? "مفتوح (11 ص – 12 منتصف الليل)" : "يفتح 11 صباحاً — آخر سعر معروض";
  const day = now.getDay();
  $("#worldState").textContent = (day === 0 || day === 6) ? "مغلق — عطلة نهاية الأسبوع" : "مفتوح";
}


/* ================= الفضة ================= */
const SILVER_PURITIES = [
  [999, "عيار 999", "فضة خالصة — للسبائك والادخار"],
  [925, "عيار 925", "إسترليني — للمشغولات والخواتم"],
  [900, "عيار 900", "مشغولات"],
  [800, "عيار 800", "مشغولات شعبية"],
  [600, "عيار 600", "مشغولات شعبية"]
];
const SILVER_BARS = [
  ["سبيكة 1 جرام", 1], ["سبيكة 5 جرام", 5], ["سبيكة 10 جرام", 10],
  ["سبيكة 20 جرام", 20], ["سبيكة أوقية 31.1035 جرام", 31.1035],
  ["سبيكة 50 جرام", 50], ["سبيكة 100 جرام", 100], ["سبيكة 250 جرام", 250],
  ["سبيكة نصف كيلو", 500], ["سبيكة كيلو", 1000]
];
async function loadSilver() {
  try {
    const rows = await fetchJSON("https://egyprice.com/api/silver-prices/latest");
    if (!Array.isArray(rows) || !rows.find(r => r.purity === 999)) return;
    state.silver = rows; store.set("silver", rows);
    state.lastLiveAt = Date.now();
    renderSilver(); tickLive();
  } catch { if (state.silver) renderSilver(); }
}
function silverPrice(purity) {
  const r = state.silver && state.silver.find(x => x.purity === purity);
  return r ? { sell: r.sellPrice, buy: r.buyPrice, at: r.createdAtUtc } : null;
}
function renderSilver() {
  const p999 = silverPrice(999); if (!p999) return;
  $("#heroSilver").textContent = fmt(p999.sell, 2);
  $("#silver999Sell").textContent = fmt(p999.sell, 2) + " ج";
  $("#silver999Buy").textContent = fmt(p999.buy, 2) + " ج";
  $("#silverOunceEgp").textContent = fmt(p999.sell * 31.1035) + " ج";
  if (state.global) $("#silverGlobalLine").textContent =
    "الأوقية عالمياً: $" + fmt(state.global.xag, 2);
  $("#silverUpdated").textContent =
    "متصل أونلاين لحظي — أسعار سوق الفضة الحقيقي من منصة آي صاغة · آخر تحديث: " + cairoTime(p999.at) + " بتوقيت القاهرة";
  $("#silverTable tbody").innerHTML = SILVER_PURITIES.map(([purity, name, sub]) => {
    const v = silverPrice(purity); if (!v) return "";
    return `<tr${purity === 999 ? ' class="best-row"' : ""}>
      <td><b>${name}</b><span class="sub">${sub}</span></td>
      <td class="num"><b>${fmt(v.sell, 2)}</b></td>
      <td class="num">${fmt(v.buy, 2)}</td>
      <td class="num">${fmt(v.sell - v.buy, 2)}</td></tr>`;
  }).join("") + `<tr>
      <td><b>أوقية الفضة</b><span class="sub">31.1035 جرام عيار 999</span></td>
      <td class="num"><b>${fmt(p999.sell * 31.1035)}</b></td>
      <td class="num">${fmt(p999.buy * 31.1035)}</td>
      <td class="num">${fmt((p999.sell - p999.buy) * 31.1035)}</td></tr>`;
  const fee = parseFloat($("#silverFee").value) || 0;
  const p925 = silverPrice(925);
  if (p925) $("#silverTable tbody").innerHTML += `<tr>
      <td><b>الجنيه الفضة</b><span class="sub">8 جرام عيار 925</span></td>
      <td class="num"><b>${fmt(p925.sell * 8)}</b></td>
      <td class="num">${fmt(p925.buy * 8)}</td>
      <td class="num">${fmt((p925.sell - p925.buy) * 8)}</td></tr>`;
  $("#silverBarsTable tbody").innerHTML = SILVER_BARS.map(([name, w]) => {
    const raw = p999.sell * w;
    return `<tr><td><b>${name}</b><span class="sub">عيار 999</span></td>
      <td class="num">${fmt(raw)} ج</td>
      <td class="num"><b>${fmt(raw + fee * w)} ج</b></td>
      <td class="num">${fmt(p999.buy * w)} ج</td></tr>`;
  }).join("");
  renderSilverCalc();
  const gramEl = $("#silverGram");
  if (gramEl) gramEl.textContent = fmt(p999.sell, 2) + " ج";
}
function renderSilverCalc() {
  const purity = +$("#silverPurity").value;
  const v = silverPrice(purity); if (!v) return;
  const w = parseFloat($("#silverWeight").value) || 0;
  $("#silverCalcSell").textContent = fmt(w * v.sell) + " جنيه";
  $("#silverCalcBuy").textContent = fmt(w * v.buy) + " جنيه";
  const pure = w * purity / 999;
  const out = $("#silverZakat");
  if (!w) out.textContent = "نصاب الفضة 595 جراماً من الفضة الخالصة، والزكاة 2.5% من القيمة إذا حال عليها الحول.";
  else if (pure < 595) out.textContent =
    `وزنك يعادل ${fmt(pure, 1)} جرام فضة خالصة، أقل من النصاب (595 جراماً)، فلا زكاة واجبة على هذه الفضة وحدها.`;
  else out.innerHTML =
    `وزنك يعادل ${fmt(pure, 1)} جرام فضة خالصة وبلغ النصاب — الزكاة 2.5% = <b dir="ltr">${fmt(w * v.buy * 0.025)} جنيه</b>.`;
}


/* ================= أخبار الاقتصاد ================= */
function timeAgo(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "الآن";
  if (mins < 60) return "منذ " + mins + " دقيقة";
  const h = Math.round(mins / 60);
  if (h < 24) return "منذ " + h + " ساعة";
  return "منذ " + Math.round(h / 24) + " يوم";
}
async function loadNews() {
  try {
    const d = await fetchJSON("data/news.json?t=" + Date.now());
    if (!d || !Array.isArray(d.items) || !d.items.length) return;
    store.set("news", d);
    renderNews(d);
  } catch {
    const cached = store.get("news", null);
    if (cached) renderNews(cached);
  }
}
function renderNews(d) {
  $("#newsUpdated").textContent =
    "متصل أونلاين لحظي — آخر تحديث للأخبار: " + cairoTime(d.updatedAt) + " بتوقيت القاهرة";
  $("#newsList").innerHTML = d.items.map(n => `
    <a class="news-item" href="${n.link}" target="_blank" rel="noopener">
      <span class="news-title">${n.title}</span>
      <span class="news-meta"><b>${n.source}</b> · ${timeAgo(n.publishedAt)}</span>
    </a>`).join("");
}

/* ================= البنوك والعملات ================= */
async function loadBanks() {
  const bust = Math.floor(Date.now() / 300000);
  for (const url of [`data/banks.json?v=${bust}`, "https://3omlla.com/api/rates"]) {
    try {
      const d = await fetchJSON(url);
      if (d && d.success && d.data && d.data.USD) {
        state.banks = d; store.set("banks", d);
        renderCurrencies(); renderGlobal(); return;
      }
    } catch {}
  }
  if (state.banks) renderCurrencies();
if (state.silver) renderSilver();
  else $("#banksUpdated").textContent = "تعذر جلب أسعار البنوك — اضغط تحديث";
}
/* أسعار بنوك حية مباشرة من المتصفح (EgyPrice) تُدمج فوق قاعدة 3omlla:
   العملات السبع الرئيسية تتحدث لحظياً، وباقي العملات والبنوك من القاعدة. */
const LIVE_CURRENCY = { 1: "USD", 2: "EUR", 3: "SAR", 4: "AED", 5: "GBP", 6: "KWD", 7: "QAR" };
const LIVE_SLUG = {
  ABK: "abk", ADIB: "adib", ALEX: "alexbank", AAIB: "aaib", BDC: "banque-du-caire",
  BM: "banque-misr", CAE: "credit-agricole", CBE: "cbe", CIB: "cib", EGB: "egbank",
  FAIB: "faisal-islamic", NBE: "nbe", QNB: "qnb-alahli", SAIB: "saib"
};
const LIVE_FLAG = { USD: "🇺🇸", EUR: "🇪🇺", SAR: "🇸🇦", AED: "🇦🇪", GBP: "🇬🇧", KWD: "🇰🇼", QAR: "🇶🇦" };
async function loadLiveBanks() {
  try {
    const rows = await fetchJSON("https://egyprice.com/api/currency-rates/latest");
    if (!Array.isArray(rows) || !rows.length) return;
    if (!state.banks) state.banks = { success: true, data: {}, updatedAt: new Date().toISOString() };
    let freshest = 0;
    for (const r of rows) {
      const code = LIVE_CURRENCY[r.currency];
      if (!code || !(r.buyRate > 0) || !(r.sellRate > 0)) continue;
      const slug = LIVE_SLUG[r.bankCode] || r.bankCode.toLowerCase();
      const at = new Date(r.createdAtUtc).getTime();
      freshest = Math.max(freshest, at);
      const list = state.banks.data[code] = state.banks.data[code] || [];
      const i = list.findIndex(x => x.bankSlug === slug);
      const old = i >= 0 ? list[i] : null;
      const oldAt = old && old.scrapedAt ? new Date(old.scrapedAt.replace(" ", "T") + "Z").getTime() : 0;
      if (old && oldAt > at) continue; // القاعدة أحدث من الحي لهذا البنك
      const merged = {
        bankSlug: slug,
        bankNameAr: old ? old.bankNameAr : r.bankNameArabic,
        bankNameEn: old ? old.bankNameEn : r.bankNameEnglish,
        currencyCode: code, flagEmoji: LIVE_FLAG[code],
        buyRate: r.buyRate, sellRate: r.sellRate,
        buyDiff: old ? old.buyDiff : 0, sellDiff: old ? old.sellDiff : 0,
        frozenSince: (Date.now() - at > 48 * 3600000) ? r.createdAtUtc : null,
        scrapedAt: r.createdAtUtc.replace("T", " ").replace("Z", "")
      };
      if (i >= 0) list[i] = merged; else list.push(merged);
    }
    state.banksLiveAt = freshest ? new Date(freshest).toISOString() : null;
    state.lastLiveAt = Date.now();
    store.set("banks", state.banks);
    renderCurrencies(); renderGlobal(); tickLive();
  } catch { /* القاعدة المحفوظة تفضل شغالة */ }
}
async function loadHistory() {
  try {
    const d = await fetchJSON(`data/history.json?v=${Math.floor(Date.now() / 3600000)}`);
    if (d && d.USD) { state.history = d; store.set("history", d); }
  } catch {}
  renderUsdChart();
}
function normalizeRate(code, v) { return code === "JPY" && v < 5 ? v * 100 : v; }
function renderCurrencies() {
  const d = state.banks; if (!d) return;
  const codes = [...new Set([...CURRENCY_ORDER, ...Object.keys(d.data)])].filter(c => d.data[c]);
  if (!codes.includes(state.currency)) state.currency = "USD";
  $("#currencyChips").innerHTML = codes.map(c => {
    const flag = (d.data[c][0] || {}).flagEmoji || "";
    return `<button class="chip${c === state.currency ? " active" : ""}" data-code="${c}">${flag} ${c}</button>`;
  }).join("");
  $$("#currencyChips .chip").forEach(b => b.onclick = () => {
    state.currency = b.dataset.code; store.set("currency", state.currency); renderCurrencies();
  });
  $("#banksUpdated").textContent = state.banksLiveAt
    ? "متصل أونلاين لحظي — آخر تحديث لشاشات البنوك: " + cairoTime(state.banksLiveAt) + " بتوقيت القاهرة"
    : "آخر تحديث لشاشات البنوك: " + cairoTime(d.updatedAt) + " بتوقيت القاهرة";
  renderBanksTable(); renderConverterOptions(); renderConverter();
}
function renderBanksTable() {
  const code = state.currency;
  const rows = (state.banks.data[code] || []).map(r => ({
    ...r, buy: normalizeRate(code, r.buyRate), sell: normalizeRate(code, r.sellRate)
  })).filter(r => r.buy > 0 && r.sell > 0);
  const valid = rows.filter(r => !r.frozenSince);
  const bb = valid.length ? valid.reduce((a, b) => b.buy > a.buy ? b : a) : null;
  const bs = valid.length ? valid.reduce((a, b) => b.sell < a.sell ? b : a) : null;
  $("#bestBuy").textContent = bb ? fmtRate(bb.buy) : "—";
  $("#bestBuyBank").textContent = bb ? bb.bankNameAr : "—";
  $("#bestSell").textContent = bs ? fmtRate(bs.sell) : "—";
  $("#bestSellBank").textContent = bs ? bs.bankNameAr : "—";
  if (valid.length) {
    const avg = valid.reduce((s, r) => s + (r.buy + r.sell) / 2, 0) / valid.length;
    $("#avgRate").textContent = fmtRate(avg);
    $("#banksCount").textContent = `من ${valid.length} بنك — ${CURRENCY_NAMES[code] || code}`;
  }
  const q = $("#bankSearch").value.trim();
  const sorted = [...rows].sort((a, b) => b.buy - a.buy)
    .filter(r => !q || r.bankNameAr.includes(q) || r.bankNameEn.toLowerCase().includes(q.toLowerCase()));
  $("#banksTable tbody").innerHTML = sorted.map(r => {
    const diff = r.buyDiff || 0;
    const chg = diff > 0 ? `<span class="up">▲ ${fmtRate(Math.abs(diff))}</span>`
      : diff < 0 ? `<span class="down">▼ ${fmtRate(Math.abs(diff))}</span>` : "● ثابت";
    const badges = (bb && r.bankSlug === bb.bankSlug ? '<span class="badge">الأفضل شراءً</span>' : "") +
      (bs && r.bankSlug === bs.bankSlug ? '<span class="badge">الأفضل بيعاً</span>' : "") +
      (r.bankSlug === "cbe" ? '<span class="badge official">رسمي</span>' : "") +
      (r.frozenSince ? '<span class="badge" style="background:var(--muted)">سعر قديم</span>' : "");
    return `<tr${(bb && r.bankSlug === bb.bankSlug) || (bs && r.bankSlug === bs.bankSlug) ? ' class="best-row"' : ""}>
      <td><b>${r.bankNameAr}</b>${badges}<span class="sub">${r.bankNameEn}</span></td>
      <td class="num"><b>${fmtRate(r.buy)}</b></td>
      <td class="num">${fmtRate(r.sell)}</td>
      <td class="num">${fmtRate(r.sell - r.buy)}</td>
      <td>${chg}</td></tr>`;
  }).join("") || '<tr><td colspan="5">لا توجد نتائج مطابقة لبحثك</td></tr>';
}
function renderConverterOptions() {
  const sel = $("#convCurrency");
  const codes = [...new Set([...CURRENCY_ORDER, ...Object.keys(state.banks.data)])].filter(c => state.banks.data[c]);
  sel.innerHTML = codes.map(c => `<option value="${c}">${c} — ${CURRENCY_NAMES[c] || c}</option>`).join("");
  sel.value = state.currency;
}
function renderConverter() {
  if (!state.banks) return;
  const code = $("#convCurrency").value || "USD";
  const amount = parseFloat($("#convAmount").value) || 0;
  const bb = bestRate(code, "buy"), bs = bestRate(code, "sell");
  if (!bb || !bs) { $("#convResult").textContent = "—"; return; }
  const buy = normalizeRate(code, bb.buyRate), sell = normalizeRate(code, bs.sellRate);
  const unit = code === "JPY" ? 100 : 1;
  if (!state.convReverse) {
    $("#convLabel").textContent = `بالجنيه المصري — بسعر أفضل بنك يشتري منك (${bb.bankNameAr})`;
    $("#convResult").textContent = fmt(amount * buy / unit, 2) + " ج";
  } else {
    $("#convLabel").textContent = `${CURRENCY_NAMES[code] || code} — بسعر أفضل بنك يبيع لك (${bs.bankNameAr})`;
    $("#convResult").textContent = fmt(amount * unit / sell, 2) + " " + code;
  }
}

/* ================= السبائك ================= */
const BARS = [
  ["سبيكة ربع جرام", 0.25, "24"], ["سبيكة نصف جرام", 0.5, "24"], ["سبيكة 1 جرام", 1, "24"],
  ["سبيكة 2.5 جرام", 2.5, "24"], ["سبيكة 5 جرام", 5, "24"], ["سبيكة 10 جرام", 10, "24"],
  ["سبيكة 20 جرام", 20, "24"], ["سبيكة أوقية 31.1035 جرام", 31.1035, "24"],
  ["سبيكة 50 جرام", 50, "24"], ["سبيكة 100 جرام", 100, "24"],
  ["سبيكة 250 جرام", 250, "24"], ["سبيكة نصف كيلو", 500, "24"], ["سبيكة كيلو", 1000, "24"],
  ["ربع جنيه ذهب", 2, "21"], ["نصف جنيه ذهب", 4, "21"], ["جنيه ذهب كامل", 8, "21"],
  ["5 جنيه ذهب", 40, "21"], ["10 جنيه ذهب (أونصة جنيهات)", 80, "21"]
];
const COMPANY_FEES = { btc: 85, master: 75, swiss: 70, sagha: 60 };
function renderBars() {
  const g = state.gold; if (!g) return;
  const fee = parseFloat($("#barFee").value) || 0;
  const cashback = parseFloat($("#barCashback").value) || 0;
  $("#barsTable tbody").innerHTML = BARS.map(([name, w, k]) => {
    const raw = g.prices[k].buy * w;
    const withFee = raw + fee * w;
    const resale = g.prices[k].sell * w + cashback * w;
    return `<tr><td><b>${name}</b><span class="sub">عيار ${k}</span></td>
      <td class="num">${fmt(raw)} ج</td>
      <td class="num"><b>${fmt(withFee)} ج</b></td>
      <td class="num">${fmt(resale)} ج</td></tr>`;
  }).join("");
}

/* ================= الحاسبة ================= */
let calcPieces = store.get("calcPieces", [{ w: 10, k: "21" }]);
function renderCalc() {
  const g = state.gold;
  $("#calcRows").innerHTML = calcPieces.map((pc, i) => `
    <div class="calc-row">
      <input type="number" inputmode="decimal" min="0" step="any" value="${pc.w}" data-i="${i}" class="calc-w" placeholder="الوزن بالجرام">
      <select data-i="${i}" class="calc-k">${["24","22","21","18","14"].map(k =>
        `<option value="${k}"${k === pc.k ? " selected" : ""}>عيار ${k}</option>`).join("")}</select>
      <span class="row-val" dir="ltr">${g ? fmt((pc.w || 0) * g.prices[pc.k].buy) + " ج" : "—"}</span>
      ${calcPieces.length > 1 ? `<button class="del" data-del="${i}" title="حذف">✕</button>` : ""}
    </div>`).join("");
  $$(".calc-w").forEach(inp => inp.oninput = () => { calcPieces[+inp.dataset.i].w = parseFloat(inp.value) || 0; saveCalc(); });
  $$(".calc-k").forEach(sel => sel.onchange = () => { calcPieces[+sel.dataset.i].k = sel.value; saveCalc(); });
  $$("[data-del]").forEach(b => b.onclick = () => { calcPieces.splice(+b.dataset.del, 1); saveCalc(); });
  if (!g) return;
  const tw = calcPieces.reduce((s, pc) => s + (pc.w || 0), 0);
  const tb = calcPieces.reduce((s, pc) => s + (pc.w || 0) * g.prices[pc.k].buy, 0);
  const ts = calcPieces.reduce((s, pc) => s + (pc.w || 0) * g.prices[pc.k].sell, 0);
  $("#calcWeight").textContent = fmt(tw, 2) + " جم";
  $("#calcBuy").textContent = fmt(tb) + " جنيه";
  $("#calcSell").textContent = fmt(ts) + " جنيه";
}
function saveCalc() { store.set("calcPieces", calcPieces); renderCalc(); }
function renderInvoice() {
  const g = state.gold; if (!g) return;
  const w = parseFloat($("#invWeight").value) || 0;
  const k = $("#invKarat").value;
  const fee = (parseFloat($("#invFee").value) || 0) + (parseFloat($("#invStamp").value) || 0);
  $("#invGold").textContent = fmt(w * g.prices[k].buy) + " جنيه";
  $("#invFees").textContent = fmt(w * fee) + " جنيه";
  $("#invTotal").textContent = fmt(w * (g.prices[k].buy + fee)) + " جنيه";
}
function renderZakat() {
  const g = state.gold; if (!g) return;
  const w = parseFloat($("#zakatWeight").value) || 0;
  const out = $("#zakatOut");
  if (!w) { out.textContent = "النصاب 85 جراماً من الذهب الخالص، والزكاة 2.5% من القيمة إذا حال عليها الحول."; return; }
  if (w < 85) out.textContent = `وزنك ${fmt(w, 2)} جرام أقل من النصاب (85 جراماً)، فلا زكاة واجبة على هذا الذهب وحده.`;
  else out.innerHTML = `قيمة الذهب <b dir="ltr">${fmt(w * g.prices["24"].sell)} جنيه</b> — الزكاة الواجبة 2.5% = <b dir="ltr">${fmt(w * g.prices["24"].sell * 0.025)} جنيه</b>.`;
}

/* ================= المحفظة ================= */
let holdings = store.get("holdings", []);
function renderWallet() {
  const g = state.gold;
  let value = 0, cost = 0;
  $("#walletTable tbody").innerHTML = holdings.map((h, i) => {
    const v = g ? h.weight * g.prices[h.karat].sell : 0;
    value += v; cost += h.cost;
    const diff = v - h.cost, pct = h.cost ? diff / h.cost * 100 : 0;
    return `<tr><td><b>${h.name}</b><span class="sub">عيار ${h.karat}</span></td>
      <td class="num">${fmt(h.weight, 2)} جم</td>
      <td class="num">${fmt(h.cost)} ج</td>
      <td class="num"><b>${fmt(v)} ج</b></td>
      <td class="num ${diff >= 0 ? "up" : "down"}">${diff >= 0 ? "▲" : "▼"} ${fmt(Math.abs(diff))} ج (${fmt(Math.abs(pct), 1)}%)</td>
      <td><button class="del-btn" data-hdel="${i}" title="حذف">✕</button></td></tr>`;
  }).join("");
  $$("[data-hdel]").forEach(b => b.onclick = () => {
    holdings.splice(+b.dataset.hdel, 1); store.set("holdings", holdings); renderWallet();
  });
  $("#walletEmpty").hidden = holdings.length > 0;
  $("#walletValue").textContent = fmt(value) + " جنيه";
  $("#walletCost").textContent = fmt(cost) + " جنيه";
  const profit = value - cost;
  const el = $("#walletProfit");
  el.textContent = (profit >= 0 ? "▲ " : "▼ ") + fmt(Math.abs(profit)) + " جنيه";
  el.className = profit >= 0 ? "up" : "down";
}

/* ================= الرسوم البيانية ================= */
function drawChart(canvas, points, color) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.height;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.height = h + "px";
  const ctx = canvas.getContext("2d"); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  if (!points || points.length < 2) {
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted");
    ctx.font = "14px Tahoma"; ctx.textAlign = "center";
    ctx.fillText("جاري تحميل بيانات الرسم…", w / 2, h / 2); return;
  }
  const vals = points.map(p => p.v);
  let min = Math.min(...vals), max = Math.max(...vals);
  const pad = (max - min) * 0.12 || max * 0.01; min -= pad; max += pad;
  const X = i => 8 + (w - 16) * i / (points.length - 1);
  const Y = v => 10 + (h - 34) * (1 - (v - min) / (max - min));
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(X(i), Y(p.v)) : ctx.moveTo(X(i), Y(p.v)));
  ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.lineJoin = "round"; ctx.stroke();
  ctx.lineTo(X(points.length - 1), h - 22); ctx.lineTo(X(0), h - 22); ctx.closePath();
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, color + "55"); grad.addColorStop(1, color + "00");
  ctx.fillStyle = grad; ctx.fill();
  const last = points[points.length - 1];
  ctx.beginPath(); ctx.arc(X(points.length - 1), Y(last.v), 4.5, 0, 7);
  ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted");
  ctx.font = "11.5px Tahoma";
  ctx.textAlign = "right"; ctx.fillText(fmt(max - pad), w - 6, 14);
  ctx.fillText(fmt(min + pad), w - 6, h - 26);
  ctx.textAlign = "left"; ctx.fillText(points[0].label, 6, h - 6);
  ctx.textAlign = "right"; ctx.fillText(last.label, w - 6, h - 6);
}
async function loadGoldChart(days) {
  state.goldDays = days;
  const key = "g" + days;
  if (!state.chartCache[key]) {
    const months = days <= 31 ? 2 : days <= 92 ? 4 : 13;
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
    const reqs = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      reqs.push(fetchJSON(`https://api.gramaty.app/v1/archive/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}.json`).catch(() => null));
    }
    const results = await Promise.all(reqs);
    let pts = [];
    results.forEach(m => { if (m && m.days) m.days.forEach(day => {
      const v = day.prices && day.prices["21"] && (day.prices["21"].close ?? day.prices["21"].buy);
      if (v) pts.push({ date: day.date, v });
    }); });
    pts = pts.filter((p, i, a) => i === 0 || p.date !== a[i - 1].date).slice(-days);
    if (state.gold) pts.push({ date: "الآن", v: state.gold.prices["21"].buy });
    state.chartCache[key] = pts;
  }
  const pts = state.chartCache[key];
  drawChart($("#goldChart"), pts.map(p => ({
    v: p.v, label: p.date === "الآن" ? "الآن" : p.date.slice(5)
  })), "#e8b93e");
  if (pts.length > 1) {
    const vals = pts.map(p => p.v), first = vals[0], last = vals[vals.length - 1];
    const diff = last - first, pct = diff / first * 100;
    $("#goldChartMeta").innerHTML =
      `أدنى <b dir="ltr">${fmt(Math.min(...vals))}</b> · أعلى <b dir="ltr">${fmt(Math.max(...vals))}</b> · ` +
      `التغير في الفترة <span class="${diff >= 0 ? "up" : "down"}"><b dir="ltr">${diff >= 0 ? "▲" : "▼"} ${fmt(Math.abs(diff))} (${fmt(Math.abs(pct), 2)}%)</b></span>`;
  }
}
function renderUsdChart() {
  const h = state.history && state.history.USD;
  if (!h || !h.length) { drawChart($("#usdChart"), [], "#2fbf71"); return; }
  drawChart($("#usdChart"), h.map(p => ({ v: p.buy, label: p.date.slice(5) })), "#2fbf71");
  const vals = h.map(p => p.buy);
  $("#usdChartMeta").innerHTML =
    `متوسط شراء البنوك للدولار — أدنى <b dir="ltr">${fmtRate(Math.min(...vals))}</b> · أعلى <b dir="ltr">${fmtRate(Math.max(...vals))}</b> · الآن <b dir="ltr">${fmtRate(vals[vals.length - 1])}</b>`;
}

/* ================= تنبيه السعر ================= */
let alertCfg = store.get("alert", null);
function renderAlertState() {
  $("#alertState").textContent = alertCfg
    ? `تنبيه مفعّل: عندما ${alertCfg.dir === "above" ? "يصل عيار 21 إلى أو أعلى من" : "ينزل عيار 21 إلى أو أقل من"} ${fmt(alertCfg.price)} جنيه. اضغط «فعّل التنبيه» برقم جديد لتغييره.`
    : "التنبيه يعمل أثناء فتح التطبيق، ويصلك إشعار على الجهاز عند تحقق الشرط.";
}
function checkAlert() {
  if (!alertCfg || !state.gold) return;
  const v = state.gold.prices["21"].buy;
  const hit = alertCfg.dir === "above" ? v >= alertCfg.price : v <= alertCfg.price;
  if (!hit) return;
  const msg = `عيار 21 الآن ${fmt(v)} جنيه — تحقق شرط التنبيه (${fmt(alertCfg.price)})`;
  toast("🔔 " + msg, 9000);
  if ("Notification" in window && Notification.permission === "granted")
    new Notification("صاغة مصر برو — تنبيه سعر الذهب", { body: msg, icon: "icons/icon-192.png" });
  alertCfg = null; store.set("alert", null); renderAlertState();
}

/* ================= مشاركة ================= */
async function sharePrices() {
  const g = state.gold;
  const usd = bestRate("USD", "buy");
  const text = g ? [
    "🪙 أسعار الذهب والعملات في مصر — صاغة مصر برو",
    `عيار 24: ${fmt(g.prices["24"].buy)} جنيه`,
    `عيار 21: ${fmt(g.prices["21"].buy)} جنيه`,
    `عيار 18: ${fmt(g.prices["18"].buy)} جنيه`,
    `الجنيه الذهب: ${fmt(g.prices.gold_pound.buy)} جنيه`,
    usd ? `الدولار في البنوك: شراء ${fmtRate(usd.buyRate)} جنيه (${usd.bankNameAr})` : "",
    location.href
  ].filter(Boolean).join("\n") : location.href;
  if (navigator.share) { try { await navigator.share({ title: "صاغة مصر برو", text }); } catch {} }
  else { try { await navigator.clipboard.writeText(text); toast("تم نسخ الأسعار — الصقها في أي مكان"); } catch { toast(text); } }
}

/* ================= التهيئة ================= */
function initTabs() {
  $$(".tab").forEach(t => t.onclick = () => {
    $$(".tab").forEach(x => x.classList.toggle("active", x === t));
    $$(".panel").forEach(p => p.classList.toggle("active", p.id === "tab-" + t.dataset.tab));
    if (t.dataset.tab === "gold") loadGoldChart(state.goldDays);
    if (t.dataset.tab === "currencies") renderUsdChart();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}
function initTheme() {
  const saved = store.get("theme", null);
  if (saved) document.documentElement.dataset.theme = saved;
  const sync = () => $("#themeBtn").textContent = document.documentElement.dataset.theme === "dark" ? "☀" : "🌙";
  sync();
  $("#themeBtn").onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next; store.set("theme", next); sync();
    loadGoldChart(state.goldDays); renderUsdChart();
  };
}
async function refreshAll(manual) {
  const btn = $("#refreshBtn"); btn.classList.add("spinning");
  await Promise.allSettled([loadGold(), loadGlobal(), loadBanks(), loadSilver(), loadNews()]);
  await loadLiveBanks();
  btn.classList.remove("spinning");
  if (manual) toast("تم التحديث — الذهب كل دقيقة والبنوك كل ساعة من شاشاتها");
}
function initPWA() {
  let deferred = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); deferred = e; $("#installBtn").hidden = false;
  });
  $("#installBtn").onclick = async () => {
    if (!deferred) { toast("من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية»"); return; }
    deferred.prompt(); await deferred.userChoice; deferred = null; $("#installBtn").hidden = true;
  };
  if ("serviceWorker" in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      const last = +sessionStorage.getItem("sagha:reloaded") || 0;
      if (reloading || Date.now() - last < 60000) return;
      reloading = true; sessionStorage.setItem("sagha:reloaded", String(Date.now()));
      location.reload();
    });
    navigator.serviceWorker.register("sw.js").then(reg => {
      reg.update().catch(() => {});
      setInterval(() => reg.update().catch(() => {}), 300000);
    }).catch(() => {});
  }
  window.addEventListener("online", () => { tickLive(); refreshAll(false); });
  window.addEventListener("offline", tickLive); tickLive();
}
function initEvents() {
  $("#refreshBtn").onclick = () => refreshAll(true);
  $("#shareBtn").onclick = sharePrices;
  $("#bankSearch").oninput = renderBanksTable;
  $("#convAmount").oninput = renderConverter;
  $("#convCurrency").onchange = e => { state.currency = e.target.value; store.set("currency", state.currency); renderCurrencies(); };
  $("#convSwap").onclick = () => { state.convReverse = !state.convReverse; renderConverter(); };
  $("#barCompany").onchange = e => {
    const saved = store.get("barFees", {});
    $("#barFee").value = saved[e.target.value] ?? COMPANY_FEES[e.target.value];
    renderBars();
  };
  $("#barFee").oninput = () => {
    const saved = store.get("barFees", {});
    saved[$("#barCompany").value] = parseFloat($("#barFee").value) || 0;
    store.set("barFees", saved); renderBars();
  };
  $("#barCashback").value = store.get("barCashback", 25);
  $("#barCashback").oninput = e => { store.set("barCashback", parseFloat(e.target.value) || 0); renderBars(); };
  const savedFees = store.get("barFees", {});
  if (savedFees[$("#barCompany").value] !== undefined) $("#barFee").value = savedFees[$("#barCompany").value];
  $("#silverWeight").oninput = renderSilverCalc;
  $("#silverPurity").onchange = renderSilverCalc;
  $("#silverFee").value = store.get("silverFee", 3);
  $("#silverFee").oninput = e => { store.set("silverFee", parseFloat(e.target.value) || 0); renderSilver(); };
  $("#newsRefresh").onclick = loadNews;
  $("#calcAdd").onclick = () => { calcPieces.push({ w: 5, k: "21" }); saveCalc(); };
  ["invWeight", "invFee", "invStamp"].forEach(id => $("#" + id).oninput = renderInvoice);
  $("#invKarat").onchange = renderInvoice;
  $("#zakatWeight").oninput = renderZakat;
  $$("#goldRange button").forEach(b => b.onclick = () => {
    $$("#goldRange button").forEach(x => x.classList.toggle("active", x === b));
    loadGoldChart(+b.dataset.days);
  });
  $("#alertSet").onclick = async () => {
    const price = parseFloat($("#alertPrice").value);
    if (!price) { toast("اكتب السعر المستهدف أولاً"); return; }
    alertCfg = { dir: $("#alertDir").value, price };
    store.set("alert", alertCfg); renderAlertState();
    if ("Notification" in window && Notification.permission === "default") {
      try { await Notification.requestPermission(); } catch {}
    }
    toast("تم تفعيل التنبيه على " + fmt(price) + " جنيه");
    checkAlert();
  };
  $("#holdingForm").onsubmit = e => {
    e.preventDefault();
    holdings.push({
      name: $("#hName").value.trim(), karat: $("#hKarat").value,
      weight: parseFloat($("#hWeight").value) || 0, cost: parseFloat($("#hCost").value) || 0
    });
    store.set("holdings", holdings); e.target.reset(); renderWallet();
    toast("تمت الإضافة لمحفظتك");
  };
  $("#walletExport").onclick = () => {
    const blob = new Blob([JSON.stringify({ app: "sagha-misr-pro", holdings }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "sagha-wallet-backup.json"; a.click();
    URL.revokeObjectURL(a.href);
  };
  $("#walletImport").onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(d.holdings)) throw new Error("bad");
      holdings = d.holdings; store.set("holdings", holdings); renderWallet();
      toast("تم استيراد المحفظة بنجاح");
    } catch { toast("الملف غير صالح — اختر نسخة احتياطية من التطبيق"); }
  };
  let resizeH;
  window.addEventListener("resize", () => {
    clearTimeout(resizeH);
    resizeH = setTimeout(() => { loadGoldChart(state.goldDays); renderUsdChart(); }, 250);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshAll(false);
  });
}

initTabs(); initTheme(); initEvents(); initPWA(); renderAlertState();
if (state.gold) renderGold();
if (state.banks) renderCurrencies();
if (state.silver) renderSilver();
renderCalc(); renderWallet();
refreshAll(false); loadGoldDay(); loadHistory(); loadGoldChart(30);
setInterval(tickLive, 1000);
setInterval(loadGold, 30000);       // الذهب: فحص كل 30 ثانية (المصدر يحدّث كل دقيقة)
setInterval(loadGlobal, 20000);     // الأوقية والفضة عالمياً
setInterval(loadLiveBanks, 60000);
setInterval(loadSilver, 60000);  // أسعار الفضة حية
setInterval(loadNews, 300000);   // أخبار الاقتصاد  // شاشات البنوك حية مباشرة
setInterval(loadBanks, 300000);     // قاعدة البنوك الكاملة احتياطياً
setInterval(loadGoldDay, 900000);

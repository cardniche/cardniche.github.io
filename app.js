"use strict";
const SB_URL = "https://spyuqzepdkqfrorklgtu.supabase.co";
const SB_KEY = "sb_publishable_51qAI0dwXQi6_cnXs63b3w_4PtJiBzZ";
const sb = supabase.createClient(SB_URL, SB_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

let session = null;   // who is logged in
let photo = null;     // picture shown on the report page: { url }
let run = 0;          // ignores answers from an older page or search
let asked = "";       // what the open report is about

/* ---------- Photos ---------- */
async function shrink(file) {
  const src = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = src; await im.decode();
    const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = el("canvas", { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) });
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.85);
    return { url, b64: url.split(",")[1], canvas: c };
  } finally { URL.revokeObjectURL(src); }
}

/* Photos are read at full size but kept smaller, so many more cards fit in the free storage. */
function keepJpeg(canvas) {
  const k = Math.min(1, 1000 / Math.max(canvas.width, canvas.height)), c = el("canvas", { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) }), x = c.getContext("2d");
  x.imageSmoothingQuality = "high"; x.drawImage(canvas, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.72));
}

/* The photo reader takes one picture, so front and back go in side by side. */
function sideBySide(a, b) {
  const h = Math.min(1400, Math.max(a.height, b.height)), wa = Math.round(a.width * h / a.height), wb = Math.round(b.width * h / b.height);
  const c = el("canvas", { width: wa + wb + 20, height: h }), x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(a, 0, 0, wa, h); x.drawImage(b, wa + 20, 0, wb, h);
  return c;
}
const b64 = (canvas) => canvas.toDataURL("image/jpeg", 0.85).split(",")[1];

async function askReader(image) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error("Please log in again.");
  let res;
  try {
    res = await fetch(SB_URL + "/functions/v1/identify-card", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + data.session.access_token },
      body: JSON.stringify({ image }),
    });
  } catch { throw new Error("We couldn't reach the photo reader. Check your connection and try again."); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.card) throw Object.assign(new Error(body.error || "The photo reader had a problem."), { stop: res.status === 401 || res.status === 429 });
  return body.card;
}
async function readCard(front, back) {
  if (front && back) {
    try { const c = await askReader(b64(sideBySide(front, back))); if (c.is_card !== false) return c; }
    catch (e) { if (e.stop) throw e; }
  }
  const c = await askReader(b64(front ?? back)); // one side alone, also when both together didn't work
  if (c.is_card === false) throw new Error("That doesn't look like a trading card. Try again with the whole card in view, or type the details in.");
  return c;
}

/* Phones: share the photo to the Google app. Computers: copy it, then paste into Google. */
async function lens(canvas, noteBox) {
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  const file = new File([blob], "card.png", { type: "image/png" });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch { /* closed */ }
    return;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    noteBox.textContent = "Photo copied. In the Google tab, click the search box and press Ctrl + V (Cmd + V on a Mac).";
    window.open("https://images.google.com/", "_blank", "noopener");
  } catch { noteBox.replaceChildren("Your browser blocked copying. ", el("a", { href: "https://images.google.com/", target: "_blank", rel: "noopener", textContent: "Open Google Images" }), " and add the photo there."); }
}

/* ---------- Card data page ---------- */
function openReport(query, card, pic, own) {
  history.pushState({ q: query, card, photo: pic ?? null, own: !!own }, "", "?q=" + encodeURIComponent(query));
  showReportPage(query, card, pic, own); scrollTo(0, 0);
}
function showReportPage(query, card, pic, own) {
  const id = ++run, s = (v) => String(v ?? "").trim();
  clearPages(); asked = query; photo = pic ? { url: pic } : null; $("out").hidden = $("top").hidden = false; if (!own) $("webq").value = query;
  showCard({ title: s(card?.player_or_character) || query, lines: card ? [cardLine(card), s(card.notes)] : [] });
  const mine = snap && snap.url === pic ? snap : null;
  if (!own) $("saveBox").replaceChildren(el("button", { className: "btn main", textContent: "Add to My Cards", onclick: () => { addPhoto = mine; openPage("add", { preset: card ?? { player_or_character: query } }); } }));
  if (mine) { const n = el("p", { className: "note" }); $("lensBox").replaceChildren(el("button", { className: "btn", textContent: "Match Photo on Google", onclick: () => lens(mine.canvas, n) }), n); }
  wantButton(query);
  if (card?.confidence && String(card.confidence).toLowerCase() !== "high") topSay("We're not fully sure about this one. If it's wrong, fix the name in the search box.");
  links(query, s(card?.sport_or_game) || (BRANDS.test(query) ? "sports" : ""));
  prices(id, query, card);
  report(id, query, card);
}
function showCard({ title, lines = [] }) {
  $("name").textContent = title; $("sub").textContent = lines.filter(Boolean).join(" · ");
  drawn(title);
  if (photo) picture([photo.url], "Your photo");
}

/* The picture beside the data: your photo, or a real picture found online, or a drawn card until one turns up. */
let picFrom = 0; // 0 drawn, 1 listing or price database, 2 found by the report, 3 your photo
function drawn(title) { picFrom = 0; $("pic").replaceChildren(el("div", { className: "blankcard" }, el("span", { textContent: title }))); $("picNote").textContent = ""; }
function picture(urls, text, rank = 3) {
  const url = urls.find(Boolean); if (!url || rank <= picFrom) return;
  const id = run, im = new Image(); im.alt = text; im.referrerPolicy = "no-referrer";
  im.onload = () => { if (id !== run || rank <= picFrom || im.naturalWidth < 60) return; picFrom = rank; $("pic").replaceChildren(im); $("picNote").textContent = text; };
  im.src = url;
}

const isGame = (g) => /pok|magic|mtg|yu-?gi|lorcana|one piece|digimon|gathering/i.test(g);
function links(query, kind) {
  const q = encodeURIComponent(query), all = [
    ["eBay sold prices", "https://www.ebay.com/sch/i.html?_nkw=" + q + "&LH_Sold=1&LH_Complete=1"],
    ["eBay for sale now", "https://www.ebay.com/sch/i.html?_nkw=" + q],
    ["SportsCardsPro prices", "https://www.sportscardspro.com/search-products?type=prices&q=" + q, "sport"],
    ["PriceCharting prices", "https://www.pricecharting.com/search-products?type=prices&q=" + q, "game"],
    ["TCGplayer", "https://www.tcgplayer.com/search/all/product?q=" + q, "game"],
    ["Mercari", "https://www.mercari.com/search/?keyword=" + q],
    ["MySlabs graded cards", "https://myslabs.com/search/all/?q=" + q],
    ["Google", "https://www.google.com/search?q=" + q],
    ["Google Images", "https://www.google.com/search?udm=2&q=" + q],
    ["Bing Images", "https://www.bing.com/images/search?q=" + q],
  ];
  const want = kind ? (isGame(kind) ? "game" : "sport") : null;
  $("links").replaceChildren(...all.filter((l) => !l[2] || !want || l[2] === want)
    .map(([t, href]) => el("li", {}, el("a", { href, target: "_blank", rel: "noopener", textContent: t }))));
}

/* ---------- Free price databases: Pokemon, Magic, Yu-Gi-Oh ---------- */
const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
const usd = (n) => (n > 0 ? "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null);
const num = (v) => String(v ?? "").split("/")[0].replace(/^#?0*/, "").toLowerCase();

async function pokemon(name, number, set) {
  let list = await getJSON("https://api.tcgdex.net/v2/en/cards?name=" + encodeURIComponent("eq:" + name));
  if (number) { const hit = list.filter((c) => num(c.localId) === num(number)); if (!hit.length) return []; list = hit; }
  list = list.filter((c) => c.image).slice(0, 12);
  let full = (await Promise.all(list.map((c) => getJSON("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(c.id)).catch(() => null)))).filter(Boolean);
  if (set) { const same = full.filter((c) => set.toLowerCase().includes(c.set.name.toLowerCase()) || c.set.name.toLowerCase().includes(set.toLowerCase())); if (same.length) full = same; }
  return full.map((c) => {
    const t = c.pricing?.tcgplayer ?? {}, vals = Object.entries(t).filter(([, v]) => v?.marketPrice > 0);
    return { img: c.image + "/low.webp", name: c.name, sub: c.set.name + " #" + c.localId, price: vals.map(([k, v]) => ({ k: k.replace(/-/g, " "), v: v.marketPrice })),
      href: "https://www.tcgplayer.com/search/pokemon/product?q=" + encodeURIComponent(c.name + " " + c.set.name) };
  });
}
async function magic(name, number, set) {
  const r = await getJSON("https://api.scryfall.com/cards/search?unique=prints&order=released&q=" + encodeURIComponent('!"' + name.replace(/"/g, "") + '" game:paper'));
  let list = r.data;
  if (set) { const same = list.filter((c) => c.set_name.toLowerCase() === set.toLowerCase() || c.set === set.toLowerCase()); if (same.length) list = same; }
  if (number) { const same = list.filter((c) => num(c.collector_number) === num(number)); if (same.length) list = same; }
  return list.map((c) => ({ img: (c.image_uris ?? c.card_faces?.[0]?.image_uris)?.normal, name: c.name, sub: c.set_name + " #" + c.collector_number,
    price: [["regular", c.prices.usd], ["foil", c.prices.usd_foil]].filter((p) => p[1] > 0).map(([k, v]) => ({ k, v: +v })), href: c.scryfall_uri }));
}
async function yugioh(name, number) {
  const c = (await getJSON("https://db.ygoprodeck.com/api/v7/cardinfo.php?name=" + encodeURIComponent(name))).data[0];
  let sets = c.card_sets ?? [];
  if (number) { const same = sets.filter((s) => s.set_code.toLowerCase() === number.toLowerCase()); if (same.length) sets = same; }
  return sets.map((s) => ({ name: c.name, sub: s.set_name + " " + s.set_code + ", " + s.set_rarity, price: +s.set_price > 0 ? [{ k: "", v: +s.set_price }] : [], href: c.ygoprodeck_url }));
}

/* A typed search can hold the name, set, number, year and grade in any order. Every run of words is tried as the card's name,
   and a match only counts when the other words fit that card's set and number. */
const words = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f'\u2018\u2019]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const EXTRA = /^((19|20)\d\d|1st|first|ed|edition|shadowless|unlimited|holo|holofoil|foil|reverse|rookie|rc|near|mint|nm|raw|ungraded|graded|rare|english|tcg|ccg|card|cards|set|the|trading|game)$/;
const BRANDS = /\b(topps|fleer|upper deck|donruss|panini|bowman|prizm|o-?pee-?chee)\b/i;
function readQuery(query) {
  let q = query.replace(/[\u2018\u2019]/g, "'").replace(/\b(psa|bgs|bvg|cgc|sgc|tag)\s*\d+(\.5)?\b/gi, " "), number = "", total = "", soft = false;
  const take = (r) => { const m = q.match(r); if (m) q = q.replace(m[0], " "); return m; };
  let m = take(/#?\b([a-z]{0,5}\d+[a-z]?)\s?\/\s?([a-z]{0,5}\d+)\b/i); if (m) [, number, total] = m;
  else if ((m = take(/\b[a-z0-9]{2,5}-[a-z]{0,4}\d{1,3}\b/i))) number = m[0];
  else if ((m = take(/#\s?([a-z]{0,5}-?\d+[a-z]?)\b/i))) number = m[1];
  else if ((m = q.match(/\D\s+(\d{1,3})\s*$/))) { number = m[1]; soft = true; q = q.replace(/\d+\s*$/, ""); }
  return { list: q.replace(/[,;:()"|]/g, " ").split(/\s+/).filter(Boolean).slice(0, 9), number, total: num(total), soft };
}
/* The Pokemon list only finds names with the right capitals, so phone typing like "dark charizard" is put right here. */
function spellings(run) {
  const t = run.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()), last = t.at(-1), head = t.slice(0, -1).join(" "), all = [run.join(" "), t.join(" ")];
  if (head && /^(ex|gx|v|vmax|vstar)$/i.test(last)) all.push(head + " " + last.toUpperCase(), head + "-" + last.toUpperCase(), head + " " + last.toLowerCase());
  if (t.length > 1 && /[a-z]s$/.test(t[0]) && !t[0].includes("'")) all.push([t[0].slice(0, -1) + "'s", ...t.slice(1)].join(" "));
  return all;
}
function nameRuns(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j <= list.length; j++) { const r = list.slice(i, j); if (!r.every((w) => EXTRA.test(w.toLowerCase()))) out.push(r); }
  return out;
}
/* The words left over once the card's name is taken out. Null when the name isn't in the search. */
function leftover(all, name) {
  const n = words(name); if (!n.length) return null;
  for (let i = 0; i + n.length <= all.length; i++) if (n.every((w, k) => all[i + k] === w)) return [...all.slice(0, i), ...all.slice(i + n.length)];
  return null;
}
/* How well a card fits: null for no, otherwise higher is better. */
function fit(ask, all, name, set, number, total) {
  const rest = leftover(all, name); if (!rest) return null;
  if (ask.number && num(number) !== num(ask.number)) return null;
  const s = words(set), must = rest.filter((w) => !EXTRA.test(w)), sameTotal = !!ask.total && num(total) === ask.total;
  if (!must.every((w) => s.includes(w)) && !sameTotal) return null;
  const said = rest.filter((w) => s.includes(w)).length;
  return (sameTotal ? 1000 : 0) + (said ? said * 20 - s.filter((w) => !rest.includes(w)).length : 0);
}
let market = null; // the free market price, when the search fits one card
/* The market price can arrive after the report that needed it. */
function fillValue() {
  const box = $("table").querySelector("[data-novalue]"); if (!box || market?.id !== run) return;
  box.replaceChildren(el("b", { className: "big", textContent: market.text }), " ungraded, market price"); box.removeAttribute("data-novalue");
}
let pokeSets = null;
async function findPokemon(ask, runs, all) {
  const list = await getJSON("https://api.tcgdex.net/v2/en/cards?name=" + encodeURIComponent("eq:" + [...new Set(runs.flatMap(spellings))].join("|")));
  if (!list.length) return [];
  pokeSets ??= getJSON("https://api.tcgdex.net/v2/en/sets").catch((e) => { pokeSets = null; throw e; });
  const sets = new Map((await pokeSets).map((x) => [x.id, x]));
  const hits = list.filter((c) => !/^([A-Z]\d|P-)/.test(c.id)).map((c) => { const x = sets.get(c.id.slice(0, -String(c.localId).length - 1)); return { c, score: fit(ask, all, c.name, x?.name, c.localId, x?.cardCount?.official) }; }).filter((h) => h.score !== null);
  const top = Math.max(...hits.map((h) => h.score));
  const full = await Promise.all(hits.filter((h) => h.score === top).sort((x, y) => !!y.c.image - !!x.c.image).slice(0, 24).map((h) => getJSON("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(h.c.id)).catch(() => null)));
  return full.filter(Boolean).map((c) => ({ score: top, img: c.image && c.image + "/low.webp", name: c.name, sub: c.set.name + " #" + c.localId,
    price: Object.entries(c.pricing?.tcgplayer ?? {}).filter(([, v]) => v?.marketPrice > 0).map(([k, v]) => ({ k: k.replace(/-/g, " "), v: v.marketPrice })),
    href: "https://www.tcgplayer.com/search/pokemon/product?q=" + encodeURIComponent(c.name + " " + c.set.name) }));
}
async function findMagic(ask, runs, all) {
  const names = [...new Set(runs.map((r) => '!"' + r.join(" ").replace(/"/g, "") + '"'))];
  const r = await getJSON("https://api.scryfall.com/cards/search?unique=prints&order=released&q=" + encodeURIComponent("(" + names.join(" or ") + ") game:paper"));
  return r.data.map((c) => ({ score: fit(ask, all, c.name.split(" // ")[0], c.set_name, c.collector_number), img: (c.image_uris ?? c.card_faces?.[0]?.image_uris)?.normal, name: c.name, sub: c.set_name + " #" + c.collector_number,
    price: [["regular", c.prices.usd], ["foil", c.prices.usd_foil]].filter((p) => p[1] > 0).map(([k, v]) => ({ k, v: +v })), href: c.scryfall_uri }));
}
async function findYugioh(ask, runs, all) {
  const r = await getJSON("https://db.ygoprodeck.com/api/v7/cardinfo.php?name=" + encodeURIComponent([...new Set(runs.map((x) => x.join(" ")))].join("|")));
  return r.data.flatMap((c) => (c.card_sets ?? []).map((s) => ({ score: fit(ask, all, c.name, s.set_name, s.set_code), name: c.name, sub: s.set_name + " " + s.set_code + ", " + s.set_rarity,
    price: +s.set_price > 0 ? [{ k: "", v: +s.set_price }] : [], href: c.ygoprodeck_url })));
}
async function typedMatches(query) {
  const has = (r) => r.test(query), named = has(/pok[e\u00e9]mon/i) ? [findPokemon] : has(/\b(mtg|magic:? the gathering)\b|^magic | magic$/i) ? [findMagic] : has(/yu-?gi-?oh/i) ? [findYugioh] : null;
  if (!named && BRANDS.test(query)) return []; // a sports card: these lists only have game cards
  const ask = readQuery(query.replace(/pok[e\u00e9]mon|\bmtg\b|magic:? the gathering|yu-?gi-?oh!?/gi, " ").replace(named?.[0] === findMagic ? /^\s*magic | magic\s*$/gi : /$^/, " "));
  const look = async (a) => {
    const runs = nameRuns(a.list); if (!runs.length) return [];
    const got = (await Promise.all((named ?? [findPokemon, findMagic, findYugioh]).map((f) => f(a, runs, words(a.list.join(" "))).catch(() => [])))).flat().filter((c) => c.score !== null);
    const top = Math.max(...got.map((c) => c.score)); return got.filter((c) => c.score === top);
  };
  let got = await look(ask);
  if (!got.length && ask.soft) got = await look({ ...ask, list: [...ask.list, ask.number], number: "", soft: false }); // "Base Set 2": the number was part of a name
  return got;
}

async function gameMatches(query, card) {
  if (!card) return typedMatches(query);
  const g = String(card.sport_or_game ?? ""), name = String(card.player_or_character ?? "").trim(), number = String(card.card_number ?? "").trim(), set = String(card.set ?? "").trim();
  const jobs = /pok/i.test(g) ? [pokemon] : /magic|mtg|gathering/i.test(g) ? [magic] : /yu-?gi/i.test(g) ? [yugioh] : [];
  if (!name || !jobs.length) return [];
  return (await Promise.all(jobs.map((f) => f(name, number, set).catch(() => [])))).flat().filter((c) => c.price.length);
}

async function prices(id, query, card) {
  const found = await gameMatches(query, card), got = found.filter((c) => c.price.length);
  if (id !== run || !found.length) return;
  if (!got.length) return picture([found.find((c) => c.img)?.img], "Closest match found online. The picture may show a different version than the price.", 1);
  $("prices").replaceChildren(...got.slice(0, 12).map((c) => {
    const lo = Math.min(...c.price.map((p) => p.v)), hi = Math.max(...c.price.map((p) => p.v));
    const a = el("a", { href: c.href, target: "_blank", rel: "noopener" });
    if (c.img) a.append(el("img", { src: c.img, alt: "", loading: "lazy", onerror() { this.remove(); } }));
    a.append(el("b", { textContent: lo === hi ? usd(lo) : usd(lo) + " to " + usd(hi) }), c.name, el("span", { textContent: c.sub }));
    if (c.price.length > 1) a.append(el("span", { textContent: c.price.map((p) => p.k + " " + usd(p.v)).join(", ") }));
    return a;
  }));
  $("priceNote").textContent = "Market prices for ungraded cards. Condition and grade can change the value a lot." + (/\b(1st|first ed|shadowless|error|misprint|psa|bgs|cgc|sgc)\b/i.test(query) ? " These prices may not be for the version or grade you searched for." : "") + (got.length > 12 ? " Showing 12 of " + got.length + " matches. Add the set or card number to narrow it down." : "");
  $("priceSec").hidden = false;
  if (got.length === 1 && !card?.graded && !/\b(1st|first ed|shadowless|error|misprint|psa|bgs|bvg|cgc|sgc)\b/i.test(query + " " + (card?.notes ?? ""))) { const v = got[0].price.map((p) => p.v), lo = Math.min(...v), hi = Math.max(...v); market = { id, text: lo === hi ? usd(lo) : usd(lo) + " to " + usd(hi) }; fillValue(); }
  picture([got.find((c) => c.img)?.img], "Closest match found online. The picture may show a different version than the price.", 1);
}

/* ---------- Card report: everything found online, on one page ---------- */
const reports = new Map(); // this visit only, so going back doesn't search again
const money = (p) => (p >= 1000 || p % 1 === 0 ? "$" + Math.round(p).toLocaleString("en-US") : usd(p));
const ROWS = [["year", "Year"], ["released", "Made / released"], ["brand", "Brand"], ["set", "Set"], ["number", "Card number"], ["set_size", "Cards in set"], ["subject", "Player or character"], ["team", "Team or type"], ["kind", "Sport or game"], ["rookie", "Rookie / first card"], ["rarity", "Rarity"], ["print_run", "Print run"], ["graded_population", "Graded copies"], ["demand", "Demand"]];

async function report(id, query, card) {
  $("wait").replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  const { data } = await sb.auth.getSession(); session = data.session;
  if (id !== run) return;
  if (!session) return $("wait").replaceChildren(message("Log in or join free for this card's full report: past sales, prices by grade, versions and errors.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]));
  haveIt(id, query, card); loadCard(id, query, card); loadListings(id, query, card);
}

async function loadCard(id, query, card) {
  $("wait").replaceChildren(el("p", { className: "wait", textContent: "Searching the web for this card. This can take up to a minute." }));
  try { const d = await askReport("card", query, card); if (id === run) { $("wait").replaceChildren(); showReport(d); } }
  catch (e) { if (id === run) $("wait").replaceChildren(message(e.message, ["Try Again", () => loadCard(id, query, card)])); }
}

function row(label, ...value) { return el("div", { className: "row" }, el("dt", { textContent: label }), el("dd", {}, ...value)); }
/* The newest sale found for each common grade. */
function byGrade(d) {
  const got = ["PSA 10", "PSA 9", "PSA 8", "PSA 7"].map((g) => [g, d.prices.filter((p) => p.type === "sold" && p.grade.toUpperCase() === g).sort((x, y) => (x.date < y.date ? 1 : -1))[0]]).filter(([, p]) => p);
  return got.length ? [row("Latest sale by grade", ...got.map(([g, p], i) => (i ? ", " : "") + g + " " + money(p.price)))] : [];
}
function showReport(d) {
  const used = [], no = (i) => { if (!used.includes(i)) used.push(i); return used.indexOf(i) + 1; };
  const cite = (i) => { const n = no(i); return el("a", { className: "cite", href: d.sources[i].url, target: "_blank", rel: "noopener", title: d.sources[i].title, textContent: n, ariaLabel: "Source " + n + ": " + d.sources[i].title }); };
  const say1 = (f) => [f.v + " ", ...(f.s.length ? f.s.slice(0, 3).map(cite) : [el("span", { className: "unsure", textContent: "(not confirmed online)" })])];
  const sale = (p) => [el("b", { textContent: money(p.price) }), " " + [p.grade, p.date, p.where].filter(Boolean).join(", ") + " ", cite(p.s)];
  if (d.name) $("name").textContent = d.name;
  if (d.fits) $("sub").textContent = d.fits;
  picture(d.pictures, "Picture found online. It may not be your exact version.", 2);
  const rows = [
    row("Estimated value now", ...(d.value ? [el("b", { className: "big", textContent: d.value.low === d.value.high ? money(d.value.low) : money(d.value.low) + " to " + money(d.value.high) }), " " + d.value.grade + ", from " + d.value.from + (d.value.from === 1 ? " price found" : " prices found")] : ["Not enough " + ($("sub").textContent && d.prices.length ? "ungraded prices found. See prices by grade below" : "real prices found")])),
    ...byGrade(d),
    row("Highest sale found", ...(d.highest ? sale(d.highest) : ["None found"])), row("Lowest sale found", ...(d.lowest ? sale(d.lowest) : ["None found"])),
    row("For sale now", el("span", { id: "count" }, el("a", { href: "https://www.ebay.com/sch/i.html?_nkw=" + encodeURIComponent(asked), target: "_blank", rel: "noopener", textContent: "See how many on eBay" }))),
    row("Known errors", d.errors.length ? el("a", { href: "#errors", textContent: "See errors and variations below", onclick: (e) => { e.preventDefault(); document.getElementById("errors")?.scrollIntoView({ behavior: "smooth" }); } }) : "None found"),
    ...ROWS.filter(([k]) => d.facts[k]?.v).map(([k, label]) => row(label, ...say1(d.facts[k]))),
  ];
  $("table").replaceChildren(...rows); if (!d.value) { $("table").querySelector("dd").setAttribute("data-novalue", ""); fillValue(); } if (listed !== null) showCount();
  const out = [], add = (title, id, ...kids) => out.push(el("section", { id }, el("h3", { textContent: title }), ...kids));
  const bullets = (l) => el("ul", { className: "facts" }, ...l.map((f) => el("li", {}, ...say1(f))));
  if (d.photo.length && photo?.url.startsWith("data:")) add("What your photo shows", "", el("ul", { className: "facts" }, ...d.photo.map((t) => el("li", { textContent: t }))));
  if (d.errors.length) add("Errors and variations to look for", "errors", bullets(d.errors));
  const chart = (title, list) => { if (list.length) add(title, "", el("div", { className: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ...["Price", "Grade", "Date", "Where", "Source"].map((t) => el("th", { textContent: t })))),
    el("tbody", {}, ...list.map((p) => el("tr", {}, el("td", {}, el("b", { textContent: money(p.price) })), el("td", { textContent: p.grade }), el("td", { textContent: p.date || "Not given" }), el("td", { textContent: p.where }), el("td", {}, cite(p.s)))))))); };
  const newest = (x, y) => (x.date < y.date ? 1 : -1), by = (t) => d.prices.filter((p) => p.type === t).sort(newest);
  chart("Past sales", by("sold")); chart("Price guides", by("guide")); chart("Asking prices found online", by("asking"));
  if (d.versions.length) add("Versions of this card", "", bullets(d.versions));
  if (d.condition.length) add("Condition and grading", "", bullets(d.condition));
  if (d.fakes.length) add("Spotting fakes", "", bullets(d.fakes));
  if (d.story.length) add("Worth knowing", "", bullets(d.story));
  if (used.length) out.push(el("details", { className: "sources" }, el("summary", { textContent: "Sources (" + used.length + ")" }), el("ol", {}, ...used.map((i) => el("li", {}, el("a", { href: d.sources[i].url, target: "_blank", rel: "noopener", textContent: d.sources[i].title }))))));
  $("more").replaceChildren(...out);
  $("reportNote").textContent = (d.live ? "" : "Live web search isn't available right now, so prices are missing and facts are from the AI's own knowledge. ") + "Sorted by AI from web pages, so it can contain mistakes. Numbers link to the page each fact came from. Checked " + day(d.made) + ".";
  $("reportNote").hidden = false;
}

/* Price pages name a different version in brackets before the number, like "Ken Griffey Jr [Art Card] #1".
   Its prices are left out unless that version was searched for. */
function otherVersion(title, about) {
  const m = String(title ?? "").match(/\[([^\]]+)\]\s*#/); if (!m) return false;
  const said = words(about); return !words(m[1]).every((w) => said.includes(w));
}
function dropOthers(d, about) {
  const keep = (d.prices ?? []).filter((p) => !otherVersion(d.sources?.[p.s]?.title, about)); if (keep.length === (d.prices ?? []).length) return;
  d.prices = keep; d.value = null;
  const sold = keep.filter((p) => p.type === "sold" && p.price > 0).sort((x, y) => y.price - x.price);
  d.highest = sold[0] ?? null; d.lowest = sold.at(-1) ?? null;
}
async function fetchReport(ask) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error("Please log in again.");
  let res;
  try {
    res = await fetch(SB_URL + "/functions/v1/card-report", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + data.session.access_token },
      body: JSON.stringify(ask),
    });
  } catch { throw new Error("We couldn't reach the report service. Check your connection and try again."); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "The report service had a problem.");
  if (ask.part === "card") dropOthers(body, [ask.query, ask.card?.notes, ask.card?.set].join(" "));
  if (ask.part === "card") body.value ??= estimate(body, ask.card?.graded);
  return body;
}

function askReport(part, query, card) {
  const image = part === "card" && photo?.url?.startsWith("data:image/jpeg") ? photo.url.split(",")[1] : undefined;
  const key = JSON.stringify([part, query, card, image?.length, image?.slice(-64)]);
  if (!reports.has(key)) {
    const job = fetchReport({ part, query, card, image });
    reports.set(key, job); job.catch(() => reports.delete(key));
  }
  return reports.get(key);
}

let listed = null; // how many are on eBay now, when eBay is connected
function showCount() { const c = document.getElementById("count"); if (c) c.replaceChildren(el("b", { textContent: listed.toLocaleString("en-US") }), " on eBay. ", el("a", { href: "https://www.ebay.com/sch/i.html?_nkw=" + encodeURIComponent(asked), target: "_blank", rel: "noopener", textContent: "See them" })); }
async function loadListings(id, query, card) {
  listed = null;
  let d; try { d = await askReport("listings", query, card); } catch { return; } // the eBay links still work
  if (id !== run || d.off) return;
  listed = d.total ?? 0; showCount(); if (!d.items.length) return;
  picture([d.items[0].img], "Picture from an eBay listing. Your version may differ.", 1);
  $("live").replaceChildren(...d.items.map((c) => {
    const a = el("a", { href: c.url, target: "_blank", rel: "noopener" });
    if (c.img.startsWith("https://")) a.append(el("img", { src: c.img, alt: "", loading: "lazy", onerror() { this.remove(); } }));
    const price = c.currency === "USD" ? usd(c.price) : c.price + " " + c.currency;
    a.append(el("b", { textContent: price }), c.title, el("span", { textContent: [c.auction ? "Auction" : "Buy now", c.condition].filter(Boolean).join(", ") }));
    return a;
  }));
  $("liveSec").hidden = false;
}

/* ---------- My Cards ---------- */
const BUCKET = "collection-photos";
const cardLine = (c) => [c?.year, c?.brand, c?.set && c.set !== c.brand && c.set, c?.card_number && "#" + String(c.card_number).replace(/^#/, ""), c?.graded].filter(Boolean).join(" ");
const range = (lo, hi) => (+lo === +hi ? usd(+hi) : (usd(+lo) ?? "$0") + " to " + usd(+hi));
const day = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const localDate = (d) => { const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const entered = (i) => i.entered_on ?? localDate(i.created_at);

let cards = null, loading = null; // every card this member has saved
let limit = 40;                   // how many rows are on the page
const pics = new Map();           // photo path -> { url, at }
const notes = new Map();          // card id -> what is happening with it now

function ensureCards() {
  const who = session?.user?.id;
  return loading ??= (async () => {
    const all = [];
    for (;;) { // the database hands out at most 1,000 rows at a time
      const { data, error } = await sb.from("collection_items").select("*, collection_values(low, high, checked_at)").order("created_at", { ascending: false }).order("id").range(all.length, all.length + 999);
      if (error) throw error;
      all.push(...data); if (data.length < 1000) break;
    }
    if (who === session?.user?.id) cards = all;
  })().catch((e) => { loading = null; throw e; });
}

async function signPics(paths) {
  const need = [...new Set(paths)].filter((p) => p && !(pics.get(p)?.at > Date.now() - 3000000)); // links last an hour
  if (!need.length) return;
  const { data } = await sb.storage.from(BUCKET).createSignedUrls(need, 3600);
  for (const d of data ?? []) if (d.signedUrl) pics.set(d.path, { url: d.signedUrl, at: Date.now() });
}

/* Real cards with today's prices, for people who haven't joined. A card that can't be loaded is left out. */
let examples = null;
async function showExamples() {
  const poke = async (id, query) => { const c = await getJSON("https://api.tcgdex.net/v2/en/cards/" + id); return { query, name: c.name, set: c.set.name, img: c.image && c.image + "/low.webp", price: Object.values(c.pricing?.tcgplayer ?? {}).find((v) => v?.marketPrice > 0)?.marketPrice }; };
  const mtg = async (path, query) => { const c = await getJSON("https://api.scryfall.com/cards/" + path); return { query, name: c.name, set: c.set_name, img: c.image_uris?.normal, price: +c.prices.usd }; };
  examples ??= Promise.all([poke("base1-4", "charizard base set"), mtg("2ed/233", "black lotus unlimited"), poke("base1-58", "pikachu 58/102")].map((p) => p.catch(() => null))).then((l) => l.filter((c) => c?.img && c.price > 0));
  const list = await examples; if (!list.length) { examples = null; return; }
  $("showCards").replaceChildren(...list.map((c) => el("button", { type: "button", onclick: () => { snap = null; openReport(c.query, null); } }, el("img", { src: c.img, alt: c.name + " card", referrerPolicy: "no-referrer" }), el("b", { textContent: money(c.price) }), el("div", { textContent: c.name }), el("span", { textContent: c.set }))));
  $("showSec").hidden = false;
}
async function showHome(id) {
  const { data } = await sb.auth.getSession(); session = data.session;
  if (id !== run) return;
  $("top").hidden = false; $("landing").hidden = !!session; $("mine").hidden = !session;
  if (!session) return showExamples();
  if (!cards) {
    $("mineList").replaceChildren(el("p", { className: "wait", textContent: "Loading your cards…" }));
    try { await ensureCards(); }
    catch (e) { console.error(e); if (id === run) $("mineList").replaceChildren(message("We couldn't load your cards.", ["Try Again", () => showHome(id)])); return; }
    if (id !== run) return;
  }
  drawList(); resumeReads();
}

/* What each filter looks at, and the ways to sort. Cards with no value always go last. */
const GET = { place: (i) => i.location, game: (i) => i.card?.sport_or_game, setPick: (i) => i.card?.set };
const byName = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }), worth = (dir) => (a, b) => (a.value_high === null) - (b.value_high === null) || dir * (a.value_high - b.value_high) || byName(a, b);
const SORTS = { name: byName, high: worth(-1), low: worth(1), year: (a, b) => String(a.card?.year ?? "9999").localeCompare(String(b.card?.year ?? "9999")) || byName(a, b) };

let onlyFlagged = false;
function drawList() {
  if (!cards || $("mine").hidden) return;
  const flagged = cards.filter((i) => i.card?.check && !i.card.unread).length; if (!flagged) onlyFlagged = false;
  $("flagBox").replaceChildren(...(flagged ? [el("p", { className: "flag", textContent: flagged + (flagged === 1 ? " card needs" : " cards need") + " a double-check" }), el("button", { className: "btn", textContent: onlyFlagged ? "Show All My Cards" : flagged === 1 ? "Show It" : "Show Them", onclick: () => { onlyFlagged = !onlyFlagged; limit = 40; drawList(); } })] : []));
  const opt = (value, textContent) => el("option", { value, textContent });
  const fill = (id, all, get, none) => {
    const seen = new Map(); let blank = 0; for (const i of cards) { const v = get(i); if (v) seen.set(v, (seen.get(v) ?? 0) + 1); else blank++; }
    const was = $(id).value;
    $(id).replaceChildren(opt("", all), ...[...seen].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([p, n]) => opt("at:" + p, p + " (" + n + ")")), ...(blank && seen.size ? [opt("none", none + " (" + blank + ")")] : []));
    $(id).value = was; if ($(id).selectedIndex < 0) $(id).value = "";
    return seen;
  };
  const places = fill("place", "All locations", GET.place, "No location set"); fill("game", "All sports and games", GET.game, "Not set"); fill("setPick", "All sets", GET.setPick, "Not set");
  $("places").replaceChildren(...[...places.keys()].map((p) => opt(p, "")));

  const words = $("q").value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = cards.filter((i) => {
    if (onlyFlagged && (!i.card?.check || i.card.unread)) return false;
    for (const [id, get] of Object.entries(GET)) { const at = $(id).value, v = get(i); if (at && (at === "none" ? v : "at:" + v !== at)) return false; }
    const c = i.card ?? {}, text = [i.title, cardLine(c), c.sport_or_game, c.notes, i.condition, i.description, i.location].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const v = found.filter((i) => i.value_high !== null), sum = (k) => v.reduce((n, i) => n + +i[k] * (i.quantity ?? 1), 0), copies = found.reduce((n, i) => n + (i.quantity ?? 1), 0);
  const order = SORTS[$("sort").value]; if (order) found.sort(order);
  $("mineTotal").replaceChildren(...(v.length ? ["Estimated value: ", el("b", { textContent: range(sum("value_low"), sum("value_high")) })] : []));
  $("mineNote").textContent = !cards.length ? "" : found.length + (found.length === 1 ? " card" : " cards") + (copies > found.length ? ", " + copies + " counting copies" : "") + (v.length && v.length < found.length ? ". " + (found.length - v.length) + " with no value yet" : "");
  $("find").hidden = $("saveSheet").hidden = !cards.length; $("rePlace").hidden = !$("place").value.startsWith("at:");

  const list = found.slice(0, limit), typed = $("q").value.trim();
  $("mineList").replaceChildren(...list.map(cardRow));
  if (!cards.length) $("mineList").append(el("p", { textContent: "No cards yet. Choose Add a Card to take a photo of your first one." }));
  else if (!found.length) $("mineList").append(el("p", { textContent: "None of your cards match." }));
  $("mineMore").replaceChildren(...(found.length > limit ? [el("button", { className: "btn", textContent: "Show More", onclick: () => { limit += 40; drawList(); } })] : []),
    ...(typed ? [el("button", { className: "text", textContent: "Look up \"" + typed + "\" on the web", onclick: () => openReport(typed, null) })] : []));
  signPics(list.map((i) => i.photo_path)).then(() => {
    for (const im of document.querySelectorAll("#mineList img[data-path]")) { const p = pics.get(im.dataset.path); if (p && im.src !== p.url) im.src = p.url; }
  });
}

function cardRow(item) {
  const act = (t, fn) => el("button", { className: "text", textContent: t, onclick: fn });
  let thumb = el("div", { className: "blank" });
  if (item.photo_path || item.back_path) {
    const im = el("img", { alt: "", loading: "lazy" }); if (item.photo_path) { im.dataset.path = item.photo_path; const p = pics.get(item.photo_path); if (p) im.src = p.url; }
    thumb = el("button", { className: "thumb", ariaLabel: "See photos of " + item.title, onclick: () => showPhotos(item) }, im);
  }
  const old = [...(item.collection_values ?? [])].sort((a, b) => (a.checked_at < b.checked_at ? -1 : 1));
  const busy = notes.get(item.id);
  return el("div", { className: "item" }, thumb, el("div", {},
    ...(item.card?.unread ? [el("p", { className: "wait", textContent: "Saved. The details are still being filled in. If you close this page, that carries on the next time you open My Cards." })] : item.card?.check ? [el("p", { className: "flag", textContent: flagText(item) })] : []),
    el("h3", { textContent: item.title }), el("p", { textContent: cardLine(item.card) }),
    el("p", { className: "place" }, item.location ? "Location: " : "No location set", el("b", { textContent: item.location ?? "" })),
    ...((item.quantity ?? 1) > 1 || item.condition ? [el("p", { textContent: [(item.quantity ?? 1) > 1 && "Quantity: " + item.quantity, item.condition && "Condition: " + item.condition].filter(Boolean).join(". ") })] : []),
    ...(item.description ? [el("p", { className: "desc", textContent: item.description })] : []),
    ...(item.value_high !== null ? [el("p", { className: "worth", textContent: "Worth about " + range(item.value_low, item.value_high) + ((item.quantity ?? 1) > 1 ? " each" : "") }), el("p", { textContent: "Value checked " + day(item.valued_at) + (old.length > 1 ? ". First value: " + range(old[0].low, old[0].high) + " on " + day(old[0].checked_at) : "") })] : []),
    el("p", { textContent: "Entered " + day(entered(item) + "T12:00:00") + (item.status === "sale" ? ". Listed for sale at " + usd(+item.asking_price) : item.status === "trade" ? ". Listed for trade" : "") }),
    ...(busy ? [el("p", { className: "wait", textContent: busy.text })] : []),
    el("div", { className: "acts" }, act("Edit", () => openPage("edit", { item: item.id })), ...(item.card?.check && item.title !== UNNAMED ? [act("Looks Right", () => clearFlag(item))] : []),
      ...(busy?.working || item.title === UNNAMED ? [] : [act(item.value_high !== null ? "Update Value" : "Get Value", () => checkValue(item, true))]),
      act("Full Report", async () => { await signPics([item.photo_path]); openReport(item.search, item.card, pics.get(item.photo_path)?.url, true); }),
      el("details", { className: "moreacts" }, el("summary", { className: "text", textContent: "More" }), act("Sell", () => openList(item, drawList)), act("Mark as Sold", () => openSold(item)), act("Delete", () => removeCard(item))))));
}

async function showPhotos(item) {
  $("photoT").textContent = item.title; $("photoBox").replaceChildren(el("p", { className: "wait", textContent: "Loading…" })); $("photoDlg").showModal();
  await signPics([item.photo_path, item.back_path]);
  const sides = [["Front", item.photo_path], ["Back", item.back_path]].filter(([, p]) => pics.has(p));
  $("photoBox").replaceChildren(...(sides.length ? sides.map(([t, p]) => el("figure", {}, el("img", { src: pics.get(p).url, alt: t + " of the card" }), el("figcaption", { textContent: t }))) : [el("p", { textContent: "The photos couldn't be loaded. Please try again." })]));
}
$("photoClose").onclick = () => $("photoDlg").close();

async function removeCard(item) {
  if (!confirm("Delete " + item.title + " from your inventory? Its photos and value history will be deleted too. This can't be undone.")) return;
  if (!(await deleteCard(item))) { notes.set(item.id, { text: "We couldn't delete this card. Please try again." }); drawList(); }
}
async function deleteCard(item) {
  const { error } = await sb.from("collection_items").delete().eq("id", item.id);
  if (error) { console.error(error); return false; }
  const paths = [item.photo_path, item.back_path].filter(Boolean);
  if (paths.length) sb.storage.from(BUCKET).remove(paths);
  cards = cards?.filter((i) => i.id !== item.id) ?? null; drawList(); return true;
}
/* The red flag: the photo couldn't be read well, so the member should look the card over. */
const flagText = (item) => (item.title === UNNAMED ? "Please double-check this card. We couldn't read the photo. A sleeve or glare can cause that. Choose Edit to type in what it is." : "Please double-check this card. The photo was hard to read, so some details may be wrong or missing.");
async function clearFlag(item) {
  const card = { ...item.card }; delete card.check;
  const { error } = await sb.from("collection_items").update({ card }).eq("id", item.id);
  if (error) { console.error(error); notes.set(item.id, { text: "We couldn't save that. Please try again." }); } else item.card = card;
  drawList();
}

/* The free price lists, only for an ordinary printing of an ungraded game card that fits exactly one entry. */
async function freeValue(item) {
  const c = item.card ?? {}, set = String(c.set ?? "").trim().toLowerCase();
  if (!c.card_number || c.graded || /1st|first ed|shadowless|error|misprint|miscut|signed|autograph|stamp/i.test([c.notes, c.set].join(" "))) return null;
  let got = await gameMatches(item.search, c);
  const exact = got.filter((g) => set && g.sub.toLowerCase().startsWith(set + " #")); if (exact.length) got = exact; // "Base Set" is not "Base Set 2"
  if (got.length !== 1) return null;
  const p = got[0].price.map((x) => x.v); return { low: Math.min(...p), high: Math.max(...p) };
}
/* The report service sends the prices it found, not a value. The value is worked out here from prices for the same version and grade:
   recent sales first, asking prices only when nothing has sold. */
const gradeKey = (g) => { const s = String(g ?? "").toUpperCase(), m = s.match(/\b(PSA|BGS|BVG|SGC|CGC|TAG)\b\D*(\d+(?:\.5)?)/); return m ? m[1] + " " + m[2] : /^\s*(UNGRADED|RAW|NONE|N\/A)?\s*$/.test(s) ? "UNGRADED" : s.trim(); };
const alike = (d, grade) => (d?.prices ?? []).filter((p) => p.price > 0 && p.same !== false && gradeKey(p.grade) === gradeKey(grade));
function estimate(d, grade) {
  const all = alike(d, grade), sold = all.filter((p) => p.type === "sold").sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 12), use = sold.length ? sold : all;
  if (!sold.length && use.length < 2) return null;
  const p = use.map((x) => x.price).sort((x, y) => x - y), cut = p.length >= 4 ? Math.floor(p.length / 4) : 0; // leaves out the odd very cheap or very dear one
  const low = p[cut], high = p[p.length - 1 - cut];
  if (high > low * 5) return null; // too far apart to be one value
  return { low, high, from: use.length, grade: (gradeKey(grade) === "UNGRADED" ? "ungraded" : grade) + (sold.length ? "" : ", asking prices") };
}
/* When there is no single value, say what was found. */
function spread(d, grade) {
  const all = alike(d, grade), p = all.map((x) => x.price), what = gradeKey(grade) === "UNGRADED" ? "ungraded" : grade;
  if (!p.length) return d?.prices?.length ? "No " + what + " prices found. Full Report has prices for other grades or versions." : "No value found online for this card.";
  if (p.length === 1) return "Not enough for a value yet. The one " + what + " price found was " + money(p[0]) + (all[0].type === "sold" ? "." : ", which someone is asking for it.");
  return "The prices found were too far apart to give one value. For " + what + " cards they ran from " + money(Math.min(...p)) + " to " + money(Math.max(...p)) + ". Different printings may be mixed together, so see Full Report.";
}
/* Looks for a value online. A card without one is still saved and works the same. */
async function checkValue(item, fresh, freeOnly) { // freeOnly: just the free price lists, so saving a card never uses up a web lookup
  const tell = (text, working) => { if (text) notes.set(item.id, { text, working }); else notes.delete(item.id); drawList(); };
  tell(freeOnly ? "Checking the free price lists." : "Looking for a value online. This can take up to a minute.", true);
  const about = item.search;
  let v = null, d = null;
  try {
    v = await freeValue(item);
    if (!v && freeOnly) return item.search === about ? tell(item.value_high !== null ? "You changed this card, so its value may be out of date. Choose Update Value to check again." : "") : undefined;
    if (!v) { d = await fetchReport({ part: "card", fresh: !!(fresh && item.valued_at), query: item.search, card: item.card }); v = d.value; }
  } catch (e) { return tell(freeOnly ? "" : "No value yet. " + e.message); }
  if (item.search !== about) return; // edited meanwhile: a newer check is running
  if (!v?.high) return tell(spread(d, item.card?.graded));
  const change = { value_low: v.low, value_high: v.high, valued_at: new Date().toISOString() };
  const { error } = await sb.from("collection_items").update(change).eq("id", item.id);
  if (error) { console.error(error); return tell("We found a value but couldn't save it. Please try again."); }
  Object.assign(item, change); (item.collection_values ??= []).push({ low: v.low, high: v.high, checked_at: change.valued_at });
  tell("");
}

$("find").onsubmit = (e) => { e.preventDefault(); $("q").blur(); };
$("q").oninput = $("place").onchange = $("game").onchange = $("setPick").onchange = $("sort").onchange = () => { limit = 40; drawList(); };

/* ---------- Add or edit a card ---------- */
const FIELDS = { fName: "player_or_character", fYear: "year", fBrand: "brand", fSet: "set", fNumber: "card_number", fSport: "sport_or_game", fGrade: "graded", fNotes: "notes" };
/* A whole set or an unopened box is saved like a card. What it is goes in its title, so it shows everywhere: inventory, Market, offers and sold cards. */
const KINDS = { set: "Complete set", sealedset: "Complete set, never opened", sealed: "Unopened box or pack", lot: "Group of cards" };
const kindOf = (c) => Object.keys(KINDS).find((k) => KINDS[k] === c?.kind) ?? "";
const fullName = (name, kind, count) => (kind ? name + " (" + kind + (count ? ", " + count + (+count === 1 ? " card" : " cards") : "") + ")" : name);
function drawKind() {
  const k = $("fKind").value;
  $("nameText").textContent = { "": "Player or character", set: "Name of the set", sealedset: "Name of the set", sealed: "Name of the box or pack", lot: "Name of the group" }[k];
  $("fName").placeholder = { "": "", set: "For example, 1990 Fleer Baseball", sealedset: "For example, 1990 Fleer Baseball", sealed: "For example, 1990 Fleer Baseball wax box", lot: "For example, 200 Lakers cards" }[k];
  $("numberRow").hidden = $("gradeRow").hidden = !!k;
  $("countRow").hidden = !k; $("condRow").hidden = k.startsWith("sealed"); drawFoot();
  if (ed) drawSides();
}
$("fKind").onchange = () => { drawKind(); $("dupBox").replaceChildren(); };
let ed = null;        // { item, front, back, auto }  a side is { canvas, url }, { path, url } or null
let lastPlace = "";   // the next card usually goes in the same place

async function showEditor(id, itemId, preset) {
  const { data } = await sb.auth.getSession(); session = data.session;
  if (id !== run) return;
  $("editor").hidden = false; $("edForm").hidden = true; $("edTitle").textContent = itemId ? "Edit card" : "Add a card";
  const say = (...m) => $("edSaved").replaceChildren(...(m.length ? [message(...m)] : []));
  if (!session) return say("Log in or join free to save your cards.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]);
  say();
  let item = null;
  if (itemId) {
    say("Loading…");
    try { await ensureCards(); } catch { if (id === run) say("We couldn't load this card.", ["Try Again", () => showEditor(id, itemId)]); return; }
    if (id !== run) return;
    item = cards?.find((i) => i.id === itemId); if (!item) return say("That card isn't in your inventory any more.", ["View My Cards", () => openPage("")]);
    await signPics([item.photo_path, item.back_path]); if (id !== run) return;
    say();
  } else ensureCards().then(() => { if (cards) $("places").replaceChildren(...[...new Set(cards.map((i) => i.location).filter(Boolean))].map((value) => el("option", { value }))); }).catch(() => {});
  const side = (p) => (p ? { path: p, url: pics.get(p)?.url } : null), c = item?.card ?? preset ?? {};
  leaveCard();
  ed = { item, front: side(item?.photo_path), back: side(item?.back_path), auto: {}, isNew: !item, who: session.user.id };
  for (const [f, k] of Object.entries(FIELDS)) $(f).value = c[k] ?? "";
  if (item) $("fName").value = kindOf(c) ? c.player_or_character ?? item.title : item.title;
  $("fKind").value = kindOf(c); $("fCount").value = c.cards_in ?? "";
  $("fDesc").value = item?.description ?? ""; $("fPlace").value = item ? item.location ?? "" : lastPlace;
  $("fDate").value = item ? entered(item) : localDate(Date.now());
  $("fQty").value = item?.quantity ?? 1; $("fPaid").value = item?.paid ?? ""; $("fCond").value = item?.condition ?? "";
  $("readMsg").textContent = $("edMsg").textContent = ""; $("lensNote").textContent = "";
  if (!item && addPhoto) ed.front = addPhoto; addPhoto = null;
  drawKind(); $("edForm").hidden = false; if (ed.isNew && ed.front) autoSave(ed);
}

function drawSides() {
  for (const side of ["front", "back"]) {
    const p = ed[side];
    $(side + "Pic").replaceChildren(p?.url ? el("img", { src: p.url, alt: side === "front" ? "Front of the card" : "Back of the card" }) : el("span", { textContent: p ? "Photo saved" : "No photo" }));
    $(side + "Remove").hidden = !p;
  }
  const fresh = !!(ed.front?.canvas || ed.back?.canvas) && !$("fKind").value; // the reader only knows single cards
  $("read").hidden = $("readNote").hidden = $("lens").hidden = !fresh; $("fName").required = !(ed.isNew && (ed.front || ed.back)); // a photo is enough to save a new card
}

for (const side of ["front", "back"]) {
  for (const how of ["Cam", "Gal"]) {
    const input = $(side + how);
    $(side + how + "Btn").onclick = () => input.click();
    input.onchange = async () => {
      const f = input.files[0]; input.value = ""; if (!f) return;
      const mine = ed;
      try { const p = await shrink(f); if (mine === ed) { ed[side] = p; ed.read = false; $("readMsg").textContent = ""; drawSides(); if (ed.isNew) autoSave(ed); if (ed.front?.canvas && ed.back?.canvas && !$("fKind").value) readNow(); } else latePhoto(mine, side, p); }
      catch { $("readMsg").textContent = "That file couldn't be opened as a picture. Try a JPG or PNG photo."; }
    };
  }
  $(side + "Remove").onclick = () => { ed[side] = null; drawSides(); if (ed.isNew && ed.item) autoSave(ed); };
}
$("lens").onclick = () => lens((ed.front?.canvas ? ed.front : ed.back).canvas, $("lensNote"));

/* Starts by itself once both photos are in. The button is for one side alone, or to try again. */
async function readNow() {
  if ($("read").disabled) return; // the read under way starts again if a photo changed
  const mine = ed, { front, back } = ed, changed = () => mine === ed && (ed.front !== front || ed.back !== back), tell = (t) => { if (mine === ed) $("readMsg").textContent = t; };
  $("read").disabled = true; mine.read = true; tell("Reading your card…");
  try {
    const c = await readCard(front?.canvas, back?.canvas); mine.looked = true; if (mine !== ed) return addLate(mine, c); if (changed() || $("fKind").value) return;
    let kept = 0, got = 0;
    for (const [f, k] of Object.entries(FIELDS)) {
      const v = String(c[k] ?? "").trim(), now = $(f).value.trim(); if (!v) continue;
      if (now && now !== ed.auto[f]) { if (now !== v) kept++; continue; } // never writes over what was typed in
      $(f).value = v; ed.auto[f] = $(f).value.trim(); got++;
    }
    if (mine.isNew) { mine.unsure = String(c.confidence ?? "").toLowerCase() !== "high"; autoSave(mine); }
    if (got && mine.isNew) findDup().then((d) => { if (d && mine === ed && !mine.okDup && !$("edForm").hidden) showDup(d); });
    tell(!got && !kept ? (mine.isNew ? "Your card is saved and flagged, but we couldn't read it. " : "We couldn't make out this card. ") + "A sleeve or glare can cause that. Type the details in, or try another photo."
      : (String(c.confidence ?? "").toLowerCase() === "high" ? "Details filled in. Please check them." : "Details filled in, but we're not fully sure about this one, so it's flagged. Please check them.") + (kept ? " What you had already typed was kept." : ""));
  } catch (e) { tell(e.message); if (!e.stop) { mine.looked = true; if (mine !== ed) addLate(mine, {}); } if (mine === ed && mine.isNew && !mine.gone) { mine.unsure = true; autoSave(mine); } }
  finally {
    $("read").disabled = false;
    if ((mine !== ed || changed()) && ed?.front?.canvas && ed.back?.canvas) readNow(); else if (changed()) tell("");
  }
}
$("read").onclick = readNow;

/* ---------- Every photo is saved as soon as it is taken. Its details are added to the same card afterwards. ---------- */
const UNNAMED = "Unnamed card";
const sameDetails = (a, b) => ["kind", "cards_in", ...Object.values(FIELDS)].every((k) => String(a?.[k] ?? "") === String(b?.[k] ?? ""));
async function storeCard(item, row, front, back, who) { // a side is { path }, or { blob } or { canvas } when it isn't uploaded yet, or null
  if (session?.user?.id !== who) throw new Error("Not logged in as the same member");
  const added = [], before = item && [item.photo_path, item.back_path];
  try {
    for (const [col, p] of [["photo_path", front], ["back_path", back]]) {
      if (!p || p.path) { row[col] = p?.path ?? null; continue; }
      const name = who + "/" + crypto.randomUUID() + ".jpg", up = await sb.storage.from(BUCKET).upload(name, p.blob ?? await keepJpeg(p.canvas), { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      added.push([p, name]); row[col] = name;
    }
    if (item && sameDetails(item.card, row.card)) row.search = item.search; // only the location, description or photos changed
    const t = sb.from("collection_items"), { data: saved, error } = await (item ? t.update(row).eq("id", item.id) : t.insert(row)).select().single();
    if (error) throw error;
    for (const [p, name] of added) p.path = name;
    if (item) {
      const gone = before.filter((p) => p && p !== saved.photo_path && p !== saved.back_path); if (gone.length) sb.storage.from(BUCKET).remove(gone);
      Object.assign(item, saved);
    } else {
      await ensureCards().catch(() => {});
      const there = cards?.find((i) => i.id === saved.id); item = there ?? saved; if (cards && !there) cards.unshift(item);
    }
    if (!$("mine").hidden) drawList();
    return item;
  } catch (err) { if (added.length) sb.storage.from(BUCKET).remove(added.map(([, name]) => name)); throw err; }
}
function formRow(item) {
  const val = (f) => $(f).value.trim(), card = { ...(item?.card ?? {}) };
  for (const [f, k] of Object.entries(FIELDS)) { if (val(f)) card[k] = val(f); else delete card[k]; }
  const kind = $("fKind").value;
  delete card.kind; delete card.cards_in;
  if (kind) { card.kind = KINDS[kind]; if ($("fCount").value) card.cards_in = +$("fCount").value; delete card.card_number; delete card.graded; }
  if (ed.isNew ? !kind && (ed.unsure || !val("fName")) : !val("fName")) card.check = true; else delete card.check; // the red flag
  if (!kind && !val("fName") && (ed.isNew ? !ed.looked : item?.card?.unread)) card.unread = true; else delete card.unread; // its photo still has to be read
  return { title: fullName(val("fName") || UNNAMED, card.kind, card.cards_in), search: searchFor(card) || UNNAMED, card, description: val("fDesc") || null, location: val("fPlace") || null, entered_on: $("fDate").value || localDate(Date.now()), quantity: Math.max(1, Math.floor(+$("fQty").value) || 1), paid: $("fPaid").value === "" ? null : +$("fPaid").value, condition: kind.startsWith("sealed") ? null : $("fCond").value || null };
}
function drawFoot() {
  const kept = ed?.isNew && (ed.item || ed.waiting || ed.failed);
  $("edSave").textContent = kept ? "Done" : $("fKind").value ? "Save" : "Save Card"; $("edCancel").textContent = kept ? "Delete This Card" : "Cancel";
}
const unsaved = new Set(); // new cards whose latest photo or change hasn't reached My Cards yet
function autoSave(mine) {
  if (mine === ed) mine.row = formRow(mine.item);
  mine.waiting = (mine.waiting ?? 0) + 1; unsaved.add(mine);
  if (mine === ed) { $("edMsg").className = ""; $("edMsg").textContent = "Saving…"; drawFoot(); }
  return mine.queue = (mine.queue ?? Promise.resolve()).then(async () => {
    try {
      if (mine.gone) return;
      const old = mine.item?.card, row = { ...mine.row };
      mine.item = await storeCard(mine.item, row, mine.front, mine.back, mine.who); mine.failed = false;
      if (mine.item.title !== UNNAMED && !sameDetails(old, mine.item.card)) checkValue(mine.item, true, true);
    } catch (err) {
      console.error(err); mine.failed = true;
      if (session && session.user.id !== mine.who) mine.gone = true;
    } finally {
      mine.waiting--; if (mine.gone || (!mine.failed && !mine.waiting)) unsaved.delete(mine);
      if (mine.failed && !mine.gone) setTimeout(() => { if (mine.failed && !mine.waiting && !mine.gone) autoSave(mine); }, 8000);
      if (mine === ed && !mine.waiting) {
        drawFoot(); $("edMsg").className = mine.failed ? "bad" : "";
        $("edMsg").textContent = mine.failed ? "Not saved yet, because we couldn't connect. Keep this page open and we'll keep trying." : mine.gone ? "" : "Saved in My Cards. Anything you change here saves by itself.";
      }
    }
  });
}
$("edForm").addEventListener("change", (e) => { if (e.target.type !== "file" && ed?.isNew && (ed.item || ed.waiting || ed.failed)) { if (FIELDS[e.target.id] && $("fName").value.trim()) ed.unsure = false; autoSave(ed); } });
/* Details that arrive after the member has moved on to the next card. */
function addLate(mine, c) {
  if (mine.gone || !mine.isNew) return; mine.looked = true;
  const card = { ...(mine.row?.card ?? {}) }; if (card.kind) return; delete card.unread;
  for (const k of Object.values(FIELDS)) { const v = String(c[k] ?? "").trim(); if (v && !card[k]) card[k] = v; }
  if (!card.player_or_character || String(c.confidence ?? "").toLowerCase() !== "high") card.check = true; else delete card.check;
  mine.row = { ...mine.row, card, title: card.player_or_character || UNNAMED, search: searchFor(card) || UNNAMED }; autoSave(mine);
}
/* Leaving the form: keeps anything just typed, then lets late details go to the card instead of the form. */
function leaveCard() {
  const mine = ed; if (!mine) return;
  if (mine.isNew && !mine.gone && (mine.item || mine.waiting || mine.failed) && JSON.stringify(formRow(mine.item)) !== JSON.stringify(mine.row)) autoSave(mine);
  ed = null; lateRead(mine);
}
async function lateRead(mine) { // a card left with only one photo is still read
  const shots = [mine.front?.canvas, mine.back?.canvas].filter(Boolean);
  if (!mine.isNew || mine.read || mine.gone || !shots.length || mine.row?.card.player_or_character || mine.row?.card.kind) return;
  mine.read = true; late.add(mine);
  try { addLate(mine, await readCard(...shots)); } catch (e) { console.error(e); if (!e.stop) addLate(mine, {}); }
  finally { late.delete(mine); }
}
const late = new Set(); // cards being read after the member left the form
/* A photo that was still being opened when the member left the form is kept too. */
function latePhoto(mine, side, p) {
  if (!mine?.isNew || mine.gone) return;
  mine[side] = p; mine.read = false;
  mine.row ??= { title: UNNAMED, search: UNNAMED, card: { check: true, unread: true }, location: lastPlace || null, entered_on: localDate(Date.now()), quantity: 1 };
  autoSave(mine); lateRead(mine);
}
/* Cards whose photos were saved but not read, because the page was closed or the reader's limit was reached, are read the next time My Cards opens. */
let resuming = false;
async function resumeReads() {
  if (resuming || stackBusy || !session) return; resuming = true;
  const who = session.user.id, tried = new Set(), open = async (path) => {
    if (!path) return null; const { data, error } = await sb.storage.from(BUCKET).download(path); if (error) throw error; return (await shrink(data)).canvas;
  };
  try {
    for (;;) {
      if (session?.user?.id !== who || stackBusy) break;
      const taken = new Set([ed, ...unsaved, ...late, ...stack].map((m) => m?.item?.id));
      const item = cards?.find((i) => i.card?.unread && !tried.has(i.id) && !taken.has(i.id) && (i.photo_path || i.back_path)); if (!item) break;
      tried.add(item.id);
      let got;
      try { const front = await open(item.photo_path), back = await open(item.back_path); try { got = await readCard(front, back); } catch (e) { if (e.stop) break; if (!navigator.onLine) break; got = {}; } }
      catch (e) { console.error(e); continue; } // the photo couldn't be fetched; tried again next time
      if (session?.user?.id !== who || !cards?.includes(item) || !item.card?.unread || ed?.item === item) continue;
      const card = { ...item.card }; delete card.unread;
      for (const k of Object.values(FIELDS)) { const v = String(got[k] ?? "").trim(); if (v && !card[k]) card[k] = v; }
      if (card.player_or_character && String(got.confidence ?? "").toLowerCase() === "high") delete card.check; else card.check = true;
      try { await storeCard(item, { title: card.player_or_character || UNNAMED, search: searchFor(card) || UNNAMED, card }, item.photo_path && { path: item.photo_path }, item.back_path && { path: item.back_path }, who); } catch (e) { console.error(e); continue; }
      if (item.title !== UNNAMED) checkValue(item, true, true);
    }
  } finally { resuming = false; }
}

$("edCancel").onclick = async () => {
  const mine = ed; if (!mine.isNew || (!mine.item && !mine.waiting && !mine.failed)) return openPage("");
  if (!confirm("Delete this card? Its photos will be deleted too. This can't be undone.")) return;
  mine.gone = true; await mine.queue; unsaved.delete(mine);
  if (mine.item && !(await deleteCard(mine.item))) { mine.gone = false; $("edMsg").className = "bad"; $("edMsg").textContent = "We couldn't delete this card. Please try again."; return; }
  if (mine === ed && !$("editor").hidden) openPage("");
};
$("edForm").onsubmit = async (e) => {
  e.preventDefault(); if ($("edSave").disabled) return;
  $("edSave").disabled = true; const at = run, dup = ed.isNew && !ed.okDup ? await findDup() : null; $("edSave").disabled = false;
  if (at !== run) return; if (dup) return showDup(dup); $("dupBox").replaceChildren();
  const mine = ed, id = run;
  $("edSave").disabled = true; $("edMsg").className = ""; $("edMsg").textContent = "Saving…";
  try {
    if (mine.isNew) { await autoSave(mine); if (mine.failed || !mine.item) throw new Error("not saved"); }
    else {
      const old = { ...mine.item.card };
      await storeCard(mine.item, formRow(mine.item), mine.front, mine.back, mine.who);
      if (!sameDetails(old, mine.item.card)) checkValue(mine.item, true, true);
    }
    const saved = mine.item; lastPlace = saved.location ?? "";
    if (id !== run) return;
    if (!mine.isNew) return openPage("");
    leaveCard();
    $("edForm").hidden = true;
    $("edSaved").replaceChildren(message((saved.title === UNNAMED ? "Your card" : saved.title) + " is saved" + (saved.location ? " in location " + saved.location : "") + (saved.card?.check ? ", with a red flag to double-check it later" : "") + ". To look up its value, choose Get Value on it in My Cards.", ["Add Another", () => openPage("add")], ["View My Cards", () => openPage("")]));
    scrollTo(0, 0);
  } catch (err) {
    console.error(err); $("edMsg").className = "bad";
    $("edMsg").textContent = err?.code === "PGRST204" ? "This card can't be saved until the database is updated. (Run cardniche-setup-v8.sql in Supabase.)" : mine.isNew ? "Not saved yet, because we couldn't connect. Keep this page open and we'll keep trying." : "We couldn't save this card. Your details are still here, so please try again.";
  } finally { $("edSave").disabled = false; if ($("edMsg").textContent === "Saving…") $("edMsg").textContent = ""; }
};

/* ---------- Page state ---------- */
function clearPages() {
  for (const p of ["top", "landing", "mine", "editor", "edForm", "market", "offers", "notices", "chat", "wish", "sets", "stack", "sold", "share", "shared", "contact", "privacy", "terms", "admin", "out", "priceSec", "liveSec", "reportNote"]) $(p).hidden = true;
  for (const p of ["saveBox", "more", "wait", "table", "prices", "live", "edSaved", "status", "wantBox", "lensBox", "haveBox", "dupBox"]) $(p).replaceChildren();
}
function openPage(view, more = {}) {
  history.pushState({ view, ...more }, "", view ? "?view=" + view + (more.item ? "&id=" + more.item : "") + (more.game ? "&game=" + encodeURIComponent(more.game) : "") + (more.set ? "&set=" + encodeURIComponent(more.set) : "") : location.pathname);
  showPage(history.state); scrollTo(0, 0);
}
const TABS = { navMine: ["", "edit", "sold", "share"], navAdd: ["add", "stack"], navWish: ["wishlist"], navMarket: ["market", "sets"], navOffers: ["offers"], navChat: ["chat"], navNotices: ["notices"], navAdmin: ["admin"] };
function showPage(state) {
  const url = new URLSearchParams(location.search), q = state?.q ?? url.get("q"), view = state?.view ?? url.get("view");
  for (const [tab, views] of Object.entries(TABS)) { if (!q && !(url.get("share") && !view) && views.includes(view ?? "")) $(tab).setAttribute("aria-current", "page"); else $(tab).removeAttribute("aria-current"); }
  if (q) return showReportPage(q, state?.card ?? null, state?.photo, state?.own);
  if (view !== "add") leaveCard();
  const id = ++run; clearPages();
  if (url.get("share") && !view) return showShared(id, url.get("share"));
  if (view === "add") return showEditor(id, null, state?.preset);
  if (view === "edit") return showEditor(id, state?.item ?? url.get("id"));
  const other = { market: showMarket, offers: showOffers, notices: showNotices, chat: (i) => showChat(i, state?.with, state?.draft), admin: showAdmin, privacy: showPrivacy, terms: () => { $("terms").hidden = false; }, wishlist: showWish, sets: (i) => showSets(i, state?.game ?? url.get("game"), state?.set ?? url.get("set")), stack: showStack, sold: showSold, share: showShare, contact: showContact }[view];
  if (other) return other(id);
  $("webq").value = ""; showHome(id);
}
addEventListener("popstate", (e) => showPage(e.state));
$("brand").onclick = $("navMine").onclick = () => openPage("");
$("navAdd").onclick = $("addTop").onclick = () => openPage("add");
$("navMarket").onclick = () => openPage("market");
$("navOffers").onclick = () => openPage("offers");
$("navWish").onclick = $("toWish").onclick = () => openPage("wishlist");
$("navPrivacy").onclick = () => openPage("privacy");
$("navTerms").onclick = () => openPage("terms");
$("termsContact").onclick = () => openPage("contact");
$("navChat").onclick = () => openPage("chat");
$("navNotices").onclick = () => openPage("notices");
$("navAdmin").onclick = () => openPage("admin");
function message(text, ...buttons) {
  const box = el("div", {}, el("p", { textContent: text, style: "margin:0 0 10px" }));
  for (const [t, fn] of buttons) box.append(el("button", { type: "button", className: "btn", textContent: t, onclick: fn, style: "margin:0 8px 8px 0" }));
  return box;
}


/* ---------- Search any card, by name or photo ---------- */
let snap = null;     // the photo last searched with: { canvas, url }
let waiting = null;  // a photo that is waiting for a login
let addPhoto = null; // goes along to the Add a Card page
const search = (query, card) => openReport(query, card);
const topSay = (...m) => $("status").replaceChildren(...(m.length ? [message(...m)] : []));

$("web").onsubmit = (e) => { e.preventDefault(); const q = $("webq").value.trim(); if (q) { $("webq").blur(); snap = null; openReport(q, null); } };
for (const how of ["Cam", "Gal"]) {
  const input = $("snap" + how);
  $("snap" + how + "Btn").onclick = () => input.click();
  input.onchange = async () => {
    const f = input.files[0]; input.value = ""; if (!f) return;
    let p; try { p = await shrink(f); } catch { return topSay("That file couldn't be opened as a picture. Try a JPG or PNG photo."); }
    photoSearch(p);
  };
}
async function photoSearch(p) {
  const id = run; waiting = null;
  const { data } = await sb.auth.getSession(); session = data.session;
  if (!session) { waiting = p; return topSay("Log in or join free and we'll identify this card and search for it. Photos are read by Google's AI service, which may use them to improve Google's products.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]); }
  topSay("Reading your card…");
  let c; try { c = await readCard(p.canvas); } catch (e) { if (id === run) topSay(e.message, ["Try Again", () => photoSearch(p)]); return; }
  if (id !== run) return; // they moved on to something else
  const query = String(c.search_query ?? "").trim() || [c.year, c.brand, c.set, c.player_or_character, c.card_number].filter(Boolean).join(" ");
  if (!query) return topSay("We couldn't make out this card. Try again in brighter light, with no glare and the whole card in view.");
  snap = p; openReport(query, c, p.url);
}

/* A search also says when you already have the card, and where it is. */
async function haveIt(id, query, card) {
  try { await ensureCards(); } catch { return; }
  if (id !== run || !cards) return;
  const words = (card?.player_or_character ? [card.player_or_character, card.card_number].filter(Boolean).join(" ") : query).toLowerCase().replace(/#/g, "").split(/\s+/).filter(Boolean);
  const have = cards.filter((i) => { const t = [i.title, cardLine(i.card), i.card?.sport_or_game].join(" ").toLowerCase(); return words.every((w) => t.includes(w)); });
  if (!have.length) return;
  $("haveBox").replaceChildren(el("h3", { textContent: "In My Cards" }), ...have.slice(0, 5).map((i) => el("p", {}, i.title + " " + cardLine(i.card) + ". ", i.location ? "Location: " : "No location set", el("b", { textContent: i.location ?? "" }))));
}

/* ---------- Admin: message everyone. The addresses are never shown on the page. ---------- */
function messageEveryone(members) {
  const say = el("div", { role: "status" }), tell = (...m) => say.replaceChildren(message(...m));
  const subject = el("input", { className: "field", maxLength: 150, value: "News from " + document.title.split(":")[0], style: "width:100%;margin-top:4px" });
  const text = el("textarea", { rows: 5, maxLength: 2000 });
  const written = () => { if (text.value.trim()) return true; tell("Write your message first."); text.focus(); return false; };
  const post = el("button", { className: "btn main", textContent: "Send as Notification", onclick: async () => {
    if (!written() || !confirm("Send this to all " + members + " members? It will show up in their Notifications and can't be taken back.")) return;
    post.disabled = true; const { data, error } = await sb.rpc("admin_announce", { p_body: text.value }); post.disabled = false;
    if (error) return tell(plain(error));
    tell("Sent to " + data + (data === 1 ? " member." : " members.")); checkNotices();
  } });
  const mail = el("button", { className: "btn", textContent: "Email Everyone", onclick: async () => {
    if (!written()) return;
    const { data, error } = await sb.rpc("admin_emails");
    if (error) return tell(plain(error));
    if (!data.length) return tell("Nobody else has joined yet, so there's no one to email.");
    const copy = async () => {
      try { await navigator.clipboard.writeText(data.join(", ")); } catch { return tell("Your browser blocked copying the addresses.", ["Try Again", copy]); }
      tell(data.length + (data.length === 1 ? " address" : " addresses") + " copied. Open your email and paste into Bcc, not To, so members can't see each other's addresses." + (data.length > 450 ? " Gmail sends to at most 500 people a day, so split this into groups." : ""),
        ["Open Email", () => { location.href = "mailto:?subject=" + encodeURIComponent(subject.value) + "&body=" + encodeURIComponent(text.value); }]);
    };
    copy();
  } });
  return [el("h3", { textContent: "Message everyone" }), el("label", { style: "display:block;margin-top:12px" }, "Email subject", subject), el("label", { style: "display:block;margin-top:12px" }, "Message", text), el("div", { className: "acts" }, post, mail), say];
}

/* ---------- Chat: one room for everyone, and private messages. Members go by a chat name, never an email. ---------- */
const clock = (d) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const chatErr = (e) => plain(e).replace("use the Market", "use Chat");
async function showChat(id, other, draft) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("chat").hidden = false; const box = $("chatBox"); box.replaceChildren();
  if (!session) return box.replaceChildren(message("Log in or join free to chat with other members.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]));
  box.replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  const ask = () => Promise.all([sb.rpc("chat_home"), sb.rpc("chat_read", { p_with: other ?? null, p_count: count })]);
  let count = 50, shown = "", tabsShown = "", home, talk, busy = false;
  const go = (name, text) => openPage("chat", { with: name || undefined, draft: text });

  const tabs = el("div", { className: "tabs" }), older = el("div"), list = el("ul", { className: "msgs chatlog", tabIndex: 0, ariaLabel: "Messages" }), msg = el("p", { className: "bad", role: "alert" }), foot = el("div"), top = el("div", { className: "acts" });
  const tell = (t) => { msg.textContent = t; };
  const act = (t, fn) => el("button", { type: "button", className: "text", textContent: t, onclick: fn });
  const call = async (fn, args) => { tell(""); const { error } = await sb.rpc(fn, args); if (id !== run) return false; if (error) { tell(chatErr(error)); return false; } await load(true); return true; };

  function line(m) {
    const acts = m.mine ? [act("Delete", () => { if (confirm("Delete this message for everyone?")) call("chat_remove", { p_id: m.id }); })]
      : [act("Report", async () => { const r = prompt("What's wrong with this message? The site owner will see it."); if (r?.trim() && await call("chat_report", { p_id: m.id, p_reason: r })) alert("Thanks. The site owner will look at it."); }),
        ...(admin && !other ? [act("Delete", () => { if (confirm("Delete this message for everyone?")) call("chat_remove", { p_id: m.id }); })] : [])];
    const who = m.mine ? el("b", { textContent: "You" }) : other ? el("b", { textContent: m.name }) : el("button", { type: "button", className: "text who", textContent: m.name, title: "Send " + m.name + " a private message", onclick: () => go(m.name) });
    return el("li", {}, el("div", { className: "said" }, who, el("span", { textContent: clock(m.at) }), ...acts), m.body);
  }
  function draw() {
    const t = JSON.stringify([home.threads, talk.with, talk.blocked]);
    if (t !== tabsShown) {
      tabsShown = t;
      const names = home.threads.map((x) => x.name); if (talk.with && !names.includes(talk.with)) names.unshift(talk.with);
      tabs.replaceChildren(...[null, ...names].map((n) => { const un = n && n !== talk.with ? home.threads.find((x) => x.name === n)?.unread : 0, b = el("button", { type: "button", className: "btn" + ((n ?? null) === (talk.with ?? null) ? " main" : ""), textContent: (n ?? "Everyone") + (un ? " (" + un + ")" : ""), onclick: () => go(n) }); if ((n ?? null) === (talk.with ?? null)) b.setAttribute("aria-current", "true"); return b; }));
      top.replaceChildren(...(talk.with ? [act(talk.blocked ? "Unblock " + talk.with : "Block " + talk.with, () => { if (talk.blocked || confirm("Block " + talk.with + "? They won't be able to message you, and you won't see what they write in Everyone.")) call("chat_block", { p_with: talk.with, p_block: !talk.blocked }); })] : []));
    }
    const now = JSON.stringify([talk.list, admin]); if (now === shown) return;
    const first = !shown, low = list.scrollHeight - list.scrollTop - list.clientHeight < 60, from = list.scrollHeight - list.scrollTop; shown = now;
    list.replaceChildren(...(talk.list.length ? talk.list.map(line) : [el("li", { className: "note", textContent: talk.with ? "No messages yet. Say hello." : "No messages yet. Ask if anyone has a card you're looking for." })]));
    older.replaceChildren(...(talk.more ? [act("Show Earlier Messages", async () => { count += 50; await load(true, true); })] : []));
    list.scrollTop = first || low ? list.scrollHeight : Math.max(0, list.scrollHeight - from);
  }
  /* The writing box is made once, so new messages never wipe what is being typed. */
  function writer() {
    if (!home.me) {
      const name = el("input", { className: "field", required: true, minLength: 3, maxLength: 20, autocomplete: "off", placeholder: "Chat name", ariaLabel: "Chat name" });
      return foot.replaceChildren(el("p", { textContent: "Pick a chat name to start talking. Other members see this name, never your email. You can't change it later." }),
        el("form", { className: "reply", onsubmit: async (e) => { e.preventDefault(); if (await call("chat_name", { p_name: name.value })) writer(); } }, name, el("button", { className: "btn main", textContent: "Save Name" })));
    }
    const text = el("textarea", { rows: 2, maxLength: 1000, required: true, ariaLabel: "Message", placeholder: other ? "Write to " + talk.with : "Write to everyone", value: draft ?? "", enterKeyHint: "send" }), send = el("button", { className: "btn main", textContent: "Send" });
    const form = el("form", { className: "reply", onsubmit: async (e) => {
      e.preventDefault(); if (!text.value.trim() || send.disabled) return;
      send.disabled = true; const sent = text.value;
      try { if (await call("chat_send", { p_with: other ?? null, p_body: sent })) { if (text.value === sent) text.value = ""; list.scrollTop = list.scrollHeight; } } finally { send.disabled = false; }
    } }, text, send);
    text.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
    const find = el("input", { className: "field", required: true, maxLength: 20, autocomplete: "off", placeholder: "Member's chat name", ariaLabel: "Member's chat name" });
    foot.replaceChildren(form, ...(other ? [] : [el("h3", { className: "gap", textContent: "Private message" }), el("p", { className: "note", textContent: "Click a member's name above, or type it here." }),
      el("form", { className: "reply", onsubmit: async (e) => { e.preventDefault(); tell(""); const { error } = await sb.rpc("chat_read", { p_with: find.value, p_count: 1 }); if (id !== run) return; if (error) return tell(chatErr(error)); go(find.value.trim()); } }, find, el("button", { className: "btn", textContent: "Open Chat" }))]));
    if (draft) text.focus();
  }
  async function load(force, keep) {
    if (busy && !force) return true; busy = true;
    const [h, t] = await ask().catch(() => [{ error: {} }, {}]); busy = false;
    if (id !== run) return false;
    if (h.error || t.error) return { error: h.error ?? t.error };
    home = h.data; talk = t.data; if (keep) shown = shown || " "; draw(); return true;
  }
  const first = await load(); if (id !== run) return;
  if (first?.error) return box.replaceChildren(message(first.error.code === "P0001" ? chatErr(first.error) : "We couldn't load the chat.", ["Try Again", () => showChat(id, other, draft)], ...(other ? [["Back to Everyone", () => go()]] : [])));
  box.replaceChildren(tabs, top, el("p", { className: "note", textContent: other ? "Only you and " + talk.with + " can read this chat. If one of you reports a message, the site owner sees that message." : "Every member can read this room. Don't share your address, passwords or codes." }), older, list, msg, foot);
  writer(); list.scrollTop = list.scrollHeight; checkNotices();
  (async () => { while (id === run) { await new Promise((r) => setTimeout(r, 6000)); if (id === run && session && !document.hidden) await load(); } })();
}
function askMembers(query) { return el("button", { className: "btn", textContent: "Ask Members About This Card", onclick: () => (session ? openPage("chat", { draft: "Does anyone have this card, or know of one for sale? " + query }) : openDlg("join")) }); }

/* ---------- Privacy: the notice, and each member's own answer about activity data ---------- */
async function showPrivacy(id) {
  $("privacy").hidden = false; const box = $("choiceBox"); box.replaceChildren();
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  if (!session) return box.replaceChildren(message("Log in to see or change your answer.", ["Log In", () => openDlg("login")]));
  const me = session.user.id, { data: p, error } = await sb.from("profiles").select("data_sharing, data_sharing_at").eq("id", me).single(); if (id !== run) return;
  if (error) return box.replaceChildren(message("We couldn't load your answer.", ["Try Again", () => showPrivacy(id)]));
  const say = el("p", { role: "status" });
  const pick = (value, text) => el("label", { className: "check" }, el("input", { type: "radio", name: "choice", value, checked: p.data_sharing === value, onchange: async () => {
    const all = box.querySelectorAll("input"); all.forEach((r) => r.disabled = true); say.className = ""; say.textContent = "Saving…";
    const { data, error } = await sb.from("profiles").update({ data_sharing: value }).eq("id", me).select("data_sharing, data_sharing_at").single(); if (id !== run) return;
    all.forEach((r) => r.disabled = false);
    if (error) { all.forEach((r) => r.checked = r.value === p.data_sharing); say.className = "bad"; say.textContent = "We couldn't save that. Your earlier answer still stands."; return; }
    Object.assign(p, data); say.textContent = "Saved. Your answer is " + (value === "accepted" ? "Accept." : "Decline.");
  } }), el("span", { textContent: text }));
  box.replaceChildren(pick("accepted", "Accept"), pick("declined", "Decline"), say);
  if (p.data_sharing_at) say.textContent = "Answered " + day(p.data_sharing_at) + ".";
}

/* ---------- Already have this card? Only a warning: it never stops a save. ---------- */
const flat = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function sameCard(a, b) {
  const near = (k) => { const x = flat(a[k]), y = flat(b[k]); return !x || !y || x === y || (k === "set" && (x.includes(y) || y.includes(x))); };
  const na = num(a.card_number), nb = num(b.card_number);
  return flat(a.player_or_character) !== "" && flat(a.player_or_character) === flat(b.player_or_character) && na === nb && near("year") && near("set") && gradeKey(a.graded) === gradeKey(b.graded);
}
async function findDup() {
  try { await ensureCards(); } catch { return null; }
  const now = Object.fromEntries(Object.entries(FIELDS).map(([f, k]) => [k, $(f).value.trim()]));
  const kind = KINDS[$("fKind").value]; if (kind) { now.player_or_character = fullName(now.player_or_character, kind, $("fCount").value && +$("fCount").value); now.card_number = now.graded = ""; }
  return cards?.find((i) => i.id !== ed?.item?.id && sameCard({ ...i.card, player_or_character: i.title }, now)) ?? null;
}
function showDup(item) {
  const mine = ed, id = run, has = item.quantity ?? 1, more = Math.max(1, Math.floor(+$("fQty").value) || 1);
  $("dupBox").replaceChildren(message("You already have this: " + [item.title, cardLine(item.card)].filter(Boolean).join(", ") + ". " + (item.location ? "Location: " + item.location : "No location set") + ". Quantity: " + has + ".",
    ["Add to Quantity", async () => {
      const { error } = await sb.from("collection_items").update({ quantity: has + more }).eq("id", item.id);
      if (error) { console.error(error); $("edMsg").className = "bad"; $("edMsg").textContent = "We couldn't update the quantity. Please try again."; return; }
      item.quantity = has + more; if (mine.isNew) { mine.gone = true; await mine.queue; unsaved.delete(mine); if (mine.item) await deleteCard(mine.item); }
      if (id !== run || mine !== ed) return;
      $("edForm").hidden = true; $("dupBox").replaceChildren(); scrollTo(0, 0);
      $("edSaved").replaceChildren(message("You now have " + item.quantity + " of " + item.title + (item.location ? " in location " + item.location : "") + ". The photos you saved before were kept.", ["Add Another", () => openPage("add")], ["View My Cards", () => openPage("")]));
    }], ["Keep Both", () => { ed.okDup = true; $("dupBox").replaceChildren(); $("edForm").requestSubmit(); }]));
  $("dupBox").scrollIntoView({ block: "center" });
}

/* ---------- Spreadsheet of every card ---------- */
function sheet(list) {
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; // the ' keeps a spreadsheet from running text as a formula
  const rows = [["Card", "Year", "Brand", "Set", "Card number", "Sport or game", "Grade", "Condition", "Quantity", "Paid (each)", "Location", "Description", "Other details", "Date entered", "Value low (each)", "Value high (each)", "Value checked"],
    ...list.map((i) => { const c = i.card ?? {}; return [i.title, c.year, c.brand, c.set, c.card_number, c.sport_or_game, c.graded, i.condition, i.quantity ?? 1, i.paid, i.location, i.description, c.notes, entered(i), i.value_low, i.value_high, i.valued_at ? localDate(i.valued_at) : ""]; })];
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
$("saveSheet").onclick = () => {
  const url = URL.createObjectURL(new Blob([sheet(cards ?? [])], { type: "text/csv;charset=utf-8" }));
  el("a", { href: url, download: "my-cards-" + localDate(Date.now()) + ".csv" }).click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
};

/* ---------- Wishlist ---------- */
async function showWish(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("wish").hidden = false; $("wantMsg").textContent = ""; $("wantForm").hidden = !session;
  if (!session) return $("wantList").replaceChildren(message("Log in to see your wishlist.", ["Log In", () => openDlg("login")]));
  const [{ data: d, error }] = await Promise.all([sb.rpc("my_notices"), ensureCards().catch(() => {})]); if (id !== run) return;
  if (error) return $("wantList").replaceChildren(message("We couldn't load your wishlist.", ["Try Again", () => showWish(id)]));
  const act = (t, fn) => el("button", { type: "button", className: "text", textContent: t, onclick: fn });
  $("wantList").replaceChildren(...(d.wanted.length ? d.wanted.map((w) => {
    const words = flat(w.words).split(" ").filter(Boolean), have = (cards ?? []).find((i) => { const t = " " + flat([i.title, cardLine(i.card), i.card?.sport_or_game].join(" ")) + " "; return words.every((x) => t.includes(" " + x + " ")); });
    return el("div", { className: "want" }, el("div", {}, w.words, ...(w.max_price ? [el("div", { className: "note", style: "margin:0", textContent: "Only at " + usd(+w.max_price) + " or less" })] : []), ...(have ? [el("div", { className: "note", style: "margin:0", textContent: "You have this one" + (have.location ? ". Location: " + have.location : "") })] : [])),
      el("div", { className: "acts", style: "flex:none" }, act("Look Up", () => openReport(w.words, null)), act("Set Price", async () => {
        const t = prompt("Notify me only when it's listed for this price or less, in US dollars. Leave it empty for any price.", w.max_price ?? ""); if (t === null) return;
        const n = t.replace(/[$,\s]/g, ""); if (n && !(+n > 0)) return void ($("wantMsg").textContent = "Type the price as a number, like 25.");
        const { error } = await sb.rpc("want_price", { p_id: w.id, p_max: n ? +n : null }); if (id !== run) return; if (error) $("wantMsg").textContent = plain(error); else showWish(id);
      }), act("Remove", async () => { const { error } = await sb.rpc("unwant_card", { p_id: w.id }); if (id !== run) return; if (error) $("wantMsg").textContent = plain(error); else showWish(id); })));
  }) : [el("p", { textContent: "Nothing here yet. Add a card you're looking for." })]));
}

/* ---------- Sets: every card in a whole set, from free public card lists. No photo or account details are sent. ---------- */
const getJson = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error("Card list " + r.status); return r.json(); };
const SETS = {
  pokemon: {
    label: "Pokémon", brand: "Pokémon", is: /pok[eé]mon/i, from: ["TCGdex", "https://tcgdex.dev"],
    // Ids like A1 and P-A belong to the phone game, not to printed cards
    list: async () => (await getJson("https://api.tcgdex.net/v2/en/sets")).filter((s) => !/^([A-Z]\d|P-)/.test(s.id)).reverse().map((s) => ({ id: s.id, name: s.name, count: s.cardCount?.total })),
    cards: async (s) => (await getJson("https://api.tcgdex.net/v2/en/sets/" + encodeURIComponent(s.id))).cards.map((c) => ({ number: c.localId, name: c.name, pic: c.image && c.image + "/low.webp" })),
  },
  magic: {
    label: "Magic: The Gathering", brand: "Magic: The Gathering", is: /magic|mtg/i, from: ["Scryfall", "https://scryfall.com"],
    list: async () => (await getJson("https://api.scryfall.com/sets")).data.filter((s) => !s.digital && s.card_count).map((s) => ({ id: s.code, name: s.name, year: s.released_at?.slice(0, 4), count: s.card_count })),
    cards: async (s, step) => {
      const all = []; let url = "https://api.scryfall.com/cards/search?include_extras=true&include_variations=true&order=set&unique=prints&q=" + encodeURIComponent("e:" + s.id);
      while (url?.startsWith("https://api.scryfall.com/")) {
        const d = await getJson(url); all.push(...d.data); step(all.length, d.total_cards); url = d.has_more ? d.next_page : null;
        if (url) await new Promise((r) => setTimeout(r, 120));
      }
      return all.map((c) => ({ number: c.collector_number, name: c.name, rarity: c.rarity, pic: (c.image_uris ?? c.card_faces?.[0]?.image_uris)?.small }));
    },
  },
  yugioh: {
    label: "Yu-Gi-Oh!", brand: "Yu-Gi-Oh!", is: /yu-?\s?gi-?\s?oh/i, from: ["YGOPRODeck", "https://ygoprodeck.com"],
    list: async () => { const seen = new Set(); return (await getJson("https://db.ygoprodeck.com/api/v7/cardsets.php")).filter((s) => !seen.has(s.set_name) && seen.add(s.set_name)).sort((a, b) => String(b.tcg_date ?? "").localeCompare(String(a.tcg_date ?? ""))).map((s) => ({ id: s.set_name, name: s.set_name, year: s.tcg_date?.slice(0, 4) })) /* its count adds up every reprint, so it is left out */; },
    cards: async (s) => (await getJson("https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=" + encodeURIComponent(s.id))).data.map((c) => {
      const p = (c.card_sets ?? []).filter((x) => x.set_name === s.id);
      return { number: p[0]?.set_code ?? "", codes: p.map((x) => x.set_code), name: c.name, rarity: [...new Set(p.map((x) => x.set_rarity))].join(", ") };
    }),
  },
};
const setLists = {}, setCards = {}; // kept while the page is open, so nothing is fetched twice
const inOrder = (a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
/* "Pokemon Base Set" and "Base" are the same set; "Base Set 2" isn't. */
const setKey = (v) => flat(String(v ?? "").replace(/é/g, "e")).split(" ").filter((w) => !/^(pokemon|magic|the|gathering|mtg|yu|gi|oh|yugioh|tcg|trading|card|cards|game|set|edition|1st|first|english)$/.test(w)).join(" ");
const numKey = (v) => String(v ?? "").toLowerCase().replace(/^#/, "").split("/")[0].replace(/[^a-z0-9]/g, "").replace(/(^|[a-z])0+(?=\d)/g, "$1");
function ownedIn(game, set, c) {
  return (cards ?? []).filter((i) => {
    const m = i.card ?? {}, kind = [m.sport_or_game, m.brand].join(" "), name = flat(m.player_or_character || i.title), want = flat(c.name);
    if (kind.trim() && !SETS[game].is.test(kind)) return false;
    const a = setKey(m.set), b = setKey(set.name), sameSet = a === b && !!(a || m.set), n = numKey(m.card_number), sameNumber = !!n && (c.codes ?? [c.number]).some((x) => numKey(x) === n);
    if (m.set && !sameSet) return false;
    if (n && !sameNumber) return false;
    return (sameSet || sameNumber) && (name === want || (sameSet && sameNumber && (name.includes(want) || want.includes(name)) && !!name));
  });
}

async function showSets(id, game, setId) {
  const { data } = await sb.auth.getSession(); session = data.session; if (id !== run) return;
  $("sets").hidden = false; const box = $("setsBox");
  if (!SETS[game] && game !== "sports") game = "pokemon";
  $("setGame").value = game; $("setGameRow").hidden = !!setId;
  if (game === "sports") return drawSports(box);
  const src = SETS[game], failed = () => box.replaceChildren(message("We couldn't load the card list. Check your connection and try again.", ["Try Again", () => showSets(id, game, setId)]));
  box.replaceChildren(el("p", { className: "wait", role: "status", textContent: "Loading…" }));
  try { setLists[game] ??= await src.list(); } catch (e) { console.error(e); if (id === run) failed(); return; }
  if (id !== run) return;
  if (!setId) return drawSetList(box, game);
  const set = setLists[game].find((s) => s.id === setId);
  if (!set) return box.replaceChildren(message("We couldn't find that set.", ["See All Sets", () => openPage("sets", { game })]));
  const key = game + " " + setId; let mineFailed = false;
  try {
    const step = (n, all) => { if (id === run) box.firstChild.textContent = "Loading… " + n + " of " + all + " cards"; };
    const [list] = await Promise.all([setCards[key] ?? src.cards(set, step), session ? ensureCards().catch(() => { mineFailed = true; }) : null]);
    setCards[key] ??= [...list].sort(inOrder);
  } catch (e) { console.error(e); if (id === run) failed(); return; }
  if (id === run) drawSet(box, game, set, setCards[key], mineFailed);
}

function drawSetList(box, game) {
  const find = el("input", { className: "field", type: "search", placeholder: game === "pokemon" ? "Find a set by name" : "Find a set by name or year", ariaLabel: "Find a set", autocomplete: "off", style: "width:100%" }), list = el("div", { style: "margin-top:16px" }); let max = 30;
  const draw = () => {
    const words = flat(find.value).split(" ").filter(Boolean), hits = setLists[game].filter((s) => { const t = flat(s.name + " " + (s.year ?? "")); return words.every((w) => t.includes(w)); });
    list.replaceChildren(...hits.slice(0, max).map((s) => el("button", { type: "button", className: "setrow", onclick: () => openPage("sets", { game, set: s.id }) }, el("b", { textContent: s.name }), el("span", { textContent: [s.year, s.count && s.count + (s.count === 1 ? " card" : " cards")].filter(Boolean).join(", ") }))),
      ...(hits.length ? [] : [el("p", { textContent: "No sets match. Try fewer words." })]),
      ...(hits.length > max ? [el("button", { type: "button", className: "btn", style: "margin-top:16px", textContent: "Show More Sets", onclick: () => { max += 60; draw(); } })] : []));
  };
  find.oninput = () => { max = 30; draw(); };
  box.replaceChildren(find, list, setSource(game)); draw();
}
const setSource = (game) => el("p", { className: "note", style: "margin-top:20px" }, "Card lists come from ", el("a", { href: SETS[game].from[1], target: "_blank", rel: "noopener", textContent: SETS[game].from[0] }), ".");

function drawSports(box) {
  const what = el("input", { className: "field", required: true, maxLength: 150, placeholder: "For example, 1989 Upper Deck baseball", ariaLabel: "Sports card set" });
  box.replaceChildren(el("p", { textContent: "We don't have full card lists for sports sets yet. Type the set, and we'll search the web for its checklist in a new tab." }),
    el("form", { className: "reply", onsubmit: (e) => { e.preventDefault(); window.open("https://www.google.com/search?q=" + encodeURIComponent(what.value.trim() + " card set checklist"), "_blank", "noopener"); } }, what, el("button", { className: "btn main", textContent: "Find Checklist" })));
}

function drawSet(box, game, set, all, mineFailed) {
  const have = new Map(); for (const c of all) { const o = ownedIn(game, set, c); if (o.length) have.set(c, o); }
  const show = el("select", { ariaLabel: "Which cards to show" }, ...["All cards", ...(session && !mineFailed ? ["Cards I have", "Cards I'm missing"] : [])].map((t, i) => el("option", { value: String(i), textContent: t })));
  const find = el("input", { className: "field", type: "search", placeholder: "Find a card in this set", ariaLabel: "Find a card in this set", autocomplete: "off" }), list = el("div"), msg = el("p", { role: "status" }); let max = 60;
  const row = (c) => {
    const mine = have.get(c), said = el("div", { className: "acts" }), act = (t, fn) => el("button", { type: "button", className: "text", textContent: t, ariaLabel: t + ": " + c.name, onclick: fn });
    if (!mine) said.append(act("Add to My Cards", () => { if (!session) return openDlg("join"); addPhoto = null; openPage("add", { preset: { player_or_character: c.name, set: set.name, card_number: String(c.number), year: set.year ?? "", brand: SETS[game].brand, sport_or_game: SETS[game].label } }); }),
      act("Add to Wishlist", async (e) => {
        if (!session) return openDlg("join");
        const b = e.currentTarget; b.disabled = true; const { error } = await sb.rpc("want_card", { p_words: [c.name, set.name, c.number].join(" ").slice(0, 200) });
        if (error) { b.disabled = false; msg.className = "bad"; msg.textContent = plain(error); } else b.replaceWith(el("span", { className: "havecard", textContent: "On your wishlist" }));
      }));
    const places = [...new Set((mine ?? []).map((i) => i.location).filter(Boolean))];
    return el("div", { className: "setcard" + (mine ? " mine" : "") }, c.pic ? el("img", { src: c.pic, alt: "", loading: "lazy", onerror: (e) => { e.target.style.visibility = "hidden"; } }) : "",
      el("div", {}, el("b", { textContent: c.name }), el("p", { textContent: [c.number && "#" + c.number, c.rarity && c.rarity[0].toUpperCase() + c.rarity.slice(1)].filter(Boolean).join(", ") }),
        ...(mine ? [el("p", { className: "havecard", textContent: "You have it" + (places.length ? ". Location: " + places.join(", ") : "") })] : [said])));
  };
  const draw = () => {
    const words = flat(find.value).split(" ").filter(Boolean), hits = all.filter((c) => { const t = flat(c.name + " " + c.number + " " + (c.rarity ?? "")); return (show.value === "0" || (show.value === "1") === have.has(c)) && words.every((w) => t.includes(w)); });
    list.replaceChildren(...hits.slice(0, max).map(row), ...(hits.length ? [] : [el("p", { textContent: show.value === "1" && !words.length ? "None of your saved cards match this set yet." : "No cards match." })]));
    if (hits.length > max) list.append(el("button", { type: "button", className: "btn", style: "margin-top:16px", textContent: "Show More (" + (hits.length - max) + " left)", onclick: () => { max += 120; draw(); } }));
  };
  find.oninput = show.onchange = () => { max = 60; draw(); };
  const pct = all.length ? Math.round(have.size * 100 / all.length) : 0;
  box.replaceChildren(el("button", { type: "button", className: "text", textContent: "See All Sets", onclick: () => openPage("sets", { game }) }),
    el("h3", { className: "settitle", textContent: set.name }),
    el("p", { className: "big", textContent: all.length + (all.length === 1 ? " card" : " cards") + " in this set" + (set.year ? ", released " + set.year : "") }),
    ...(session && !mineFailed ? [el("p", { textContent: "You have " + have.size + " of " + all.length + " (" + (have.size && !pct ? "under 1" : pct) + "%)" }), el("div", { className: "setbar", ariaHidden: "true" }, el("div", { style: "width:" + pct + "%" }))]
      : [el("p", { className: "note", textContent: mineFailed ? "We couldn't check which ones you have." : "Log in to see which ones you have." })]),
    el("div", { className: "setfind" }, find, show), msg, list, setSource(game));
  draw();
}
$("navSets").onclick = () => openPage("sets");
$("setGame").onchange = () => openPage("sets", { game: $("setGame").value });

/* ---------- Add a stack: many photos in a row. Each card is saved at once, then read. ---------- */
let stack = [];       // { files, shots, need, card, name, state, item, dup } kept while moving between pages
let stackBusy = false, stackSaving = false, stackLost = false, stackOff = "", stackStop = "";
const STACK_MAX = 200;
function searchFor(card) {
  const setName = card.set && card.brand && card.set.toLowerCase().startsWith(card.brand.toLowerCase()) ? card.set.slice(card.brand.length).trim() : card.set;
  if (card.kind) { // each word once, since a set's name often repeats its year and brand
    const seen = new Set(), words = [card.year, card.brand, setName, card.player_or_character, { [KINDS.set]: "complete set", [KINDS.sealedset]: "factory sealed complete set", [KINDS.sealed]: "sealed", [KINDS.lot]: "lot" }[card.kind]].filter(Boolean).join(" ").split(/\s+/);
    return words.filter((w) => !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase())).join(" ").slice(0, 300);
  }
  return [card.year, card.brand, setName, card.player_or_character, card.card_number, card.graded].filter(Boolean).join(" ").slice(0, 300);
}
const both = () => document.querySelector("[name=sides]:checked").value === "2";
async function showStack(id) {
  const { data } = await sb.auth.getSession(); session = data.session; if (id !== run) return;
  $("stack").hidden = false; $("stackForm").hidden = !session; $("stackMsg").replaceChildren();
  if (!session) return $("stackMsg").replaceChildren(message("Log in or join free to save your cards.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]));
  if (!stack.length) $("stackPlace").value = lastPlace;
  ensureCards().then(() => { if (cards) $("places").replaceChildren(...[...new Set(cards.map((i) => i.location).filter(Boolean))].map((value) => el("option", { value }))); }).catch(() => {});
  drawStack();
}
function addToStack(files) {
  let left = 0;
  for (const f of files) {
    const last = stack[stack.length - 1];
    if (both() && last?.need) { last.files.push(f); last.need = false; continue; }
    if (stack.length >= STACK_MAX) { left++; continue; }
    stack.push({ files: [f], shots: [], need: both(), card: {}, name: "", state: "wait", who: session.user.id });
  }
  stackStop = left ? "A stack holds up to " + STACK_MAX + " cards, so " + left + (left === 1 ? " photo was" : " photos were") + " left out. Press Done first, then add the rest." : "";
  stackOff = ""; drawStack(); keepStack(); readStack();
}
const toKeep = (c) => c.state !== "bad" && (c.shots.length < c.files.length || c.failed);
/* Saves or updates one card of the stack, one change at a time. */
function storeStack(c, shots) {
  return c.queue = (c.queue ?? Promise.resolve()).then(async () => {
    if (c.gone) return true;
    const name = c.name.trim(), card = { ...c.card }; if (name) card.player_or_character = name; else delete card.player_or_character; if (!name || c.unsure) card.check = true; else delete card.check; if (!name && !c.looked) card.unread = true; else delete card.unread;
    try {
      c.item = await storeCard(c.item, { title: name || UNNAMED, search: searchFor(card) || UNNAMED, card, location: $("stackPlace").value.trim() || null, ...(c.item ? {} : { entered_on: localDate(Date.now()), quantity: 1 }) }, shots[0], shots[1] ?? null, c.who);
      c.failed = false; return true;
    } catch (err) { console.error(err); c.failed = true; setTimeout(keepStack, 8000); drawStack(); return false; }
  });
}
/* Photos are saved first, before anything is read, so closing the page can't lose them. */
async function keepStack() {
  if (stackSaving) return; stackSaving = true; stackLost = false;
  try { await Promise.all([1, 2, 3, 4, 5].map(keepNext)); } finally { stackSaving = false; drawStack(); readStack(); }
}
async function keepNext() { // several cards are saved at the same time, so a big stack is safe sooner
  for (;;) {
    const c = stack.find((x) => toKeep(x) && !x.keeping); if (!c || stackLost) break;
    c.keeping = true;
    try {
      const n = c.shots.length;
      if (n === c.files.length) { if (!(await storeStack(c, c.shots))) { stackLost = true; break; } drawStack(); continue; }
      let shot;
      try { shot = { blob: await keepJpeg((await shrink(c.files[n])).canvas) }; }
      catch { if (n) { c.files.length = n; c.note = "The photo of the back couldn't be opened."; } else { c.state = "bad"; c.note = "This file couldn't be opened as a picture."; } drawStack(); continue; }
      if (!(await storeStack(c, [...c.shots, shot]))) { stackLost = true; break; }
      if (!n) c.url = URL.createObjectURL(shot.blob);
      c.shots.push(shot); drawStack();
    } finally { c.keeping = false; }
  }
}
async function readStack() {
  if (stackBusy || stackOff || (stackSaving && !stackLost)) return; stackBusy = true;
  try {
    for (;;) {
      const c = stack.find((x) => x.state === "wait" && !x.need && x.shots.length && x.shots.length === x.files.length); if (!c || (stackSaving && !stackLost)) break; // photos are saved before any more are read
      c.state = "read"; drawStack();
      try {
        const sides = []; for (const f of c.files) sides.push((await shrink(f)).canvas);
        const got = await readCard(sides[0], sides[1]); if (c.gone) continue;
        for (const k of Object.values(FIELDS)) { const v = String(got[k] ?? "").trim(); if (v) c.card[k] = v; }
        if (!c.name) c.name = c.card.player_or_character ?? "";
        c.looked = true; c.unsure = String(got.confidence ?? "").toLowerCase() !== "high";
        c.dup = cards?.find((i) => i.id !== c.item?.id && sameCard({ ...i.card, player_or_character: i.title }, c.card)) ?? null;
        await storeStack(c, c.shots); c.state = "done";
      } catch (e) {
        if (e.stop) { c.state = "wait"; stackOff = e.message; break; } // the reader's limit, or logged out: the rest would fail too
        c.looked = c.unsure = true; await storeStack(c, c.shots); c.state = "done"; c.note = e.message;
      }
      c.files = c.files.map(() => null); drawStack();
    }
  } finally { stackBusy = false; drawStack(); if (!stackOff) resumeReads(); }
}
function dropStack(c) { if (c.url) URL.revokeObjectURL(c.url); stack = stack.filter((x) => x !== c); }
async function deleteStack(c) {
  if (c.item && !confirm("Delete this card? Its photos will be deleted too. This can't be undone.")) return;
  c.gone = true; await c.queue;
  if (c.item && !(await deleteCard(c.item))) { c.gone = false; c.note = "We couldn't delete this card. Please try again."; c.drawn = ""; return drawStack(); }
  dropStack(c); drawStack();
}
function stackRow(c) {
  const now = [c.state, c.need, c.shots.length, c.files.length, !!c.failed].join();
  if (c.row && c.drawn === now) return c.row; // left alone, so a name being typed isn't wiped
  c.drawn = now;
  const pic = c.url ? el("img", { src: c.url, alt: "" }) : el("div", { className: "blank" }), kids = [], held = !toKeep(c);
  if (c.state === "done") {
    const name = el("input", { className: "field", maxLength: 200, value: c.name, placeholder: "Player or character", ariaLabel: "Player or character", oninput: () => { c.name = name.value; }, onchange: () => { if (c.name.trim()) c.unsure = false; storeStack(c, c.shots).then(() => { c.drawn = ""; drawStack(); }); } }); name.style.width = "100%";
    kids.push(name, el("p", { textContent: cardLine(c.card) }));
    if (c.note) kids.push(el("p", { textContent: c.note })); if (c.unsure || !c.name.trim()) kids.unshift(el("p", { className: "flag", textContent: c.name.trim() ? "Please double-check this card. The photo was hard to read." : "We couldn't read this one. A sleeve or glare can cause that. Type in what it is, or do it later." }));
    if (c.dup) kids.push(el("p", { textContent: "You already have this" + (c.dup.location ? " in " + c.dup.location : "") + ". Both are kept. If it's the same card, delete this one." }));
    kids.push(el("p", { textContent: held ? "Saved" : "Not saved yet" }));
  } else kids.push(el("p", { textContent: c.state === "bad" ? c.note : !held ? "Saving…" : c.need ? "Saved. Now add the back of this card." : c.state === "read" ? "Saved. Reading the details…" : "Saved. Waiting to be read." }));
  if (c.state !== "read") kids.push(el("div", { className: "acts" }, el("button", { type: "button", className: "text", textContent: "Delete", onclick: () => deleteStack(c) })));
  return c.row = el("div", { className: "item" }, pic, el("div", {}, ...kids));
}
function drawStack() {
  if ($("stack").hidden) return;
  const rows = stack.map(stackRow), box = $("stackList");
  rows.forEach((r, n) => { if (box.children[n] !== r) box.insertBefore(r, box.children[n] ?? null); }); while (box.children.length > rows.length) box.lastChild.remove();
  for (const r of document.querySelectorAll("[name=sides]")) r.disabled = !!stack.length;
  const good = stack.filter((c) => c.state !== "bad"), held = good.filter((c) => c.item && !toKeep(c)).length, left = good.filter((c) => c.state !== "done" && !c.need).length;
  $("stackSave").hidden = !stack.length; $("stackSave").disabled = good.some(toKeep);
  $("stackNote").textContent = !good.length ? "" : held + " of " + good.length + " saved in My Cards." + (left && !stackOff ? " Reading details: " + left + " to go, about 15 seconds each. You can keep adding photos." : "");
  $("stackMsg").replaceChildren(...[stackLost && message("We couldn't connect, so some photos aren't saved yet. Keep this page open and we'll keep trying.", ["Try Now", keepStack]), stackOff && message(stackOff + " Your photos are still saved.", ["Keep Reading", () => { stackOff = ""; readStack(); }]), stackStop && message(stackStop)].filter(Boolean));
}
for (const how of ["Cam", "Gal"]) {
  $("stack" + how + "Btn").onclick = () => $("stack" + how).click();
  $("stack" + how).onchange = (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) addToStack(f); };
}
$("toStack").onclick = () => openPage("stack");
$("toOne").onclick = () => openPage("add");
$("stackPlace").onchange = () => { lastPlace = $("stackPlace").value.trim(); for (const c of stack) if (c.item) storeStack(c, c.shots); };
$("stackForm").onsubmit = (e) => { e.preventDefault(); $("stackPlace").blur(); };
$("stackSave").onclick = () => { // cards still being read carry on in the background
  for (const c of stack) if (c.need) c.need = false;
  stack.filter((c) => c.state === "done" || c.state === "bad").forEach(dropStack); stackStop = stackOff = ""; readStack(); openPage("");
};
addEventListener("online", () => { keepStack(); for (const m of unsaved) if (m.failed && !m.waiting) autoSave(m); });
addEventListener("beforeunload", (e) => { if (unsaved.size || stack.some((c) => toKeep(c) || c.state === "read" || (c.state === "wait" && !stackOff))) e.preventDefault(); });

/* ---------- Rename a location, for every card in it ---------- */
$("rePlace").onclick = async () => {
  const from = $("place").value.slice(3), to = prompt("New name for location " + from + ". Every card there will be moved to it.", from)?.trim().slice(0, 120); if (!to || to === from) return;
  const { error } = await sb.from("collection_items").update({ location: to }).eq("location", from);
  if (error) { console.error(error); return alert("We couldn't rename this location. Please try again."); }
  for (const i of cards) if (i.location === from) i.location = to;
  drawList(); $("place").value = "at:" + to; drawList();
};

/* ---------- Sold and traded log ---------- */
let selling = null;
const soldKind = () => document.querySelector("[name=kind]:checked").value;
const soldBoxes = () => { const s = soldKind() === "sold"; $("soldL").textContent = s ? "Total you got, in US dollars" : "Cash you got too, in US dollars (optional)"; $("soldAmount").required = s; $("gotBox").hidden = s; };
for (const r of document.querySelectorAll("[name=kind]")) r.onchange = soldBoxes;
function openSold(item) {
  selling = item; $("soldForm").reset(); $("soldName").textContent = [item.title, cardLine(item.card)].filter(Boolean).join(", "); $("soldMsg").textContent = "";
  $("soldQty").value = 1; $("soldQty").max = item.quantity ?? 1; $("qtyBox").hidden = (item.quantity ?? 1) < 2; $("soldOn").value = localDate(Date.now()); soldBoxes(); $("soldDlg").showModal();
}
$("soldClose").onclick = () => $("soldDlg").close();
$("soldForm").onsubmit = async (e) => {
  e.preventDefault(); const item = selling, amount = $("soldAmount").value; $("soldGo").disabled = true;
  const { data: left, error } = await sb.rpc("sell_card", { p_item: item.id, p_kind: soldKind(), p_quantity: +$("soldQty").value, p_amount: amount === "" ? null : +amount, p_got: soldKind() === "traded" ? $("soldGot").value : "", p_on: $("soldOn").value, p_line: cardLine(item.card) });
  $("soldGo").disabled = false; if (error) return void ($("soldMsg").textContent = plain(error));
  if (left > 0) item.quantity = left;
  else { const paths = [item.photo_path, item.back_path].filter(Boolean); if (paths.length) sb.storage.from(BUCKET).remove(paths); cards = cards.filter((i) => i !== item); }
  $("soldDlg").close(); drawList();
};
$("toSold").onclick = () => openPage("sold");
async function showSold(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("sold").hidden = false; const box = $("soldList"); box.replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  if (!session) return box.replaceChildren(message("Log in to see your sold cards.", ["Log In", () => openDlg("login")]));
  const list = [];
  for (;;) {
    const { data, error } = await sb.from("collection_sales").select("*").order("done_on", { ascending: false }).order("id", { ascending: false }).range(list.length, list.length + 999); if (id !== run) return;
    if (error) return box.replaceChildren(message("We couldn't load your sold cards.", ["Try Again", () => showSold(id)]));
    list.push(...data); if (data.length < 1000) break;
  }
  if (!list.length) return box.replaceChildren(el("p", { textContent: "Nothing here yet. When a card leaves your collection, choose Mark as Sold on it in My Cards." }));
  const known = list.filter((x) => x.kind === "sold" && x.paid !== null), add = (l, k) => l.reduce((n, x) => n + +(x[k] ?? 0), 0), cash = (n) => (n < 0 ? "-" : "") + (usd(Math.abs(n)) ?? "$0.00"), gain = add(known, "amount") - add(known, "paid"), sold = list.filter((x) => x.kind === "sold").length;
  box.replaceChildren(el("dl", {}, row("Total received", cash(add(list, "amount"))), row(gain < 0 ? "Loss" : "Profit", known.length ? cash(gain) + (known.length < sold ? " (from the " + known.length + " of " + sold + " sales with a price paid)" : "") : "Add what you paid when you save a card to see this")),
    ...list.map((x) => el("div", { className: "offer" }, el("h3", { textContent: x.title }), el("p", { textContent: x.line }),
      el("p", { textContent: (x.kind === "sold" ? "Sold" : "Traded") + (x.quantity > 1 ? " " + x.quantity : "") + " on " + day(x.done_on + "T12:00:00") + (x.amount !== null ? " for " + cash(+x.amount) : "") + (x.got ? (x.amount !== null ? " and " : " for ") + x.got : "") + (x.paid !== null ? ". You paid " + cash(+x.paid) : "") + "." }),
      el("div", { className: "acts" }, el("button", { type: "button", className: "text", textContent: "Delete Entry", onclick: async () => { if (!confirm("Delete this entry? The card won't come back to My Cards.")) return; const { error } = await sb.from("collection_sales").delete().eq("id", x.id); if (error) alert("We couldn't delete this entry. Please try again."); else if (id === run) showSold(id); } })))));
}

/* ---------- Share a collection by link ---------- */
$("toShare").onclick = () => openPage("share");
async function showShare(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("share").hidden = false; const box = $("shareBox"); box.replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  if (!session) return box.replaceChildren(message("Log in to share your collection.", ["Log In", () => openDlg("login")]));
  const { data: d, error } = await sb.rpc("my_share"); if (id !== run) return;
  if (error) return box.replaceChildren(message("We couldn't load this page.", ["Try Again", () => showShare(id)]));
  const msg = el("p", { role: "status" }), name = el("input", { className: "field", required: true, maxLength: 40, value: d?.name ?? "", placeholder: "For example, Sam's cards", style: "width:100%;margin-top:4px" }), values = el("input", { type: "checkbox", checked: !!d?.show_values }), link = d && location.origin + location.pathname + "?share=" + d.token;
  const set = async (on) => { const { error } = await sb.rpc("set_share", { p_on: on, p_name: name.value, p_values: values.checked }); if (id !== run) return; if (error) { msg.className = "bad"; msg.textContent = plain(error); } else showShare(id); };
  const linkBox = el("input", { className: "field", readOnly: true, value: link ?? "", ariaLabel: "Link to your collection", onfocus: (e) => e.target.select() });
  box.replaceChildren(...(d ? [el("p", { textContent: "Sharing is on. Anyone with this link can see your collection." }), el("div", { className: "reply" }, linkBox, el("button", { type: "button", className: "btn main", textContent: "Copy Link", onclick: async () => { try { await navigator.clipboard.writeText(link); msg.className = ""; msg.textContent = "Link copied."; } catch { linkBox.focus(); msg.textContent = "Press Ctrl + C to copy the link."; } } }))] : [el("p", { textContent: "Sharing is off. Only you can see your collection." })]),
    el("form", { onsubmit: (e) => { e.preventDefault(); set(true); } }, el("label", { style: "display:block;margin-top:16px" }, "Name shown on the page", name), el("label", { className: "check" }, values, el("span", { textContent: "Show estimated values" })), el("button", { className: "btn" + (d ? "" : " main"), textContent: d ? "Save Changes" : "Turn On Sharing" })),
    ...(d ? [el("div", { className: "acts" }, el("button", { type: "button", className: "text", textContent: "View Shared Page", onclick: () => window.open(link, "_blank", "noopener") }), el("button", { type: "button", className: "text", textContent: "Turn Off Sharing", onclick: () => { if (confirm("Turn off sharing? This link will stop working for good. If you share again, you'll get a new one.")) set(false); } }))] : []), msg);
}
async function showShared(id, token, skip = 0) {
  $("shared").hidden = false; if (!skip) { $("sharedName").textContent = "Shared collection"; $("sharedNote").textContent = ""; $("sharedList").replaceChildren(); }
  $("sharedMore").replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  const { data: d, error } = await sb.rpc("shared_cards", { p_token: token, p_skip: skip }); if (id !== run) return;
  if (error) return $("sharedMore").replaceChildren(error.code === "P0001" ? message(error.message) : message("We couldn't load this page.", ["Try Again", () => showShared(id, token, skip)]));
  const pic = await photoLinks(d.list); if (id !== run) return;
  $("sharedName").textContent = d.name; $("sharedNote").textContent = d.total + (d.total === 1 ? " card" : " cards");
  $("sharedList").append(...d.list.map((c) => { const line = cardLine({ ...c, set: c.set_name }), q = [c.year, c.brand, c.title, c.card_number].filter(Boolean).join(" ");
    const a = el("a", { href: "?q=" + encodeURIComponent(q), onclick: (e) => { e.preventDefault(); openReport(q, null); } }); if (pic[c.photo_path]) a.append(el("img", { src: pic[c.photo_path], alt: "", loading: "lazy" }));
    a.append(el("b", { textContent: c.title + (c.quantity > 1 ? " (" + c.quantity + ")" : "") }), line, el("span", { textContent: [c.condition, c.value_high !== null && "Worth about " + range(c.value_low, c.value_high)].filter(Boolean).join(". ") })); return a; }));
  const got = skip + d.list.length; $("sharedMore").replaceChildren(...(got < d.total && d.list.length ? [el("button", { className: "btn", textContent: "Show More", onclick: () => showShared(id, token, got) })] : !d.total ? [message("No cards here yet.")] : []));
}

/* ---------- Contact the site owner, and the owner's replies ---------- */
async function showContact(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("contact").hidden = false; const box = $("contactBox");
  if (!session) return box.replaceChildren(message("Log in to send a message here, or write to cardnicheapp@gmail.com.", ["Log In", () => openDlg("login")], ["Join Free", () => openDlg("join")]));
  const text = el("textarea", { rows: 6, minLength: 3, maxLength: 2000, required: true, ariaLabel: "Your message" }), msg = el("p", { role: "status" }), send = el("button", { className: "btn main", textContent: "Send Message" });
  box.replaceChildren(el("form", { onsubmit: async (e) => {
    e.preventDefault(); send.disabled = true; const { error } = await sb.rpc("contact_owner", { p_text: text.value }); send.disabled = false; if (id !== run) return;
    msg.className = error ? "bad" : ""; msg.textContent = error ? plain(error) : "Sent. The reply will show up in your Notifications, or in your email."; if (!error) text.value = "";
  } }, text, el("div", { style: "margin-top:12px" }, send)), msg);
}
$("navContact").onclick = $("toContact").onclick = () => openPage("contact");

/* Asks the AI for a suggested reply. It only fills in the box: nothing is sent until the owner presses Send Reply. */
async function askDraft(message, notes) {
  const { data } = await sb.auth.getSession(); if (!data.session) throw new Error("Please log in again.");
  let res, out; try {
    res = await fetch(SB_URL + "/functions/v1/draft-reply", { method: "POST", headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + data.session.access_token }, body: JSON.stringify({ message, notes }) });
    out = await res.json();
  } catch { throw new Error("We couldn't reach the AI. Please try again."); }
  if (!res.ok || !out.text) throw new Error(out.error || "The AI had a problem. Please try again.");
  return out.text;
}
function replyTo(r, id) {
  const open = el("button", { className: "text", textContent: "Reply", onclick: () => {
    const text = el("textarea", { rows: 3, maxLength: 2000, required: true, ariaLabel: "Reply to " + r.email }), msg = el("p", { className: "bad", role: "alert" }), send = el("button", { className: "btn main", textContent: "Send Reply" });
    let before = null;
    const undo = el("button", { type: "button", className: "text", textContent: "Undo Draft", hidden: true, onclick: () => { text.value = before; before = null; undo.hidden = true; msg.textContent = ""; text.focus(); } });
    const ai = el("button", { type: "button", className: "btn", textContent: "Draft with AI", onclick: async () => {
      const notes = text.value; ai.disabled = send.disabled = text.disabled = true; undo.hidden = true; ai.textContent = "Writing..."; msg.textContent = "";
      try { const draft = await askDraft(r.reason, notes); if (id !== run) return; before = notes; text.value = draft; text.rows = 8; undo.hidden = false; }
      catch (e) { msg.textContent = e.message; }
      ai.disabled = send.disabled = text.disabled = false; ai.textContent = "Draft with AI"; text.focus();
    } });
    const form = el("form", { style: "flex-basis:100%", onsubmit: async (e) => {
      e.preventDefault(); if (before !== null && /\[[^\]]+\]/.test(text.value)) { msg.textContent = "Fill in or remove the part in [brackets] first."; return; }
      send.disabled = true; const { error } = await sb.rpc("admin_reply", { p_id: r.id, p_text: text.value }); send.disabled = false; if (id !== run) return;
      if (error) msg.textContent = plain(error); else showAdmin(id);
    } }, text, el("p", { className: "note", textContent: "Write it yourself, or jot a few words and let the AI turn them into a reply. Check it before you send. They'll see it in their Notifications, without your email address." }), el("div", { style: "margin-top:8px;display:flex;flex-wrap:wrap;gap:12px;align-items:center" }, send, ai, undo), msg);
    open.replaceWith(form); text.focus();
  } });
  return open;
}
async function emailAlerts(id, line) {
  const { data, error } = await sb.rpc("admin_email_on"); if (id !== run) return;
  line.textContent = error ? "Couldn't check" : data ? "On. Messages and reports are emailed to you" : "Not set up yet. Messages and reports still show up here and in your Notifications";
}

async function photoLinks(items) {
  const paths = items.map((i) => i.photo_path).filter(Boolean); if (!paths.length) return {};
  const { data } = await sb.storage.from("collection-photos").createSignedUrls(paths, 3600);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

/* Keep, sell or trade */
let listing = null;
const picked = () => document.querySelector("[name=status]:checked")?.value ?? "keep";
const priceBox = () => { $("fPrice").hidden = picked() !== "sale"; $("price").required = picked() === "sale"; };
function openList(item, done) {
  listing = { item, done }; $("listName").textContent = item.title; $("listMsg").textContent = "";
  (document.querySelector('[name=status][value="' + item.status + '"]') ?? document.querySelector('[name=status][value=keep]')).checked = true;
  $("price").value = item.asking_price ?? ""; priceBox(); $("listDlg").showModal();
}
for (const r of document.querySelectorAll("[name=status]")) r.onchange = priceBox;
$("listClose").onclick = () => $("listDlg").close();
$("listForm").onsubmit = async (e) => {
  e.preventDefault(); const { item, done } = listing, status = picked();
  const change = { status, asking_price: status === "sale" ? +$("price").value : null, listed_at: status === "keep" ? null : item.listed_at ?? new Date().toISOString() };
  const { error } = await sb.from("collection_items").update(change).eq("id", item.id);
  if (error) return void ($("listMsg").textContent = "We couldn't save that. Please try again.");
  Object.assign(item, change); $("listDlg").close(); done();
};

/* Market: every card that members have listed */
async function showMarket(id, skip = 0) {
  $("market").hidden = false; if (!skip) $("marketList").replaceChildren();
  $("marketMore").replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  const { data, error } = await sb.rpc("market_cards", { p_skip: skip });
  if (id !== run) return;
  if (error) return $("marketMore").replaceChildren(message("We couldn't load the market.", ["Try Again", () => showMarket(id, skip)]));
  const pics = await photoLinks(data); if (id !== run) return;
  $("marketList").append(...data.map((c) => {
    const line = cardLine({ ...c, set: c.set_name }), q = [c.year, c.brand, c.title, c.card_number].filter(Boolean).join(" ");
    const a = el("a", { href: "?q=" + encodeURIComponent(q), onclick: (e) => { e.preventDefault(); openListing(c, line, q, pics[c.photo_path]); } });
    if (pics[c.photo_path]) a.append(el("img", { src: pics[c.photo_path], alt: "", loading: "lazy" }));
    a.append(el("b", { textContent: c.status === "sale" ? usd(+c.asking_price) : "For trade" }), c.title, el("span", { textContent: line }));
    return a;
  }));
  $("marketMore").replaceChildren(...(data.length === 48 ? [el("button", { className: "btn", textContent: "Show More", onclick: () => showMarket(id, skip + 48) })] : !data.length && !skip ? [message("No cards are listed yet.")] : []));
}

/* One listed card: offer, card data, report, and the owner's tools */
let admin = false;
const plain = (e) => (e?.code === "P0001" ? e.message : "Something went wrong. Please try again.");
$("cardClose").onclick = () => $("cardDlg").close();
function openListing(c, line, q, pic) {
  const box = $("cardBox"), msg = el("p", { role: "alert" }), forSale = c.status === "sale";
  const act = (text, fn) => el("button", { type: "button", className: "text", textContent: text, onclick: fn });
  const tell = (text, bad) => { msg.textContent = text; msg.className = bad ? "bad" : ""; };
  const amount = el("input", { type: "number", min: "0.01", max: "9999999", step: "0.01", inputMode: "decimal", required: forSale, value: forSale ? c.asking_price : "" });
  const text = el("textarea", { rows: 3, maxLength: 1000, required: !forSale, placeholder: forSale ? "Optional" : "What would you trade for it?" });
  const go = el("button", { className: "btn main", textContent: "Send Offer" });
  const form = el("form", { onsubmit: async (e) => {
    e.preventDefault(); if (!session) { $("cardDlg").close(); return openDlg("join"); }
    go.disabled = true; const { error } = await sb.rpc("make_offer", { p_item: c.id, p_amount: amount.value ? +amount.value : null, p_message: text.value }); go.disabled = false;
    if (error) return tell(plain(error), true);
    form.replaceChildren(message("Offer sent. You'll find the seller's reply on the Offers page.", ["View Offers", () => { $("cardDlg").close(); openPage("offers"); }]));
  } }, el("label", {}, forSale ? "Your offer in US dollars" : "Cash to add, in US dollars (optional)", amount), el("label", {}, "Message to the seller", text), go);
  const run1 = async (fn, args, sure) => { if (sure && !confirm(sure)) return; const { error } = await sb.rpc(fn, args); if (error) return tell(plain(error), true); $("cardDlg").close(); openPage("market"); };
  box.replaceChildren(...(pic ? [el("img", { src: pic, alt: "Photo of the card" })] : []), el("h2", { id: "cardT", textContent: c.title }), el("p", { textContent: line }),
    el("p", { className: "worth" }, el("b", { textContent: forSale ? usd(+c.asking_price) : "For trade" })), msg,
    ...(c.mine ? [el("p", { textContent: "This is your listing. Change it in My Cards." })] : [form]),
    el("div", { className: "acts" }, act("See Card Data", () => { $("cardDlg").close(); photo = null; search(q, null); }),
      ...(c.mine ? [] : [act("Report", async () => { if (!session) { $("cardDlg").close(); return openDlg("login"); } const r = prompt("What's wrong with this listing?"); if (!r?.trim()) return; const { error } = await sb.rpc("report_member", { p_item: c.id, p_offer: null, p_reason: r }); tell(error ? plain(error) : "Thanks. The site owner will look at it.", !!error); })]),
      ...(admin ? [act("Remove Listing", () => run1("admin_remove_listing", { p_item: c.id }, "Take this card off the Market? It stays in the member's cards."))] : []),
      ...(admin && !c.mine ? [act("Block Seller", () => run1("admin_block", { p_user: null, p_item: c.id, p_block: true }, "Block this member from the Market? All their listings come down and their open offers close."))] : [])));
  $("cardDlg").showModal();
}

/* ---------- Offers and messages ---------- */
async function showOffers(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("offers").hidden = false;
  if (!session) { return $("offerList").replaceChildren(message("Log in to see your offers.", ["Log In", () => openDlg("login")])); }
  const { data, error } = await sb.rpc("my_offers"); if (id !== run) return;
  if (error) return $("offerList").replaceChildren(message("We couldn't load your offers.", ["Try Again", () => showOffers(id)]));
  if (!data.length) return $("offerList").replaceChildren(message("No offers yet. Offers you send or receive will show up here.", ["Go to Market", () => openPage("market")]));
  const NAMES = { open: "Waiting for an answer", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn" };
  $("offerList").replaceChildren(...data.map((o) => {
    const msg = el("p", { className: "bad", role: "alert" });
    const act = async (fn, args, sure) => { if (sure && !confirm(sure)) return; const { error } = await sb.rpc(fn, args); if (error) msg.textContent = plain(error); else if (id === run) showOffers(id); };
    const btn = (t, main, fn) => el("button", { className: "btn" + (main ? " main" : ""), textContent: t, onclick: fn });
    const text = el("textarea", { rows: 1, maxLength: 1000, required: true, ariaLabel: "Message", placeholder: "Write a message" });
    return el("div", { className: "offer" }, el("h3", { textContent: o.title }),
      el("p", { textContent: (o.selling ? "Someone offered you " : "You offered ") + (o.amount ? usd(+o.amount) : "a trade") + " on " + day(o.created_at) + ". " + NAMES[o.status] + "." }),
      ...(o.status === "accepted" ? [el("p", { textContent: "Use the messages below to agree on payment and shipping." })] : []),
      el("ul", { className: "msgs" }, ...o.messages.map((m) => el("li", {}, el("b", { textContent: m.mine ? "You: " : o.selling ? "Buyer: " : "Seller: " }), m.body + " ", el("span", { textContent: day(m.at) })))),
      ...(o.status === "open" || o.status === "accepted" ? [el("form", { className: "reply", onsubmit: (e) => { e.preventDefault(); if (text.value.trim()) act("send_message", { p_offer: o.id, p_body: text.value }); } }, text, el("button", { className: "btn", textContent: "Send" }))] : []),
      el("div", { className: "acts" }, ...(o.status === "open" ? (o.selling ? [btn("Accept", true, () => act("answer_offer", { p_offer: o.id, p_answer: "accepted" }, "Accept this offer? Your card will come off the Market.")), btn("Decline", false, () => act("answer_offer", { p_offer: o.id, p_answer: "declined" }))] : [btn("Withdraw Offer", false, () => act("answer_offer", { p_offer: o.id, p_answer: "withdrawn" }))]) : []),
        el("button", { className: "text", textContent: "Report", onclick: () => { const r = prompt("What happened?"); if (r?.trim()) act("report_member", { p_item: null, p_offer: o.id, p_reason: r }); } })), msg);
  }));
}

/* ---------- Notifications ---------- */
function bell(n) { $("navNotices").textContent = "Notifications" + (n ? " (" + n + ")" : ""); }
async function checkNotices() { if (!session || document.hidden) return; const { data } = await sb.rpc("my_notices"); if (data && session) bell(data.unseen); }
setInterval(checkNotices, 60000);
document.addEventListener("visibilitychange", checkNotices);
async function showNotices(id) {
  const { data: s } = await sb.auth.getSession(); session = s.session; if (id !== run) return;
  $("notices").hidden = false;
  if (!session) { return $("noticeList").replaceChildren(message("Log in to see your notifications.", ["Log In", () => openDlg("login")])); }
  const { data: d, error } = await sb.rpc("my_notices"); if (id !== run) return;
  if (error) return $("noticeList").replaceChildren(message("We couldn't load your notifications.", ["Try Again", () => showNotices(id)]));
  const GO = { wanted: "market", admin: "admin", news: "notices", chat: "chat", reply: "contact" };
  $("noticeList").replaceChildren(...(d.list.length ? d.list.map((n) => el("button", { className: "notice" + (n.seen ? "" : " new"), onclick: () => openPage(GO[n.kind] ?? "offers") }, n.body, el("span", { textContent: new Date(n.made_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) }))) : [message("Nothing yet. Offers, messages and sales will show up here.")]));
  if (d.unseen) { await sb.rpc("see_notices"); } bell(0);
}
$("wantForm").onsubmit = async (e) => {
  e.preventDefault(); const { error } = await sb.rpc("want_card", { p_words: $("wantText").value });
  if (error) return void ($("wantMsg").textContent = plain(error)); $("wantText").value = ""; showWish(run);
};
function wantButton(query) {
  const box = $("wantBox"), b = el("button", { className: "btn", textContent: "Add to Wishlist", onclick: async () => {
    if (!session) return openDlg("join");
    b.disabled = true; const { error } = await sb.rpc("want_card", { p_words: query });
    box.replaceChildren(message(error ? plain(error) : "Added to your wishlist. We'll notify you when it's listed on the Market."));
  } });
  box.replaceChildren(b, askMembers(query));
}

/* ---------- Admin: the database checks this too, so hiding the page isn't what protects it ---------- */
async function showAdmin(id) {
  $("admin").hidden = false; const box = $("adminBox"); box.replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  await sb.auth.getSession(); const [{ data: d, error }, { data: sales }] = await Promise.all([sb.rpc("admin_stats"), sb.rpc("admin_sales")]); if (id !== run) return;
  if (error) return box.replaceChildren(message("Only the site owner can see this page."));
  const act = (t, fn, args, sure) => el("button", { className: "text", textContent: t, onclick: async () => { if (sure && !confirm(sure)) return; const { error } = await sb.rpc(fn, args); if (error) alert(plain(error)); else if (id === run) showAdmin(id); } });
  const mailLine = el("span", { textContent: "Checking" }); emailAlerts(id, mailLine);
  box.replaceChildren(el("dl", { id: "stats" }, row("Members", d.members + " (" + d.new_members + " new this week)"), row("Cards in collections", d.cards), row("Listed on the Market", d.listings), row("Offers", d.offers + " (" + d.accepted + " accepted)"), row("Card searches this month", d.searches + " of about " + FREE_SEARCHES + " free (" + Math.floor(d.searches / FREE_SEARCHES * 100) + "%)"), row("Email alerts", mailLine)),
    ...messageEveryone(d.members), ...(sales ? [el("h3", { textContent: "Sales" }), el("dl", {}, row("Total sold", usd(+sales.total) ?? "$0")),
      ...sales.list.map((s) => el("p", { textContent: s.title + ": " + (s.amount ? usd(+s.amount) : "trade") + ", " + day(s.created_at) }))] : []),
    el("h3", { textContent: "Messages and reports" }),
    ...(d.reports.length ? d.reports.map((r) => el("div", { className: "offer" }, el("p", {}, el("b", { textContent: r.what }), (r.what === "Message to you" ? ". From " : ". About ") + r.email + ", " + day(r.made_at)), el("p", { textContent: r.reason }), el("div", { className: "acts" },
      ...(r.item_id ? [act("Remove Listing", "admin_remove_listing", { p_item: r.item_id }, "Take this card off the Market?")] : []), ...(r.what === "Message to you" ? [] : [act("Block Member", "admin_block", { p_user: r.about, p_item: null, p_block: true }, "Block " + r.email + " from the Market and Chat?")]), act("Mark Done", "admin_close_report", { p_id: r.id }), ...(r.what === "Message to you" ? [replyTo(r, id)] : [])))) : [el("p", { className: "note", textContent: "Nothing to look at." })]),
    el("h3", { textContent: "Blocked members" }),
    ...(d.blocked.length ? d.blocked.map((m) => el("div", { className: "offer" }, el("p", { textContent: m.email + ", blocked " + day(m.blocked_at) }), act("Unblock", "admin_block", { p_user: m.user_id, p_item: null, p_block: false }))) : [el("p", { className: "note", textContent: "Nobody is blocked." })]),
    el("p", { className: "note", textContent: "To remove a listing or block its seller, open the card on the Market page." }));
}

/* ---------- Share the site ---------- */
$("navShare").onclick = async () => {
  const url = location.origin + "/", say = $("shareNote");
  if (navigator.share) { try { await navigator.share({ title: "Card Niche", text: "Look up any trading card and keep track of your collection.", url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); say.textContent = "Link copied. Paste it into a message or post."; } catch { say.textContent = "Share this link: " + url; }
};

/* ---------- News for the owner: new members, and card searches running low. Only the owner's account can load these numbers. ---------- */
const FREE_SEARCHES = 330, WARN_AT = [90, 75, 50]; // percent used
let newsChecked = false;
async function ownerNews() {
  if (newsChecked) return; newsChecked = true;
  const { data: d } = await sb.rpc("admin_stats"); if (!d || !admin) { newsChecked = false; return; }
  const month = new Date().toISOString().slice(0, 7); let old = null;
  try { old = JSON.parse(localStorage.getItem("cardniche-owner")); } catch { /* start fresh */ }
  const pct = Math.floor(d.searches / FREE_SEARCHES * 100), level = WARN_AT.find((w) => pct >= w) ?? 0, warned = old?.month === month ? old.level : 0, joined = old ? d.members - old.members : 0, lines = [];
  if (joined > 0) lines.push(joined + (joined === 1 ? " new member has" : " new members have") + " joined since you last checked. You have " + d.members + " in total.");
  if (level > warned) lines.push("Card searches: " + d.searches + " of about " + FREE_SEARCHES + " free ones used this month (" + pct + "%)." + (level >= 90 ? " They're about to run out, so decide soon whether to pay for more." : ""));
  const save = () => { try { localStorage.setItem("cardniche-owner", JSON.stringify({ members: d.members, month, level: Math.max(level, warned) })); } catch { /* shows again next time */ } };
  if (!lines.length) return save();
  const box = $("ownerNews"), hide = () => { save(); box.hidden = true; };
  box.replaceChildren(...lines.map((t) => el("p", { textContent: t })), el("button", { type: "button", className: "btn", textContent: "See Admin", onclick: () => { hide(); openPage("admin"); } }), " ", el("button", { type: "button", className: "text", textContent: "Got It", onclick: hide }));
  box.hidden = false;
}

/* ---------- Accounts ---------- */
let mode = "login";
const MODES = {
  login: ["Log in", "Log In", "Forgot password?"],
  join: ["Join free", "Join Free", "I already have an account"],
  forgot: ["Reset your password", "Email Me a Link", "Back to log in"],
  reset: ["Choose a new password", "Save Password", ""],
};
function openDlg(m) {
  mode = m; const [t, b, s] = MODES[m];
  $("dlgT").textContent = t; $("go").textContent = b; $("swap").textContent = s; $("swap").hidden = !s;
  $("fEmail").hidden = m === "reset"; $("fPass").hidden = m === "forgot"; $("fJoin").hidden = $("fTerms").hidden = m !== "join";
  $("email").required = m !== "reset"; $("pass").required = m !== "forgot"; for (const r of document.querySelectorAll("[name=data]")) { r.required = m === "join"; r.checked = false; }
  $("passL").textContent = m === "login" ? "Password" : "Password (6 characters or more)";
  $("pass").autocomplete = m === "login" ? "current-password" : "new-password"; $("pass").value = "";
  note(""); showPass(false); $("go").hidden = false; if (!$("dlg").open) $("dlg").showModal();
}
const note = (t, bad) => { $("msg").textContent = t; $("msg").className = bad ? "bad" : ""; };
$("login").onclick = () => openDlg("login");
$("join").onclick = () => openDlg("join");
$("close").onclick = () => $("dlg").close();
$("swap").onclick = () => openDlg(mode === "login" ? "forgot" : "login");
$("logout").onclick = async () => {
  const { error } = await sb.auth.signOut({ scope: "local" });
  if (error && session) { Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k)); location.reload(); }
};
$("auth").onsubmit = async (e) => {
  e.preventDefault(); note(""); $("go").disabled = true;
  const email = $("email").value.trim(), password = $("pass").value, back = location.origin + location.pathname;
  try {
    let r;
    if (mode === "login") r = await sb.auth.signInWithPassword({ email, password });
    if (mode === "join") r = await sb.auth.signUp({ email, password, options: { emailRedirectTo: back, data: { agreed_fee: false, data_sharing: document.querySelector("[name=data]:checked").value } } });
    if (mode === "forgot") r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back });
    if (mode === "reset") r = await sb.auth.updateUser({ password });
    if (r.error && mode === "forgot") { $("go").hidden = true; return note("We couldn't email that address a reset link. Write to cardnicheapp@gmail.com from the email you joined with and we'll get you back in.", true); }
    if (r.error && mode === "join" && (r.error.status >= 500 || r.error.code === "unexpected_failure")) return note("Something went wrong on our side. Please try again, or write to cardnicheapp@gmail.com.", true);
    if (r.error) return note(r.error.code === "invalid_credentials" ? "That email and password don't match a Card Niche account. Use the eye to check your password, or choose Forgot password." : r.error.message, true);
    if (mode === "join" && !r.data.session) { $("go").hidden = true; return note("Check your email and click the link to finish joining. Then come back and log in."); }
    if (mode === "forgot") { $("go").hidden = true; return note("If that email has an account, a reset link is on its way. Nothing after a few minutes? Check spam, or write to cardnicheapp@gmail.com from the email you joined with."); }
    $("dlg").close();
  } catch { note("We couldn't connect. Please try again.", true); }
  finally { $("go").disabled = false; }
};
let member; // whose cards are on screen
/* The old address sends the member's login along, so they don't have to log in again. It is only taken from the old address itself. */
async function comeOver(from = document.referrer) {
  const token = location.hash.startsWith("#handoff=") ? decodeURIComponent(location.hash.slice(9)) : "";
  if (token && from.startsWith("https://cardniche.netlify.app")) {
    const { data, error } = await sb.auth.refreshSession({ refresh_token: token }).catch((error) => ({ error }));
    if (error?.name === "AuthRetryableFetchError") return $("landing").prepend(message("We couldn't connect. Check your signal and try again.", ["Try Again", () => location.reload()])); // the login is still in the address, so nothing is lost
    if (data?.session) return history.replaceState(history.state, "", location.pathname + location.search);
  }
  if (location.hash.startsWith("#handoff=")) history.replaceState(history.state, "", location.pathname + location.search);
  openDlg("login"); note("Card Niche has a new address. Log in once with the same email and password, and your cards will be here.");
}
sb.auth.onAuthStateChange((ev, s) => {
  session = s;
  $("login").hidden = $("join").hidden = !!s; $("logout").hidden = $("navMine").hidden = $("navAdd").hidden = $("navOffers").hidden = $("navNotices").hidden = $("navChat").hidden = $("navWish").hidden = !s;
  if (!s) { admin = newsChecked = false; $("navAdmin").hidden = $("ownerNews").hidden = true; } else setTimeout(async () => { const { data } = await sb.rpc("is_admin"); admin = data === true; $("navAdmin").hidden = !admin; checkNotices(); if (admin) ownerNews(); }, 0); $("who").textContent = s?.user?.email ? "Logged in as " + s.user.email : "";
  if (ev === "PASSWORD_RECOVERY") openDlg("reset");
  if (ev === "INITIAL_SESSION" && new URLSearchParams(location.search).has("moved")) { // sent here from the old address
    const u = new URL(location.href); u.searchParams.delete("moved"); history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    if (!s) setTimeout(comeOver, 0); else if (location.hash.startsWith("#handoff=")) history.replaceState(history.state, "", location.pathname + location.search);
  }
  const now = s?.user?.id ?? null, changed = member !== undefined && member !== now;
  member = now;
  if (!changed) return; // this also fires when the browser tab is opened again
  cards = loading = null; onlyFlagged = false; for (const m of unsaved) m.gone = true; unsaved.clear(); stack.forEach((c) => { c.gone = true; dropStack(c); }); stackStop = stackOff = ""; lastPlace = ""; pics.clear(); notes.clear(); reports.clear(); $("q").value = "";
  setTimeout(() => { const p = waiting; if (now) showPage(history.state); else openPage(""); if (now && p) photoSearch(p); }, 0);
});
function showPass(on) {
  $("pass").type = on ? "text" : "password"; $("eye").setAttribute("aria-pressed", on);
  $("eye").ariaLabel = $("eye").title = on ? "Hide password" : "Show password";
}
$("eye").onclick = () => { showPass($("pass").type === "password"); $("pass").focus(); };
$("dlg").addEventListener("close", () => { if ($("dlg").open) return; showPass(false); $("pass").value = ""; }); // can arrive late, after the box was opened again
$("landJoin").onclick = () => openDlg("join");
for (const b of document.querySelectorAll("#tryRow .try")) b.onclick = () => { snap = null; openReport(b.textContent, null); };
$("landLogin").onclick = () => openDlg("login");
showPage(null);

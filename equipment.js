const kinds = [
  ["all", "全部"], ["item", "商店大件"], ["antique", "古董"],
  ["component", "中间件"], ["lto", "限时特惠"],
];
const namesByKind = Object.fromEntries(kinds);
namesByKind.lto_only = "限时特惠";
const itemAliases = {
  item_mage_slayer: "法克 原版法克 原版法师克星",
  item_black_king_bar: "BKB 黑黄杖 黑皇",
  item_mask_of_madness: "疯脸 疯面",
  item_greater_crit: "大炮 大暴击",
  item_pipe: "烟斗 笛子",
  item_crimson_guard: "赤红甲 赤红",
  item_assault: "强袭 强袭甲",
  item_dc_ballista: "弩 弩车",
  item_dc_arcanists_armor: "奥术甲 奥术衣",
  item_wind_waker: "大吹风 大风杖",
  item_cyclone: "吹风 风杖",
  item_hurricane_pike: "大推推",
  item_force_staff: "推推",
  item_dc_force_boots: "大推推鞋",
  item_ultimate_scepter: "A杖 a杖 神杖",
  item_aghanims_shard: "A晶 魔晶",
  item_satanic: "撒旦",
  item_shivas_guard: "希瓦 冰甲",
  item_dc_vindicators_axe: "复仇斧 复仇者斧",
};
const heroAliases = {
  gyrocopter: "飞机 直升机", sniper: "火枪 火枪手", hoodwink: "松鼠 小松鼠",
  shredder: "伐木 伐木机", dark_seer: "黑贤", axe: "斧子", largo: "蛤蟆 朗狗",
  snapfire: "老奶 老奶奶", windrunner: "风行", dawnbreaker: "破晓",
  rubick: "拉比克", arc_warden: "电狗", spirit_breaker: "白牛", ursa: "拍拍熊",
  legion_commander: "军团", keeper_of_the_light: "光法", phantom_assassin: "幻刺", muerta: "奶绿",
};
const featured = ["item_mage_slayer", "item_dc_ballista", "item_radiance", "item_pipe",
  "item_mask_of_madness", "item_dc_arcanists_armor", "item_black_king_bar", "item_satanic"];
const sorts = ["relevance", "price-up", "price-down", "coverage"];
const pageSize = 24;
const number = new Intl.NumberFormat("zh-CN");
const $ = (id) => document.getElementById(id);
const asText = (v) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const compact = (v) => String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const tokens = (v) => v.trim().split(/\s+/).map(compact).filter(Boolean);
const aliases = (text) => (text || "").split(" ").map(compact).filter(Boolean);
const currency = (cost) => Number.isFinite(cost) && cost > 0 ? number.format(cost) + " 金" : "—";
const button = (label, action, value = "", classes = "secondary", extra = "") =>
  '<button type="button" class="' + classes + '" data-action="' + action +
  '" data-value="' + asText(value) + '" ' + extra + '>' + asText(label) + '</button>';
const pressed = (value) => 'aria-pressed="' + Boolean(value) + '"';

let data;
let state;
let itemById;
let heroById;
let components;
let regular;
let searches;
let currentItems = [];
let limit = pageSize;
let mobileOpen = false;

function readState() {
  const q = new URLSearchParams(location.search);
  const id = q.get("item") || "";
  const hero = q.get("hero") || "";
  return {
    mode: q.get("mode") === "hero" ? "hero" : "item",
    q: q.get("q") || "",
    heroQ: q.get("heroQ") || "",
    kind: kinds.some(([key]) => key === q.get("kind")) ? q.get("kind") : "all",
    sort: sorts.includes(q.get("sort")) ? q.get("sort") : "relevance",
    item: components.has(id) ? id : "",
    hero: heroById.has(hero) ? hero : "",
    heroFilter: heroById.has(q.get("for")) ? q.get("for") : "",
    pins: [...new Set((q.get("compare") || "").split(",").filter(key => itemById.has(key)))],
    special: q.get("special") === "1",
  };
}

function writeState(method = "replaceState") {
  const p = new URLSearchParams();
  if (state.mode === "hero") p.set("mode", state.mode);
  for (const key of ["q", "heroQ", "item", "hero"]) if (state[key]) p.set(key, state[key]);
  if (state.heroFilter) p.set("for", state.heroFilter);
  if (state.kind !== "all") p.set("kind", state.kind);
  if (state.sort !== "relevance") p.set("sort", state.sort);
  if (state.pins.length) p.set("compare", state.pins.join(","));
  if (state.special && state.pins.length) p.set("special", "1");
  const next = location.pathname + (p.size ? "?" + p.toString() : "") + location.hash;
  if (next !== location.pathname + location.search + location.hash) history[method](null, "", next);
}

function thumb(entry, eager = false) {
  const src = /^art\/[\w/.-]+$/.test(entry.icon || "") ? asText(entry.icon) : "";
  return '<span class="thumb" aria-hidden="true" data-initial="' + asText(entry.cn?.[0] || "+") + '">' +
    (src ? '<img src="' + src + '" alt="" ' + (eager ? "" : 'loading="lazy" ') + 'decoding="async">' : "") +
    "</span>";
}

function collectionEntry(id) { return components.get(id) || {id, cn: id}; }
function coverage(item) { return regular.get(item.id)?.size || 0; }
function hasSpecial(item, slug) { return Boolean(item.lto_global || item.lto_upgrade_heroes?.[slug]); }
function inHeroPool(item, slug, includeSpecial) {
  return regular.get(item.id)?.has(slug) || (includeSpecial && hasSpecial(item, slug));
}
function reaches(item, slug) {
  if (item.direct_heroes?.includes(slug)) return item.kind === "antique" ? "古董池" : "商店直出";
  if (item.via_heroes?.[slug]?.length) {
    return item.via_heroes[slug].map(id => collectionEntry(id).cn).join("、") + "的配方带出";
  }
  if (item.lto_upgrade_heroes?.[slug]) return "特惠升阶 · " + collectionEntry(item.lto_upgrade_heroes[slug]).cn;
  return item.lto_global ? "全员限时特惠" : "";
}

function itemSearch(item) {
  const main = [item.cn, item.en, item.id].map(compact).concat(aliases(itemAliases[item.id]));
  const related = (item.recipes || []).flatMap(recipe => recipe.comps)
    .flatMap(id => {
      const e = collectionEntry(id);
      return [compact(e.cn), compact(e.en), ...aliases(itemAliases[id])];
    });
  return {main, related};
}

function searchScore(entry, words, query) {
  if (!words.length) return 1;
  if (entry.main.includes(query)) return 8;
  if (entry.main.some(v => v.startsWith(query))) return 6;
  if (words.every(word => entry.main.some(v => v.includes(word)))) return 4;
  return words.every(word => [...entry.main, ...entry.related].some(v => v.includes(word))) ? 2 : 0;
}

function findEquipment() {
  const words = tokens(state.q);
  const query = compact(state.q);
  return data.shop_matrix.items.map((item, index) => ({
    item, index, score: searchScore(searches.get(item.id), words, query),
    featured: featured.indexOf(item.id) === -1 ? featured.length : featured.indexOf(item.id),
  })).filter(({item, score}) => score &&
    (state.kind === "all" || (state.kind === "lto" ? item.lto_global : item.kind === state.kind)) &&
    (!state.heroFilter || inHeroPool(item, state.heroFilter, true)))
    .sort((a, b) => {
      switch (state.sort) {
        case "price-up": return (a.item.cost || Infinity) - (b.item.cost || Infinity) || a.index - b.index;
        case "price-down": return (b.item.cost || 0) - (a.item.cost || 0) || a.index - b.index;
        case "coverage": return coverage(b.item) - coverage(a.item) || a.index - b.index;
        default: return b.score - a.score || a.featured - b.featured || a.index - b.index;
      }
    }).map(x => x.item);
}

function findHeroes() {
  const words = tokens(state.heroQ);
  return data.heroes.filter(hero => {
    const index = [hero.cn, hero.en, hero.slug].map(compact).concat(aliases(heroAliases[hero.slug]));
    return words.every(word => index.some(value => value.includes(word)));
  });
}

function itemRow(item, current) {
  const pinned = state.pins.includes(item.id);
  const rowMeta = [namesByKind[item.kind], coverage(item) ? coverage(item) + " 位常规可买" : "",
    item.lto_global ? "全员限时" : ""].filter(Boolean).join(" · ");
  return '<div class="item-row"><button class="row-main" type="button" data-action="item" data-value="' +
    asText(item.id) + '" ' + pressed(current) + '>' + thumb(item) +
    '<span><span class="row-name">' + asText(item.cn) + '</span><span class="row-meta">' +
    asText(rowMeta) + '</span></span><span class="price">' + currency(item.cost) + "</span></button>" +
    button(pinned ? "✓" : "+", "pin", item.id, "icon-button",
      pressed(pinned) + ' aria-label="' + asText((pinned ? "移除对比 " : "加入对比 ") + item.cn) + '"') + "</div>";
}

function heroRow(hero, current) {
  return '<div class="item-row hero-row"><button class="row-main" type="button" data-action="hero" data-value="' +
    asText(hero.slug) + '" ' + pressed(current) + '>' + thumb(hero) + '<span><span class="row-name">' +
    asText(hero.cn) + '</span><span class="row-meta">' + asText(hero.en) +
    '</span></span><span class="count">' + (hero.shop_items || []).length + " 件大件</span></button></div>";
}

function part(id, note = "", stock = false) {
  const item = collectionEntry(id);
  return '<button type="button" class="recipe-part" data-action="item" data-value="' + asText(id) + '">' +
    thumb(item) + '<span>' + asText(item.cn) + (note ? '<small class="row-meta">' + asText(note) + '</small>' : "") +
    '</span>' + (stock ? '<span class="price">' + currency(item.cost) + '</span>' : "") + "</button>";
}

function heroPill(hero, note = "") {
  return '<button type="button" class="hero-pill" data-action="hero" data-value="' + asText(hero.slug) +
    '">' + asText(hero.cn) + (note ? "<small>" + asText(note) + "</small>" : "") + "</button>";
}

function panel(title, count, body) {
  return '<section class="detail-section"><h3 class="section-title">' + title +
    (count === null ? "" : "<small>" + count + "</small>") + "</h3>" + body + "</section>";
}

function equipmentDetail(item) {
  const pins = state.pins.includes(item.id);
  const full = itemById.get(item.id);
  const header = '<div class="detail-header">' + thumb(item, true) + "<div><h2>" + asText(item.cn) +
    "</h2><p class=\"row-meta\">" + asText([item.en, namesByKind[item.kind], currency(item.cost)].filter(Boolean).join(" · ")) +
    "</p></div>" + (full ? button(pins ? "✓ 已加入对比" : "＋ 加入对比", "pin", item.id, "secondary", pressed(pins)) : "") + "</div>";
  const recipes = (item.recipes || []).map(route => {
    const parts = route.comps.map(id => part(id));
    if (route.scroll_cost > 0) parts.push('<span class="caption">卷轴 ' + currency(route.scroll_cost) + "</span>");
    return '<div class="recipe">' + parts.join('<span class="recipe-plus" aria-hidden="true">+</span>') + "</div>";
  }).join("");
  const usedBy = (item.builds_into || []).map(id => part(id)).join("");
  let access = "";
  if (full) {
    const direct = data.heroes.filter(h => full.direct_heroes?.includes(h.slug));
    const via = data.heroes.filter(h => !full.direct_heroes?.includes(h.slug) && full.via_heroes?.[h.slug]?.length);
    const upgrade = data.heroes.filter(h => full.lto_upgrade_heroes?.[h.slug]);
    const group = (label, heroes, withReason = false) => heroes.length ?
      '<h4 class="route-title">' + label + '</h4><div class="hero-list">' +
      heroes.map(hero => heroPill(hero, withReason ? reaches(full, hero.slug) : "")).join("") + "</div>" : "";
    access = group(full.kind === "antique" ? "古董池" : "商店直出", direct) +
      group("由合成路线带出", via, true) + group("限时升阶", upgrade, true);
    if (full.lto_global) access += '<p class="caption">限时特惠槽有机会为任意英雄刷出这件装备。</p>';
    if (!access) access = '<p class="caption">暂无已记录的获取来源。</p>';
    if (full.id === "item_mage_slayer") {
      access += '<p class="caption">额外路线：限时特惠买到猎鹰战刃后，可沿亲王短刀配方查原版法师克星。该路线不计入常规英雄名单。</p>';
    }
  }
  return header + (full ? panel("哪些英雄能买", coverage(full) + " 位常规可买", access) : "") +
    panel("合成配方", null, recipes || '<p class="caption">当前数据没有合成配方。</p>') +
    (usedBy ? panel("可以合成", null, '<div class="recipe">' + usedBy + "</div>") : "");
}

function heroStock(hero) {
  const list = data.shop_matrix.items;
  const section = (name, items, open = false) => items.length ?
    '<details class="stock-group detail-section" ' + (open ? "open" : "") + '><summary>' +
      name + ' <span class="count">' + items.length + ' 件</span></summary><div class="hero-stock">' +
      items.map(i => part(i.id, reaches(i, hero.slug), true)).join("") + "</div></details>" : "";
  return '<div class="detail-header">' + thumb(hero, true) + '<div><h2>' + asText(hero.cn) +
    '</h2><span class="row-meta">' + asText(hero.en) + '</span></div></div>' +
    '<p class="caption">点装备查看合成和其他可买英雄。 <a href="catalog.html?hero=' +
    encodeURIComponent(hero.slug) + '#catalog">查该英雄技能与纪念品</a></p>' +
    section("商店大件", (hero.shop_items || []), true) +
    section("可合古董", (hero.shop_antiques || []), true) +
    section("由配方带出", list.filter(i => i.via_heroes?.[hero.slug]?.length)) +
    section("限时升阶", list.filter(i => i.lto_upgrade_heroes?.[hero.slug])) +
    section("全员限时特惠", list.filter(i => i.lto_global));
}

function compare() {
  if (!state.pins.length) return "";
  const selected = state.pins.map(id => itemById.get(id));
  const matching = data.heroes.filter(h => selected.every(i => inHeroPool(i, h.slug, state.special)));
  const allowSpecial = selected.some(i => i.lto_global || Object.keys(i.lto_upgrade_heroes || {}).length);
  return '<section class="comparison" aria-label="装备对比"><div class="comparison-head"><h2>已选 ' +
    selected.length + " 件装备</h2>" + button("清空对比", "clear-pins", "", "text-button") +
    '</div><div class="pins">' + selected.map(i => button(i.cn + " ×", "pin", i.id, "pin",
      'aria-label="' + asText("移除对比 " + i.cn) + '"')).join("") + "</div>" +
    (allowSpecial ? '<label class="check"><input type="checkbox" id="special" ' +
      (state.special ? "checked" : "") + "> 计入限时特惠和升阶</label>" : "") +
    '<p class="caption" aria-live="polite">' +
    (selected.length === 1 ? "再选一件装备，即可查看共同可买英雄。" :
      matching.length ? matching.length + " 位英雄可买齐" :
      "这组装备没有共同可买的英雄。可移除一件后再查。") + "</p>" +
    (selected.length > 1 && matching.length ?
      '<div class="hero-list">' + matching.map(h => heroPill(h)).join("") + "</div>" : "") + "</section>";
}

function render() {
  const byHero = state.mode === "hero";
  const searched = byHero ? state.heroQ : state.q;
  const field = $("search");
  if (field.value !== searched) field.value = searched;
  field.placeholder = byHero ? "搜英雄，如飞机、火枪、Gyrocopter" : "搜中文、英文或绰号，如法克、BKB、疯脸";
  $("search-label").textContent = byHero ? "搜索英雄" : "搜索装备";
  $("clear-query").hidden = !searched;
  $("equipment-filters").hidden = byHero;
  $("hero-filter").value = state.heroFilter;
  $("sort").value = state.sort;
  $("reset").hidden = !state.q && state.kind === "all" && !state.heroFilter && state.sort === "relevance";
  for (const el of document.querySelectorAll('[data-action="mode"]')) {
    el.setAttribute("aria-pressed", String(el.dataset.value === state.mode));
  }
  $("kinds").innerHTML = kinds.map(([key, name]) => button(name, "kind", key, "", pressed(state.kind === key))).join("");
  $("results-title").textContent = byHero ? "英雄列表" : "装备列表";
  currentItems = byHero ? findHeroes() : findEquipment();
  const view = byHero ? heroById.get(state.hero) || currentItems[0] : components.get(state.item) || currentItems[0];
  $("status").textContent = currentItems.length + (byHero ? " 位英雄" : " 件装备");
  const rows = byHero ? currentItems.map(h => heroRow(h, h.slug === view?.slug)) :
    currentItems.slice(0, limit).map(i => itemRow(i, i.id === view?.id));
  if (rows.length === 0) {
    rows.push('<div class="empty"><p>没有匹配的' + (byHero ? "英雄" : "装备") + "。</p>" +
      button(byHero ? "清除搜索" : "清除筛选", byHero ? "clear-query" : "reset") + "</div>");
  } else if (rows.length < currentItems.length) {
    rows.push(button("显示更多装备", "more", "", "secondary load-more"));
  }
  $("rows").innerHTML = rows.join("");
  $("comparison").innerHTML = compare();
  const openCompare = $("open-compare");
  openCompare.hidden = !state.pins.length;
  openCompare.textContent = "对比 " + state.pins.length + " 件";
  $("detail-content").innerHTML = view ? (byHero ? heroStock(view) : equipmentDetail(view)) :
    '<p class="caption">选择一条结果查看详情。</p>';
  $("detail").dataset.mobileOpen = String(mobileOpen);
}

function navigateDetail() {
  if (matchMedia("(max-width: 800px)").matches) {
    $("detail").focus({preventScroll: true});
    $("detail").scrollIntoView({block: "start"});
  }
}

function update({push = false, open = false} = {}) {
  if (open) mobileOpen = true;
  writeState(push ? "pushState" : "replaceState");
  render();
  if (open) navigateDetail();
}

function select(action, id) {
  if (action === "item" && components.has(id)) {
    state.mode = "item";
    state.item = id;
  } else if (action === "hero" && heroById.has(id)) {
    state.mode = "hero";
    state.hero = id;
  } else return;
  update({push: true, open: true});
}

$("main").addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  const {action, value} = trigger.dataset;
  if (action === "retry") { location.reload(); return; }
  if (!state) return;
  switch (action) {
    case "item":
    case "hero":
      select(action, value);
      if (!matchMedia("(max-width: 800px)").matches && !trigger.isConnected) {
        $("detail").focus({preventScroll: true});
      }
      break;
    case "mode":
      if (state.mode === value) return;
      state.mode = value;
      mobileOpen = false;
      limit = pageSize;
      update({push: true});
      break;
    case "kind":
      state.kind = value;
      state.item = "";
      mobileOpen = false;
      limit = pageSize;
      update();
      $("kinds").querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
      break;
    case "pin": {
      const fromRow = Boolean(trigger.closest(".item-row"));
      const wasPinned = state.pins.includes(value);
      state.pins = wasPinned ? state.pins.filter(id => id !== value) : [...state.pins, value];
      if (!state.pins.length) state.special = false;
      update({open: !wasPinned && (state.pins.length > 1 || !fromRow)});
      if (!matchMedia("(max-width: 800px)").matches) {
        const area = fromRow ? $("rows") : $("detail");
        Array.from(area.querySelectorAll('[data-action="pin"]'))
          .find(el => el.dataset.value === value)?.focus({preventScroll: true});
      }
      break;
    }
    case "open-compare":
      mobileOpen = true;
      render();
      $("detail").focus({preventScroll: true});
      $("comparison").scrollIntoView({block: "nearest"});
      break;
    case "clear-pins":
      state.pins = [];
      state.special = false;
      update();
      $("detail").focus({preventScroll: true});
      break;
    case "reset":
      Object.assign(state, {q: "", kind: "all", heroFilter: "", sort: "relevance", item: ""});
      limit = pageSize;
      mobileOpen = false;
      update();
      $("search").focus({preventScroll: true});
      break;
    case "clear-query":
      if (state.mode === "hero") Object.assign(state, {heroQ: "", hero: ""});
      else Object.assign(state, {q: "", item: ""});
      limit = pageSize;
      mobileOpen = false;
      update();
      $("search").focus({preventScroll: true});
      break;
    case "more":
      limit += pageSize;
      render();
      $("rows").querySelectorAll(".row-main")[limit - pageSize]?.focus();
      break;
    case "back-results":
      mobileOpen = false;
      render();
      $("results").scrollIntoView({block: "start"});
      $("rows").querySelector('.row-main[aria-pressed="true"]')?.focus({preventScroll: true});
      break;
  }
});

$("search").addEventListener("input", e => {
  if (!state || e.isComposing) return;
  if (state.mode === "hero") Object.assign(state, {heroQ: e.target.value, hero: ""});
  else Object.assign(state, {q: e.target.value, item: ""});
  limit = pageSize;
  mobileOpen = false;
  update();
});
$("search").addEventListener("compositionend", e => e.target.dispatchEvent(new Event("input")));
$("search").addEventListener("keydown", e => {
  if (e.isComposing || !state) return;
  if (e.key === "Enter" && currentItems[0]) {
    e.preventDefault();
    if (state.mode === "hero") select("hero", currentItems[0].slug);
    else select("item", currentItems[0].id);
  }
});
$("main").addEventListener("change", e => {
  if (!state) return;
  if (e.target.id === "special") {
    state.special = e.target.checked;
    update();
    $("special")?.focus({preventScroll: true});
  }
  if (e.target.id === "hero-filter" || e.target.id === "sort") {
    state[e.target.id === "sort" ? "sort" : "heroFilter"] = e.target.value;
    state.item = "";
    limit = pageSize;
    mobileOpen = false;
    update();
  }
});
document.addEventListener("keydown", e => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey ||
      e.target.matches?.("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  $("search").focus();
});
window.addEventListener("popstate", () => {
  if (!data || !state) return;
  state = readState();
  mobileOpen = Boolean(state.item || state.hero || state.pins.length > 1);
  limit = pageSize;
  render();
});
document.addEventListener("error", (e) => {
  if (!(e.target instanceof HTMLImageElement) || !e.target.closest(".thumb")) return;
  const src = e.target.getAttribute("src");
  if (src?.startsWith("art/")) e.target.src = "https://dota2midway.site/" + src;
  else e.target.remove();
}, true);

async function loadCatalog() {
  $("search").disabled = true;
  try {
    const response = await fetch("catalog.json");
    if (!response.ok) throw new Error("Catalog fetch failed");
    data = await response.json();
    itemById = new Map(data.shop_matrix.items.map(i => [i.id, i]));
    heroById = new Map(data.heroes.map(h => [h.slug, h]));
    components = new Map([
      ...Object.entries(data.shop_matrix.comp_meta).map(([id, item]) => [id, {...item, id}]),
      ...itemById,
    ]);
    regular = new Map(data.shop_matrix.items.map(i => [
      i.id, new Set([...(i.direct_heroes || []), ...Object.keys(i.via_heroes || {})]),
    ]));
    searches = new Map(data.shop_matrix.items.map(item => [item.id, itemSearch(item)]));
    state = readState();
    mobileOpen = Boolean(state.item || state.hero || state.pins.length > 1);
    $("hero-filter").innerHTML = '<option value="">所有英雄</option>' + data.heroes.map(h =>
      '<option value="' + asText(h.slug) + '">' + asText(h.cn) + "</option>").join("");
    $("version").textContent = "版本 " + data.version;
    $("snapshot").textContent = data.date + " 数据快照 · " + itemById.size + " 件装备";
    $("search").disabled = false;
    render();
  } catch {
    $("status").textContent = "数据加载失败";
    $("rows").innerHTML = '<div class="empty"><p>无法读取装备数据。</p>' + button("重新加载", "retry") + "</div>";
  }
}

loadCatalog();

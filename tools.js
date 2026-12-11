const $ = id => document.getElementById(id);
const tool = $("tool");
const escape = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const normalized = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const words = value => value.trim().split(/\s+/).map(normalized).filter(Boolean);
const textOnly = value => String(value ?? "").replace(/<[^>]*>/g, "");
const marked = yes => 'aria-pressed="' + Boolean(yes) + '"';
const isSmall = () => matchMedia("(max-width: 800px)").matches;
const price = amount => Number.isFinite(amount) && amount > 0 ? amount.toLocaleString("zh-CN") + " 金" : "";
const opt = (value, label) => '<option value="' + escape(value) + '">' + escape(label) + '</option>';
const sub = (title, body) => '<section class="detail-section"><h3 class="section-title">' +
  escape(title) + "</h3>" + body + "</section>";
const button = (label, action, value = "", classes = "secondary", extra = "") =>
  '<button type="button" class="' + classes + '" data-action="' + action + '" data-value="' +
  escape(value) + '" ' + extra + '>' + escape(label) + "</button>";
const empty = message => '<p class="empty">' + escape(message) + "</p>";
const url = (file, params) => file + "?" + new URLSearchParams(params);
const image = (record, size = "") => {
  const src = /^art\/[\w/.-]+$/.test(record?.icon || "") ? escape(record.icon) : "";
  return '<span class="thumb ' + size + '" aria-hidden="true" data-initial="' +
    escape((record?.title || record?.cn || "")[0] || "·") + '">' +
    (src ? '<img src="' + src + '" alt="" loading="lazy" decoding="async">' : "") + "</span>";
};
function searchField(id, label, placeholder) {
  return '<div class="search-wrap"><span class="search-icon" aria-hidden="true"></span><label class="sr-only" for="' +
    id + '">' + label + '</label><input type="search" id="' + id + '" placeholder="' +
    placeholder + '" autocomplete="off" enterkeyhint="search"><kbd aria-hidden="true">/</kbd></div>';
}
function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback; } catch { return fallback; }
}
function writeLocal(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function setURL(values, method) {
  const p = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== "" && value != null) p.set(key, value); });
  const next = location.pathname + (p.size ? "?" + p : "");
  if (next !== location.pathname + location.search + location.hash) history[method](null, "", next);
}
function focusDetail(id) {
  const detail = $(id);
  detail.focus({preventScroll: true});
  if (isSmall()) detail.scrollIntoView({block: "start"});
}
function findAction(root, action, value) {
  return Array.from(root.querySelectorAll("[data-action]")).find(el =>
    el.dataset.action === action && el.dataset.value === String(value));
}
async function getJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}
document.addEventListener("error", e => {
  if (!(e.target instanceof HTMLImageElement) || !e.target.closest(".thumb")) return;
  const src = e.target.getAttribute("src");
  if (src?.startsWith("art/")) e.target.src = "https://dota2midway.site/" + src;
  else e.target.remove();
}, true);
document.addEventListener("keydown", e => {
  if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey &&
      !e.target.matches?.("input, textarea, select, [contenteditable]")) {
    const field = document.querySelector("main input[type='search']");
    if (field) { e.preventDefault(); field.focus(); }
  }
});

function catalog(data) {
  const categories = new Map([
    ["", "全部"], ["hero", "英雄技能"], ["relic", "纪念品"], ["antique", "古董"],
    ["souvenir", "纪念品强化"], ["item", "物品与镶孔"], ["event", "奇遇"], ["elite", "高难词缀"],
    ["eldritch", "邪异代价"], ["blessing", "永久升级"], ["tarot", "塔罗"],
  ]);
  const shortcuts = ["", "hero", "relic", "antique", "tarot"];
  const hasHero = new Set(["", "hero", "relic", "souvenir", "antique"]);
  const hasTier = new Set(["", "hero", "souvenir", "item", "eldritch"]);
  const heroes = new Map(data.heroes.map(h => [h.slug, h]));
  const byId = new Map(data.entries.map(e => [e.id, e]));
  const shop = new Set(data.shop_matrix.items.map(i => i.id));
  const shopComponents = new Set(Object.keys(data.shop_matrix.comp_meta));
  const catalogScore = {NEW:0, CHANGED:1, UNCHANGED:2};
  const tiers = ["普通", "罕见", "稀有", "传说"];
  const sorts = new Set(["patch_first", "default", "cost_asc", "cost_desc"]);
  const storeKey = "midway_7020_pins";
  const saved = readLocal(storeKey, []);
  const pins = new Set(Array.isArray(saved) ? saved.filter(id => byId.has(id)) : []);
  const searchable = data.entries.map(entry => {
    const names = [entry.title, entry.en, entry.id].map(normalized);
    const other = [entry.desc, entry.desc_en, entry.subtag, entry.target, heroes.get(entry.hero)?.cn,
      ...(entry.heroes || []).map(slug => heroes.get(slug)?.cn),
      ...(entry.rows || []).flatMap(row => [row.label, row.key, row.raw]),
      ...(entry.stats || []).flatMap(stat => [stat.label, stat.val]),
      ...(entry.recipes || []).flatMap(recipe => recipe.components.flatMap(part => [part.cn, part.id]))];
    return {entry,names,index:[...names,...other.map(normalized)]};
  });
  const defaultState = {category:"", hero:"", tier:"", patch:false, sort:"patch_first", q:"", id:"", saved:false, page:1};
  function read() {
    const q = new URLSearchParams(location.search);
    const category = categories.has(q.get("category")) ? q.get("category") : "";
    return {
      category, hero:hasHero.has(category) && heroes.has(q.get("hero")) ? q.get("hero") : "",
      tier:hasTier.has(category) && /^[0-3]$/.test(q.get("tier") || "") ? q.get("tier") : "",
      patch:q.get("patch") === "1", sort:sorts.has(q.get("sort")) ? q.get("sort") : "patch_first",
      q:q.get("q") || "", id:byId.has(q.get("entry")) ? q.get("entry") : "",
      saved:q.get("saved") === "1", page:Math.max(1, Number.parseInt(q.get("page"),10) || 1),
    };
  }
  let state = read();
  let mobileOpen = Boolean(state.id);
  let comparisonOpen = false;
  let active;
  const perPage = 24;
  tool.innerHTML = '<div class="controls">' + searchField("catalog-search","搜索图鉴","搜名称、英文、数值词条或合成材料") +
    '<div class="equipment-filters"><div class="kinds" id="catalog-kinds" aria-label="图鉴分类"></div>' +
    '<div class="selectors"><select id="catalog-category" aria-label="全部图鉴分类">' +
    Array.from(categories, ([id,label])=>opt(id,id ? label : "所有分类")).join("") +
    '</select><select id="catalog-hero" aria-label="图鉴英雄">' + opt("", "所有英雄") +
    data.heroes.map(h=>opt(h.slug,h.cn)).join("") +
    '</select><select id="catalog-tier" aria-label="强化品质">' + opt("", "全部品质") +
    tiers.map((t,i)=>opt(i,t)).join("") +
    '</select><select id="catalog-sort" aria-label="图鉴排序">' + opt("patch_first", "版本改动优先") +
    opt("default","默认顺序") + opt("cost_asc","价格从低到高") + opt("cost_desc","价格从高到低") +
    '</select></div></div><div class="filters-secondary"><label class="check"><input id="catalog-patch" type="checkbox"> 仅看版本改动</label>' +
    '<div id="catalog-utility" class="kinds"></div></div></div><div class="workspace">' +
    '<section class="results" id="results"><div class="results-head"><h2>图鉴条目</h2><span id="catalog-count" class="count" role="status"></span></div>' +
    '<div id="catalog-results"></div><div id="catalog-pagination"></div></section>' +
    '<section class="detail" id="catalog-detail" tabindex="-1" aria-label="图鉴详情"><button type="button" class="back-results text-button" data-action="back">↑ 返回图鉴列表</button>' +
    '<div id="catalog-content"></div></section></div>';

  function filter() {
    const terms = words(state.q);
    const needle = normalized(state.q);
    const out = searchable.filter(({entry,index}) =>
      (!state.saved || pins.has(entry.id)) && (!state.patch || entry.patch !== "UNCHANGED") &&
      (!state.category || state.category === entry.category) &&
      (!state.hero || entry.hero === state.hero || entry.heroes?.includes(state.hero)) &&
      (state.tier === "" || entry.rows?.some(row => row.tiers?.length >= 4 && Number(row.tiers[state.tier]))) &&
      terms.every(word => index.some(value => value.includes(word))));
    return out.sort((a,b) => {
      if (needle) {
        const relevance = e => e.names.includes(needle) ? 2 : e.names.some(n => n.startsWith(needle)) ? 1 : 0;
        const delta = relevance(b) - relevance(a);
        if (delta) return delta;
      }
      switch (state.sort) {
        case "cost_asc": return (a.entry.cost || Infinity) - (b.entry.cost || Infinity);
        case "cost_desc": return (b.entry.cost || 0) - (a.entry.cost || 0);
        case "default": return 0;
        default: return (catalogScore[a.entry.patch] ?? 2) - (catalogScore[b.entry.patch] ?? 2) ||
          (b.entry.cost || 0) - (a.entry.cost || 0);
      }
    }).map(({entry})=>entry);
  }

  function detail(e) {
    const patch = e.patch === "NEW" ? "新增" : e.patch === "CHANGED" ? "已调整" : "";
    const hero = heroes.get(e.hero);
    const title = '<div class="detail-header">' + image(e) + '<div><h2>' + escape(e.title) +
      '</h2><p class="row-meta">' + escape([e.en,hero?.cn,categories.get(e.category),price(e.cost),patch].filter(Boolean).join(" · ")) +
      "</p></div>" + button(pins.has(e.id) ? "取消收藏" : "收藏","pin",e.id,"secondary",marked(pins.has(e.id))) + "</div>";
    const description = textOnly(e.desc || e.desc_en);
    const rowTable=(labels,rows)=>'<div class="table-scroll"><table><thead><tr>' +
      labels.map(l=>"<th scope=\"col\">"+escape(l)+"</th>").join("") + "</tr></thead><tbody>" +
      rows.map(([label,...cells])=>'<tr><th scope="row">'+escape(label)+'</th>'+
        cells.map(c=>"<td>"+escape(c)+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>";
    const table = (e.rows || []).length ? ((e.rows || []).some(r=>r.tiers?.length >= 4) ?
      sub("强化数值",rowTable(["属性",...tiers],e.rows.map(r=>[r.label || r.key,
        ...Array.from({length:4},(_,i)=>r.tiers?.[i]??"—")]))) :
      sub("数值",rowTable(["属性","数值"],e.rows.map(r=>[r.label || r.key,r.raw || r.tiers?.join(" / ")])))) : "";
    const fixedStats = [...(e.stats || []).map(s=>[s.label || s.key,s.val]),
      ...[[e.cd,"冷却"],[e.mana,"魔法消耗"]].filter(([value])=>value!=null && value!=="").map(([value,label])=>[label,value])];
    const stats = fixedStats.length ? sub("物品属性",rowTable(["属性","数值"],fixedStats)) : "";
    const changes = e.diffs?.length ? sub("版本差异",rowTable(["项目","7016","7022"],
      e.diffs.map(d=>[d.label || d.key,d.old || "—",d.new || "—"]))) : "";
    const recipeLink = part => (shop.has(part.id) || shopComponents.has(part.id)) ?
      '<a class="recipe-part" href="' + escape(url("./",{item:part.id})) + '">' + image(part) + escape(part.cn) + "</a>" :
      '<span class="recipe-part">' + image(part) + escape(part.cn || part.id) + "</span>";
    const recipes = e.recipes?.length ? sub("合成配方",e.recipes.map(r=>'<div class="recipe">' +
      r.components.map(recipeLink).join('<span class="recipe-plus">+</span>') +
      (r.scroll_cost ? '<span class="caption">卷轴 '+price(r.scroll_cost)+'</span>' : "")+"</div>").join("")) : "";
    const associated = (e.heroes || []).filter(h=>heroes.has(h));
    const assoc = associated.length ? sub("适用英雄",'<div class="hero-list">' +
      associated.map(h=>'<a class="hero-pill" href="'+escape(url("catalog.html",{hero:h}))+'">'+escape(heroes.get(h).cn)+"</a>").join("")+"</div>") : "";
    const refs = '<div class="detail-section detail-foot">' +
      (shop.has(e.id) ? '<a href="'+escape(url("./",{item:e.id}))+'">查哪些英雄可以买</a>' : "") +
      '<a href="'+escape(url("catalog.html",{category:e.category,entry:e.id}))+'">独立链接</a>' +
      (e.source ? '<details><summary>数据来源</summary><p class="caption">'+escape(e.source)+'<br>'+escape(e.id)+'</p></details>' : "")+"</div>";
    return title + (description ? '<p class="guide-prose">'+escape(description)+'</p>' : "") + table + stats + recipes + changes + assoc + refs;
  }

  function sync(method) {
    setURL({category:state.category,hero:state.hero,tier:state.tier,q:state.q,
      patch:state.patch ? 1 : "",sort:state.sort==="patch_first"?"":state.sort,entry:state.id,
      saved:state.saved ? 1 : "",page:state.page>1?state.page:""},method);
  }

  function render(method) {
    const entries = filter();
    const pages = Math.max(1,Math.ceil(entries.length / perPage));
    state.page = Math.min(pages,state.page);
    if (method) sync(method);
    active = byId.get(state.id) || entries[(state.page-1)*perPage];
    $("catalog-kinds").innerHTML = shortcuts.map(id=>button(categories.get(id),"category",id,"",marked(state.category===id))).join("");
    for (const [id,key] of [["catalog-search","q"],["catalog-category","category"],["catalog-hero","hero"],
       ["catalog-tier","tier"],["catalog-sort","sort"]]) if ($(id).value!==state[key]) $(id).value = state[key];
    $("catalog-hero").disabled = !hasHero.has(state.category);
    $("catalog-tier").disabled = !hasTier.has(state.category);
    $("catalog-patch").checked=state.patch;
    $("catalog-detail").dataset.mobileOpen=String(mobileOpen);
    $("catalog-count").textContent = entries.length.toLocaleString("zh-CN") + " 条";
    $("catalog-utility").innerHTML = button("收藏 "+pins.size,"saved","","",marked(state.saved)) +
      (pins.size > 1 ? button(comparisonOpen ? "返回详情" : "对照收藏","compare","","",marked(comparisonOpen)) : "") +
      (state.q||state.tier||state.hero||state.id||state.category||state.patch||state.saved||state.sort!=="patch_first" ?
        button("清除筛选","reset","","text-button") : "");
    $("catalog-results").innerHTML = entries.length ? entries.slice((state.page-1)*perPage,state.page*perPage).map(e=>{
      const patch = e.patch==="NEW"?"新增":e.patch==="CHANGED"?"已调整":"";
      return '<div class="item-row"><button class="row-main" type="button" data-action="entry" data-value="'+escape(e.id)+'" '+
        marked(state.id===e.id)+'>'+image(e)+'<span><span class="row-name">'+escape(e.title)+'</span><span class="row-meta">'+
        escape([categories.get(e.category),heroes.get(e.hero)?.cn,e.en].filter(Boolean).join(" · "))+'</span></span><span class="count">'+patch+
        '</span></button>'+button(pins.has(e.id)?"★":"☆","pin",e.id,"icon-button",'aria-label="'+
        escape((pins.has(e.id)?"取消收藏 ":"收藏 ")+e.title)+'" '+marked(pins.has(e.id)))+'</div>';
    }).join("") : empty(state.saved && !pins.size ? "还没有收藏。点条目旁的星标即可收藏。" : "没有符合这些筛选条件的条目。");
    $("catalog-pagination").innerHTML = pages>1 ? '<div class="pagination">'+
      button("上一页","page",state.page-1,"secondary",state.page===1?"disabled":"")+
      '<span class="count">第 '+state.page+' / '+pages+' 页</span>'+
      button("下一页","page",state.page+1,"secondary",state.page===pages?"disabled":"")+"</div>" : "";
    if (comparisonOpen) {
      $("catalog-content").innerHTML = '<h2>收藏对照</h2>' + Array.from(pins,id=>{
        const e=byId.get(id);
        return e ? sub(e.title, '<p class="guide-prose">'+escape(textOnly(e.desc || e.en))+'</p>' +
          '<p class="caption">'+escape([...(e.rows||[]).map(r=>(r.label||r.key)+" "+(r.raw||r.tiers?.join(" / ")||"")),
            ...(e.stats||[]).map(r=>(r.label||r.key)+" "+r.val)].slice(0,8).join(" · "))+'</p>'+
          '<a href="'+escape(url("catalog.html",{entry:id}))+'">查看完整条目</a>') : "";
      }).join("");
    } else $("catalog-content").innerHTML = active ? detail(active) : empty("选择一个条目查看详情。");
  }

  function changeCategory(value) {
    state.category=value;
    if (!hasHero.has(value)) state.hero="";
    if (!hasTier.has(value)) state.tier="";
  }
  function refilter() {
    state.id="";state.page=1;mobileOpen=false;comparisonOpen=false;render("replaceState");
  }
  function selectEntry(id) {
    if (!byId.has(id)) return;
    state.id=id;mobileOpen=true;comparisonOpen=false;render("pushState");focusDetail("catalog-detail");
  }
  tool.addEventListener("input",e=>{
    if (e.target.id==="catalog-search" && !e.isComposing) {state.q=e.target.value;refilter();}
  });
  $("catalog-search").addEventListener("compositionend",e=>e.target.dispatchEvent(new Event("input",{bubbles:true})));
  $("catalog-search").addEventListener("keydown",e=>{
    if (e.key==="Enter"&&!e.isComposing&&active) { e.preventDefault();selectEntry(active.id); }
  });
  tool.addEventListener("change",e=>{
    const id=e.target.id;
    if (id==="catalog-category") changeCategory(e.target.value);
    else if (id==="catalog-patch") state.patch=e.target.checked;
    else if (["catalog-hero","catalog-tier","catalog-sort"].includes(id)) state[id.slice(8)]=e.target.value;
    else return;
    refilter();
  });
  tool.addEventListener("click",e=>{
    const trigger=e.target.closest("[data-action]");
    if (!trigger) return;
    const {action,value}=trigger.dataset;
    if (action==="entry") selectEntry(value);
    if (action==="category") {changeCategory(value);refilter();findAction(tool,"category",value)?.focus();}
    if (action==="reset") {state={...defaultState};refilter();$("catalog-search").focus();}
    if (action==="saved") {state.saved=!state.saved;refilter();findAction(tool,"saved","")?.focus();}
    if (action==="compare") {
      comparisonOpen=!comparisonOpen;mobileOpen=comparisonOpen||Boolean(state.id);render();focusDetail("catalog-detail");
    }
    if (action==="pin") {
      const zone=trigger.closest("#catalog-results") ? $("catalog-results") : $("catalog-content");
      if (pins.has(value)) pins.delete(value);else pins.add(value);
      writeLocal(storeKey,[...pins]);if (pins.size<2) comparisonOpen=false;
      render();(findAction(zone,"pin",value)||$("catalog-search")).focus({preventScroll:true});
    }
    if (action==="page") {state.page=Number(value);render("replaceState");$("results").scrollIntoView({block:"start"});}
    if (action==="back") {
      if (state.id) { const prior=state.id; state.id="";mobileOpen=false;render("replaceState");
        (findAction(tool,"entry",prior)||$("catalog-search")).focus({preventScroll:true});
      } else { comparisonOpen=false;mobileOpen=false;render();$("catalog-search").focus({preventScroll:true}); }
      $("results").scrollIntoView({block:"start"});
    }
  });
  window.addEventListener("popstate",()=>{state=read();mobileOpen=Boolean(state.id);comparisonOpen=false;render();});
  render();
}

function team(data, config) {
  const heroes = new Map(data.heroes.map(h=>[h.slug,h]));
  const items = new Map(data.shop_matrix.items.map(i=>[i.id,i]));
  const relics = new Map(data.entries.filter(e=>e.category==="relic").map(e=>[e.title,e.id]));
  const roles = {
    mars_turret:["团队增益","远程输出","前排聚怪","群盾辅助"],
    mage_slayer:["法师克星位","首领输出","控场前排","治疗与群盾"],
  };
  const labels = {mars_turret:"玛尔斯炮台流",mage_slayer:"法师克星流"};
  const aliases = {gyrocopter:"飞机",sniper:"火枪",hoodwink:"松鼠",windrunner:"风行",largo:"蛤蟆",bex:"贝格",axe:"斧王"};
  const turret = new Set(["lina","gyrocopter","sniper","windrunner","muerta","snapfire","mirana","troll_warlord","arc_warden","hoodwink"]);
  const mage = new Set(Object.keys(items.get("item_mage_slayer")?.via_heroes || {}));
  const armor = new Set(items.get("item_dc_arcanists_armor")?.direct_heroes || []);
  const storageKey = "m2-team-drafts-v1";
  const stored = readLocal(storageKey,{});
  const drafts = {};
  const defaultLineup = flow => [...config.arch[flow].presets[0].team];
  const validate = team => {
    const picked=new Set();
    return Array.from({length:4},(_,i)=>{
      const id=team?.[i];if (!heroes.has(id)||picked.has(id)) return "";
      picked.add(id);return id;
    });
  };
  function read() {
    const q=new URLSearchParams(location.search);
    return {
      flow: Object.hasOwn(roles,q.get("flow")) ? q.get("flow") : "mars_turret",
      lineup: q.has("lineup") ? validate(q.get("lineup").split(",")) : null,
    };
  }
  for (const key of Object.keys(roles)) drafts[key]=Array.isArray(stored?.[key]) ? validate(stored[key]) : defaultLineup(key);
  let {flow,lineup}=read();
  if (lineup) drafts[flow]=lineup;
  const chosen=()=>drafts[flow];
  const nextSlot=()=>Math.max(0,chosen().findIndex(id=>!id));
  let slot=nextSlot();
  let selectedPreset="";
  let allHeroes=false;
  let mobileDetails=false;
  let teamGuideTab="shape";
  let heroQuery="";
  let summaryTimeout;
  tool.innerHTML='<div class="controls"><div class="team-toolbar"><div id="team-flows" class="modes" aria-label="阵容流派"></div>' +
    '<div class="selectors"><select id="team-preset" aria-label="阵容预设"></select>'+
    button("应用预设","apply","","secondary",'id="team-apply" disabled')+button("清空阵容","clear","","text-button")+
    '</div></div><div class="team-slots" id="team-slots" aria-label="阵容位置"></div><div id="team-coverage" class="team-coverage"></div></div>'+
    '<div class="workspace team-workspace"><section class="results" id="results"><div class="results-head"><h2 id="picker-title"></h2>'+
    '<span class="count" id="team-count" role="status"></span></div><div class="picker-controls">'+
    searchField("hero-search","搜索候选英雄","搜名字、英文或别称")+
    '<label class="check"><input id="all-team-heroes" type="checkbox"> 显示全部英雄</label></div><div id="team-candidates"></div></section>'+
    '<section class="detail" id="team-detail" tabindex="-1" aria-label="阵容攻略"><button type="button" class="back-results text-button" data-action="back">↑ 返回选人</button>'+
    '<div class="guide-actions"><div class="kinds" id="team-guide-tabs"></div>'+button("复制阵容链接","share")+
    '</div><p class="caption" role="status" id="team-feedback" hidden></p><div id="team-content"></div></section></div>';
  const toHTML = (id, label, href, record) => '<a class="recipe-part" href="'+escape(href)+'">'+(record?image(record):"")+escape(label||id)+'</a>';
  function sync(method) {
    writeLocal(storageKey,drafts);
    setURL({flow,lineup:chosen().join(",")},method);
  }
  function render(method) {
    if (method) sync(method);
    const arch=config.arch[flow];
    const role=roles[flow][slot];
    const definition=arch.slots[slot];
    const picks=chosen();
    const count=picks.filter(Boolean).length;
    $("team-flows").innerHTML=Object.entries(labels).map(([key,name])=>button(name,"flow",key,"",marked(flow===key))).join("");
    $("team-preset").innerHTML=opt("","选择预设")+arch.presets.map((p,i)=>opt(i,p.label)).join("");
    $("team-preset").value=selectedPreset;
    $("team-apply").disabled=selectedPreset==="";
    $("team-slots").innerHTML=picks.map((id,index)=>{
      const hero=heroes.get(id);
      return '<div class="slot" data-selected="'+(index===slot)+'"><button type="button" class="slot-main" data-action="slot" data-value="'+index+'" '+
        marked(index===slot)+'>'+image(hero||{cn:String(index+1)})+'<span><small>'+escape(roles[flow][index])+'</small><strong>'+
        escape(hero?.cn||"选择英雄")+'</strong></span></button>'+(hero?button("×","remove",index,"slot-remove",
        'aria-label="'+escape("移除 "+hero.cn)+'"'):"")+"</div>";
    }).join("");
    const check=(title,value,details="")=>'<div class="coverage-cell" title="'+escape(details)+'"><span>'+
      title+'</span><strong>'+escape(value)+'</strong></div>';
    const holders = list => picks.filter(id=>list.has(id));
    $("team-coverage").innerHTML=check("玛尔斯联动",picks.includes("mars")?"已具备":"未选择")+
      check("远程输出",holders(turret).length+" 人",holders(turret).map(id=>heroes.get(id).cn).join("、"))+
      check("法师克星",holders(mage).length+" 人",holders(mage).map(id=>heroes.get(id).cn).join("、"))+
      check("奥术师护甲",holders(armor).length+" 人",holders(armor).map(id=>heroes.get(id).cn).join("、"));
    $("picker-title").textContent="第 "+(slot+1)+" 位 · "+role;
    $("team-count").textContent=count+" / 4 人";
    if ($("hero-search").value!==heroQuery) $("hero-search").value=heroQuery;
    $("all-team-heroes").checked=allHeroes;
    const recommended=new Set([...definition.primary,...definition.alts]);
    const terms=words(heroQuery);
    const roster = (allHeroes ? [...recommended,...heroes.keys()] : [...recommended])
      .filter((value,i,list)=>list.indexOf(value)===i).map(id=>heroes.get(id)).filter(Boolean)
      .filter(h=>terms.every(t=>[h.cn,h.en,h.slug,aliases[h.slug]].some(s=>normalized(s).includes(t))));
    $("team-candidates").innerHTML=roster.length?roster.map(h=>{
      const used=picks.some((id,i)=>i!==slot&&id===h.slug);
      const extra=used?"已在阵容中":definition.primary.includes(h.slug)?"首选":definition.alts.includes(h.slug)?"可替补":"自由选位";
      return '<div class="item-row hero-row"><button type="button" class="row-main" data-action="pick" data-value="'+escape(h.slug)+'" '+
        (used?"disabled ":"")+marked(picks[slot]===h.slug)+'>'+image(h)+'<span><span class="row-name">'+escape(h.cn)+
        '</span><span class="row-meta">'+escape([h.en,mage.has(h.slug)?"可买法师克星":"",armor.has(h.slug)?"可合奥术师护甲":""].filter(Boolean).join(" · "))+
        '</span></span><span class="count">'+extra+'</span></button></div>';
    }).join(""):empty("当前没有匹配的候选。可以勾选「显示全部英雄」扩大范围。");
    $("team-detail").dataset.mobileOpen=String(mobileDetails);
    $("team-guide-tabs").innerHTML=button("分工与出装","guide","shape","",marked(teamGuideTab==="shape"))+
      button("分阶段打法","guide","phases","",marked(teamGuideTab==="phases"));
    const hero=heroes.get(picks[slot]);
    const guide=hero&&config.heroes[hero.slug];
    const rowTitle=hero ? '<div class="detail-header">'+image(hero)+'<div><h2>'+escape(hero.cn)+'</h2><p class="row-meta">'+
      escape(role+' · '+hero.en)+'</p></div></div>' : "";
    $("team-content").innerHTML=teamGuideTab==="phases" ?
      arch.phases.map(p=>sub(p.title,'<p class="guide-prose">'+escape(p.text)+'</p>')).join("") :
      !hero?empty("先为这个位置选一名英雄。"):
      !guide?rowTitle+empty("当前流派暂未提供此英雄的专属出装。"):
      rowTitle+sub("核心出装",'<div class="recipe">'+guide.items.filter(id=>items.has(id)).map(id=>
        toHTML(id,items.get(id).cn,url("./",{item:id}),items.get(id))).join("")+'</div>')+
      sub("纪念品",'<div class="recipe">'+guide.souvenirs.map(name=>toHTML("",name,
        url("catalog.html",relics.has(name)?{category:"relic",entry:relics.get(name)}:{category:"relic",q:name}))).join("")+'</div>')+
      sub("宝石重点",'<p class="guide-prose">'+escape(guide.gems)+'</p>')+
      '<details class="detail-section"><summary>打法说明</summary><p class="guide-prose">'+escape(guide.tips)+'</p></details>';
  }
  function feedback(value) {
    const node=$("team-feedback");node.hidden=false;node.textContent=value;
    clearTimeout(summaryTimeout);
    summaryTimeout=setTimeout(()=>{node.hidden=true;},3500);
  }
  function openGuide() {
    mobileDetails=true;
    render();
    focusDetail("team-detail");
  }
  $("team-coverage").after(Object.assign(document.createElement("div"),{className:"mobile-guide",innerHTML:button("查看分工与攻略","open","","secondary",'id="team-open"')}));
  $("hero-search").addEventListener("input",e=>{if(!e.isComposing){heroQuery=e.target.value;render();}});
  $("hero-search").addEventListener("compositionend",e=>e.target.dispatchEvent(new Event("input")));
  $("all-team-heroes").addEventListener("change",e=>{allHeroes=e.target.checked;render();});
  $("team-preset").addEventListener("change",e=>{selectedPreset=e.target.value;$("team-apply").disabled=selectedPreset==="";});
  tool.addEventListener("click",async e=>{
    const trigger=e.target.closest("[data-action]");
    if (!trigger) return;
    const {action,value}=trigger.dataset;
    if (action==="share") {
      if (!navigator.clipboard?.writeText) { feedback("可从地址栏复制这套阵容的网址。");return; }
      try {sync("replaceState");await navigator.clipboard.writeText(location.href);feedback("阵容链接已复制。");}
      catch {feedback("可从地址栏复制这套阵容的网址。");}
      return;
    }
    if (action==="open") {openGuide();return;}
    if (action==="back") {mobileDetails=false;render();$("hero-search").focus({preventScroll:true});return;}
    if (action==="guide") {teamGuideTab=value;openGuide();return;}
    if (action==="flow"&&Object.hasOwn(roles,value)&&flow!==value) {
      flow=value;slot=nextSlot();selectedPreset="";heroQuery="";teamGuideTab="shape";render("pushState");
      findAction(tool,"flow",value)?.focus({preventScroll:true});
    }
    if (action==="slot") {
      slot=Number(value);heroQuery="";teamGuideTab="shape";render();$("hero-search").focus({preventScroll:true});
    }
    if (action==="remove") {
      slot=Number(value);chosen()[slot]="";heroQuery="";render("replaceState");$("hero-search").focus({preventScroll:true});
    }
    if (action==="clear") {
      drafts[flow]=["","","",""];slot=0;heroQuery="";selectedPreset="";render("pushState");$("hero-search").focus({preventScroll:true});
    }
    if (action==="apply"&&config.arch[flow].presets[selectedPreset]) {
      drafts[flow]=[...config.arch[flow].presets[selectedPreset].team];slot=0;heroQuery="";teamGuideTab="shape";render("pushState");
    }
    if (action==="pick"&&heroes.has(value)&&!chosen().some((id,i)=>i!==slot&&id===value)) {
      chosen()[slot]=value;const next=chosen().findIndex(id=>!id);if(next>=0)slot=next;
      heroQuery="";render("replaceState");$("hero-search").focus({preventScroll:true});
    }
  });
  window.addEventListener("popstate",()=>{
    const current=read();flow=current.flow;if(current.lineup)drafts[flow]=current.lineup;
    slot=nextSlot();selectedPreset="";heroQuery="";render();
  });
  render();
}

async function start() {
  try {
    const isTeam=document.body.dataset.tool==="team";
    const [data,conf]=await Promise.all([getJSON("catalog.json"),isTeam?getJSON("teams.json"):null]);
    $("version").textContent="版本 "+data.version;
    $("snapshot").textContent=data.date+" 数据快照";
    if (isTeam) team(data,conf);else catalog(data);
  } catch (error) {
    console.error(error);
    tool.innerHTML=empty("数据加载失败，请重新加载页面后再试。");
  }
}
start();


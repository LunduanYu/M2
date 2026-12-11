(() => {
  const PAGE_SIZE = 24;
  const IMG_VER = "?v=7022v3";
  const imgUrl = (p) => (p ? `${esc(p)}${IMG_VER}` : "");

  const CAT_META = {
    "":         { label: "全部",         sym: "✷", color: "#ffbd80" },
    antique:    { label: "古董",         sym: "✦", color: "#ffd798" },
    relic:      { label: "纪念品自带效果", sym: "✧", color: "#ffc695" },
    hero:       { label: "英雄技能",     sym: "✦", color: "#ffbd80" },
    souvenir:   { label: "纪念品镶嵌词条", sym: "◆", color: "#d4adff" },
    event:      { label: "奇遇强化",     sym: "✧", color: "#f3a8c6" },
    elite:      { label: "高难精英词缀", sym: "⚡", color: "#ff9b85" },
    item:       { label: "物品与镶孔",   sym: "✚", color: "#96d6ff" },
    eldritch:   { label: "邪异代价",     sym: "◈", color: "#eab0fd" },
    blessing:   { label: "永久升级",     sym: "✸", color: "#9ae5ad" },
    tarot:      { label: "塔罗牌",       sym: "◐", color: "#ffd68c" },
  };
  const CAT_ORDER = ["", "antique", "relic", "hero", "souvenir", "event", "elite", "item", "eldritch", "blessing", "tarot"];
  const HERO_CATS = new Set(["", "hero", "relic", "souvenir", "antique"]);
  const TIER_CATS = new Set(["", "hero", "souvenir", "item", "eldritch"]);

  let DATA = null;
  let HERO_MAP = {};
  let ENTRY_MAP = {};
  let ANTIQUE_IDS = new Set();
  let PINS = new Set(JSON.parse(localStorage.getItem("midway_7020_pins") || "[]"));

  const state = {
    category: "",
    hero: "",
    tier: "",
    q: "",
    patchOnly: false,
    sort: "patch_first",
    page: 1,
    entryId: "",
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function savePins() {
    localStorage.setItem("midway_7020_pins", JSON.stringify([...PINS]));
    $("tray-count").textContent = PINS.size;
    renderDrawer();
  }

  function buildSearchIndex(e) {
    const parts = [
      e.title, e.en, e.id, e.desc, e.desc_en, e.subtag, e.target,
      e.hero, HERO_MAP[e.hero]?.cn,
      ...(e.heroes || []).map((h) => h + " " + (HERO_MAP[h]?.cn || "")),
      ...(e.rows || []).map((r) => r.label + " " + r.key + " " + r.raw),
      ...(e.stats || []).map((s) => s.label + " " + s.key + " " + s.val),
      ...(e.recipes || []).flatMap((r) => r.components.map((c) => c.cn + " " + c.id)),
    ];
    return parts.filter(Boolean).join(" ").toLowerCase();
  }

  function readURL() {
    const p = new URLSearchParams(location.search);
    state.category = p.get("category") || "";
    state.hero = p.get("hero") || "";
    state.tier = p.get("tier") || "";
    state.q = p.get("q") || "";
    state.patchOnly = p.get("patch") === "1";
    state.sort = p.get("sort") || "patch_first";
    state.entryId = p.get("entry") || "";
    state.page = Math.max(1, parseInt(p.get("page") || "1", 10));
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (state.category) p.set("category", state.category);
    if (state.hero) p.set("hero", state.hero);
    if (state.tier !== "") p.set("tier", state.tier);
    if (state.q) p.set("q", state.q);
    if (state.patchOnly) p.set("patch", "1");
    if (state.sort && state.sort !== "patch_first") p.set("sort", state.sort);
    if (state.page > 1) p.set("page", String(state.page));
    if (state.entryId) p.set("entry", state.entryId);
    const qs = p.toString();
    history.replaceState(null, "", qs ? `?${qs}#catalog` : "#catalog");
  }

  function syncInputs() {
    $("q").value = state.q;
    $("hero-select").value = state.hero;
    $("hero-select").disabled = !HERO_CATS.has(state.category);
    $("tier-select").value = state.tier;
    $("tier-select").disabled = !TIER_CATS.has(state.category);
    $("sort-select").value = state.sort;
    $("patch-only").setAttribute("aria-pressed", state.patchOnly ? "true" : "false");
    document.querySelectorAll("#categories .pill").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.cat === state.category ? "true" : "false");
    });
  }

  function entryHasTier(e, tIdx) {
    if (!e.rows || !e.rows.length) return false;
    return e.rows.some((r) => {
      if (!r.tiers || r.tiers.length < 4) return false;
      const v = parseFloat(r.tiers[tIdx]);
      return !isNaN(v) && v !== 0;
    });
  }

  function getFiltered() {
    const q = state.q.trim().toLowerCase();
    const tIdx = state.tier === "" ? -1 : parseInt(state.tier, 10);

    let list = DATA.entries.filter((e) => {
      if (state.entryId) return e.id === state.entryId;
      if (state.category && e.category !== state.category) return false;
      if (state.patchOnly && e.patch === "UNCHANGED") return false;
      if (state.hero && HERO_CATS.has(state.category)) {
        if (!(e.hero === state.hero || (e.heroes && e.heroes.includes(state.hero)))) return false;
      }
      if (tIdx >= 0 && TIER_CATS.has(state.category) && !entryHasTier(e, tIdx)) return false;
      if (q) {
        for (const tok of q.split(/\s+/)) {
          if (tok && !e._search.includes(tok)) return false;
        }
      }
      return true;
    });

    if (state.sort === "patch_first") {
      const pr = { NEW: 0, CHANGED: 1, UNCHANGED: 2 };
      list = list.slice().sort((a, b) => (pr[a.patch] - pr[b.patch]) || ((b.cost || 0) - (a.cost || 0)));
    } else if (state.sort === "cost_desc") {
      list = list.slice().sort((a, b) => (b.cost || 0) - (a.cost || 0));
    } else if (state.sort === "cost_asc") {
      list = list.slice().sort((a, b) => (a.cost || 999999) - (b.cost || 999999));
    }
    return list;
  }

  function patchBadge(e) {
    if (e.patch === "NEW") return `<span class="badge b-new">✨ 7020 新增</span>`;
    if (e.patch === "CHANGED") return `<span class="badge b-chg">⚡ 7020 改动</span>`;
    return "";
  }

  function iconMarkup(e) {
    const meta = CAT_META[e.category] || { sym: "✦", color: "#ffbd80" };
    const isHeroPortrait = e.icon && e.icon.startsWith("art/heroes/");
    const isSvg = e.icon && e.icon.endsWith(".svg");
    const cls = isHeroPortrait ? "wide" : ((e.category === "antique" || e.category === "item") && e.icon && !e.icon.includes("affix_") ? "item-rect" : (e.category === "tarot" && e.icon ? "tall" : (isSvg ? "svg-icon" : "")));
    if (e.icon) {
      return `<div class="entry-icon-wrap ${cls}" style="--accent:${meta.color}">
        <img src="${imgUrl(e.icon)}" alt="" decoding="async" onerror="this.replaceWith(document.createTextNode('${meta.sym}'))">
      </div>`;
    }
    return `<div class="entry-icon-wrap ${cls}" style="--accent:${meta.color}">${meta.sym}</div>`;
  }

  function renderStatTable(rows) {
    if (!rows || !rows.length) return "";
    const isFour = rows.some((r) => r.tiers && r.tiers.length === 4);
    if (isFour) {
      return `
        <table class="stat-table">
          <thead>
            <tr>
              <th>效果</th>
              <th class="t0">普通</th>
              <th class="t1">罕见</th>
              <th class="t2">稀有</th>
              <th class="t3">传说</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const t = r.tiers.length === 4 ? r.tiers : [r.raw, r.raw, r.raw, r.raw];
              const chg = Boolean(r.old);
              const tip = chg ? `${r.key}（7016旧值：${r.old}）` : r.key;
              return `<tr class="${chg ? "row-changed" : ""}" title="${esc(tip)}">
                <td>${esc(r.label)}${chg ? ' <span style="color:var(--hot);font-size:10.5px;">●</span>' : ""}</td>
                ${t.map((v, i) => `<td class="t${i} ${v === "0" ? "zero" : ""}">${esc(v)}</td>`).join("")}
              </tr>`;
            }).join("")}
          </tbody>
        </table>`;
    }
    return `
      <table class="stat-table">
        <thead><tr><th>配置项</th><th>固定值</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr class="${r.old ? "row-changed" : ""}" title="${esc(r.key)}"><td>${esc(r.label)}</td><td class="t3">${esc(r.raw)}</td></tr>`).join("")}
        </tbody>
      </table>`;
  }

  function renderDiffBox(e) {
    if (!e.diffs || !e.diffs.length) return "";
    return `
      <div class="diff-box">
        <div class="diff-box-title">⚡ 7020 数值变动（对比 7016）</div>
        ${e.diffs.map((d) => `
          <div class="diff-row">
            <span>${esc(d.label)}：</span>
            <span class="diff-old">${esc(d.old)}</span>
            <span>→</span>
            <span class="diff-new">${esc(d.new)}</span>
          </div>
        `).join("")}
      </div>`;
  }

  function renderScalingBox(e) {
    const sc = e.scaling;
    if (!sc || ((!sc.stat || !sc.stat.length) && (!sc.active || !sc.active.length))) return "";
    return `
      <div style="background:rgba(152,212,255,0.08);border-left:3px solid var(--blue);border-radius:6px;padding:8px 11px;font-size:12px;display:grid;gap:4px;">
        <div style="font-weight:800;color:var(--blue);">💎 宝石放大明细（npc_items_levels_override.txt）</div>
        ${sc.stat && sc.stat.length ? `<div><strong style="color:var(--green);">吃「物品基础属性」：</strong>${esc(sc.stat.join("、"))}</div>` : ""}
        ${sc.active && sc.active.length ? `<div><strong style="color:var(--hot);">吃「物品主动技能」：</strong>${esc(sc.active.join("、"))}</div>` : ""}
      </div>`;
  }

  function renderAntiqueBody(e) {
    const statsHtml = (e.stats && e.stats.length) ? `
      <div>
        <div style="font-weight:800;color:var(--hot);margin-bottom:4px;">属性与配置数值</div>
        <dl class="antique-stats">
          ${e.stats.slice(0, 14).map((s) => `
            <div class="antique-stat-row" title="${esc(s.key)}">
              <dt>${esc(s.label)}</dt>
              <dd>${esc(s.val)}</dd>
            </div>
          `).join("")}
        </dl>
      </div>` : "";

    const recipesHtml = (e.recipes && e.recipes.length) ? `
      <div>
        <div style="font-weight:800;color:var(--hot);margin-bottom:6px;">合成配方（${e.recipes.length} 条路线 · 金色小件可点击跳转）</div>
        <ol class="antique-recipes">
          ${e.recipes.map((r) => {
            const subNotes = [];
            const chips = r.components.map((c, idx) => {
              const isSub = ANTIQUE_IDS.has(c.id) && ENTRY_MAP[c.id]?.recipes?.length;
              if (isSub) {
                const sr = ENTRY_MAP[c.id].recipes[0];
                const sTxt = sr.components.map((x) => x.cn).join(" + ") + (sr.scroll_cost ? ` + 卷轴${sr.scroll_cost}` : "");
                subNotes.push(`↳ ${c.cn} = ${sTxt}`);
              }
              return `${idx > 0 ? '<span class="plus-sep">+</span>' : ""}
                <span class="comp-chip ${isSub ? "is-sub-antique" : ""}" ${isSub ? `data-jump-antique="${esc(c.id)}" title="点击查看 ${esc(c.cn)} 完整配方"` : ""}>
                  ${c.icon ? `<img src="${imgUrl(c.icon)}" alt="" decoding="async" onerror="this.style.display='none'">` : ""}
                  ${esc(c.cn)}${isSub ? " ↗" : ""}
                </span>`;
            }).join("");
            return `
              <li class="antique-route">
                ${chips}
                ${r.scroll_cost > 0 ? `<span class="plus-sep">+</span><span class="recipe-scroll">卷轴 ${r.scroll_cost.toLocaleString()} 金</span>` : ""}
                ${subNotes.length ? `<div class="sub-recipe-note">${subNotes.map(esc).join("<br>")}</div>` : ""}
              </li>`;
          }).join("")}
        </ol>
      </div>` : `<div style="color:var(--dim);font-size:12px;">无合成配方（非可合成或遗留古董定义）</div>`;

    const poolHtml = (e.heroes && e.heroes.length) ? `
      <details class="nested-extra">
        <summary>查看所属英雄池名单（${e.heroes.length} 名英雄）</summary>
        <div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:6px;">
          ${e.heroes.map((h) => `<span class="badge b-act2" style="cursor:pointer;" data-pick-hero-inline="${esc(h)}">${esc(HERO_MAP[h]?.cn || h)}</span>`).join("")}
        </div>
      </details>` : "";

    const descEn = (e.desc_en && e.desc_en !== e.desc) ? `<div class="entry-desc-en en-only">${esc(e.desc_en)}</div>` : "";
    return `${e.desc ? `<div class="entry-desc">${esc(e.desc)}</div>` : ""}${descEn}${renderDiffBox(e)}${renderScalingBox(e)}${recipesHtml}${statsHtml}${poolHtml}`;
  }

  function renderCard(e, forceOpen = false) {
    const meta = CAT_META[e.category] || { label: e.category, sym: "✦", color: "#ffbd80" };
    const pinned = PINS.has(e.id);
    const patchCls = e.patch === "NEW" ? "patch-new" : (e.patch === "CHANGED" ? "patch-changed" : "");

    const tagParts = [];
    if (e.category === "hero") {
      tagParts.push(`英雄技能 · ${HERO_MAP[e.hero]?.cn || e.hero}`);
      if (e.subtag) tagParts.push(e.subtag);
    } else if (e.category === "relic") {
      if (e.exclusive && e.hero) tagParts.push(`${HERO_MAP[e.hero]?.cn || e.hero}专属`);
      else if (e.heroes && e.heroes.length) tagParts.push(`${e.heroes.length} 名英雄共享`);
      else tagParts.push("通用 / 特殊纪念品");
    } else if (e.category === "antique") {
      if (e.heroes && e.heroes.length) tagParts.push(`${e.heroes.length} 名英雄古董池`);
      else if (e.recipes && e.recipes.length) tagParts.push("可合成古董");
      else tagParts.push("其他古董定义");
      if (e.cost > 0) tagParts.push(`成品 ${e.cost.toLocaleString()} 金`);
    } else {
      tagParts.push(e.subtag || meta.label);
    }

    let preview = "";
    if (e.category === "antique") {
      if (e.recipes && e.recipes.length) {
        const r0 = e.recipes[0];
        const compStr = r0.components.map((c) => c.cn).join(" + ") + (r0.scroll_cost ? ` + 卷轴${r0.scroll_cost}` : "");
        preview = e.recipes.length > 1 ? `${e.recipes.length} 条合成路线 · ${compStr}` : compStr;
      } else preview = e.desc || "";
    } else if (e.rows && e.rows.length) {
      preview = e.rows.slice(0, 2).map((r) => `${r.label} ${r.tiers.join(" / ")}`).join(" · ");
    } else {
      preview = e.desc || e.en || "";
    }

    let bodyHtml = "";
    if (e.category === "antique") {
      bodyHtml = renderAntiqueBody(e);
    } else if (e.category === "relic") {
      const extraStats = (e.stats && e.stats.length) ? `
        <details class="nested-extra">
          <summary>查看基础配置数值（${e.stats.length} 项）</summary>
          <dl class="antique-stats" style="margin-top:6px;">
            ${e.stats.map((s) => `<div class="antique-stat-row" title="${esc(s.key)}"><dt>${esc(s.label)}</dt><dd>${esc(s.val)}</dd></div>`).join("")}
          </dl>
        </details>` : "";
      const owners = (e.heroes && e.heroes.length && !e.exclusive) ? `
        <details class="nested-extra">
          <summary>查看可用英雄名单（${e.heroes.length} 名）</summary>
          <div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:6px;">
            ${e.heroes.map((h) => `<span class="badge b-act2" style="cursor:pointer;" data-pick-hero-inline="${esc(h)}">${esc(HERO_MAP[h]?.cn || h)}</span>`).join("")}
          </div>
        </details>` : "";
      const descEn = (e.desc_en && e.desc_en !== e.desc) ? `<div class="entry-desc-en en-only">${esc(e.desc_en)}</div>` : "";
      bodyHtml = `${e.desc ? `<div class="entry-desc">${esc(e.desc)}</div>` : ""}${descEn}${renderDiffBox(e)}${extraStats}${owners}`;
    } else {
      const descEn = (e.desc_en && e.desc_en !== e.desc) ? `<div class="entry-desc-en en-only">${esc(e.desc_en)}</div>` : "";
      bodyHtml = `${e.desc ? `<div class="entry-desc">${esc(e.desc)}</div>` : ""}${descEn}${renderDiffBox(e)}${renderScalingBox(e)}${renderStatTable(e.rows)}`;
    }

    const permalink = `?category=${encodeURIComponent(e.category)}&entry=${encodeURIComponent(e.id)}#catalog`;

    return `
      <details class="entry ${patchCls}" id="${esc(e.id)}" ${forceOpen ? "open" : ""}>
        <summary>
          ${iconMarkup(e)}
          <div class="entry-main">
            <div class="entry-tag" style="--accent:${meta.color}">
              <span>${esc(tagParts.join(" · "))}</span>
              ${patchBadge(e)}
            </div>
            <div class="entry-title">${esc(e.title)}</div>
            ${e.en && e.en !== e.title ? `<div class="entry-en-sub en-only">${esc(e.en)}</div>` : ""}
            <div class="entry-preview hide-open">${esc(preview)}</div>
          </div>
          <div class="entry-controls">
            <span class="plus-icon">+</span>
            <button class="pin-btn ${pinned ? "pinned" : ""}" data-pin="${esc(e.id)}" title="${pinned ? "移出收藏" : "加入本局构筑收藏"}">${pinned ? "★" : "☆"}</button>
          </div>
        </summary>
        <div class="entry-body">
          ${bodyHtml}
          <div class="entry-foot">
            <div class="id-row">
              <code class="internal-id" title="${esc(e.id)}">${esc(e.id)}</code>
              <button class="copy-id-btn" data-copy-id="${esc(e.id)}" title="复制内部ID">复制</button>
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <span>${esc(e.source || "")}</span>
              <a href="${permalink}" data-open-entry="${esc(e.id)}">独立链接</a>
            </div>
          </div>
        </div>
      </details>`;
  }

  function renderHeroCommandBanner() {
    const wrap = $("hero-command-wrap");
    if (!state.hero || !HERO_MAP[state.hero] || state.entryId) {
      wrap.innerHTML = "";
      return;
    }
    const h = HERO_MAP[state.hero];
    const badge = h.tag === "NEW" ? '<span class="badge b-new">7020 全新英雄</span>' : (h.tag === "ACT2" ? '<span class="badge b-act2">第2幕新解锁</span>' : "");
    const tabBtn = (cat, lbl) => `<button class="hb-tab ${state.category === cat ? "active" : ""}" data-hb-cat="${cat}">${lbl}</button>`;

    const shopChips = (h.shop_items || []).map((it) => `
      <span class="shop-item-chip" title="${esc(it.id)}">
        ${it.icon ? `<img src="${imgUrl(it.icon)}" alt="" decoding="async" onerror="this.style.display='none'">` : ""}
        ${esc(it.cn)}
      </span>`).join("");

    wrap.innerHTML = `
      <div class="hero-banner-bar">
        <div class="hero-banner-top">
          <div class="hero-banner-id">
            <img class="hero-banner-img" src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:17px;">${esc(h.cn)}</strong>
                <span style="font-size:12px;color:var(--muted);">${esc(h.en)}</span>
                ${badge}
              </div>
              <div style="font-size:12px;color:var(--muted);">专属纪念品 ${h.exclusive_relics} 件 · 共 ${h.total_relics} 件纪念品 · ${h.antiques} 件古董 · ${h.skill_affixes} 条技能宝石</div>
            </div>
          </div>
          <div class="hero-banner-tabs">
            ${tabBtn("relic", `✧ 纪念品 (${h.total_relics})`)}
            ${tabBtn("hero", `✦ 技能宝石 (${h.skill_affixes})`)}
            ${tabBtn("antique", `🏺 古董池 (${h.antiques})`)}
            ${tabBtn("souvenir", `◆ 纪念品词条`)}
            ${tabBtn("", `✷ 全部相关`)}
          </div>
        </div>
        ${shopChips ? `
          <details class="nested-extra">
            <summary>🛒 查看 ${esc(h.cn)} 官方商店推荐出装池（${h.shop_items.length} 件常规大件）</summary>
            <div class="shop-pool-row">${shopChips}</div>
          </details>` : ""}
      </div>`;

    wrap.querySelectorAll("[data-hb-cat]").forEach((b) => {
      b.addEventListener("click", () => {
        state.category = b.dataset.hbCat;
        state.page = 1;
        render();
      });
    });
  }

  function renderPager(el, page, totalPages) {
    if (totalPages <= 1) { el.innerHTML = ""; return; }
    el.innerHTML = `
      <button data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>上一页</button>
      <span>${page} / ${totalPages}</span>
      <button data-page="${page + 1}" ${page >= totalPages ? "disabled" : ""}>下一页</button>`;
    el.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        state.page = parseInt(b.dataset.page, 10);
        render();
        $("catalog").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderHeroSelector() {
    const wrap = $("hero-index-wrap");
    if (state.category === "relic" && !state.hero && !state.q && !state.patchOnly && !state.entryId) {
      wrap.innerHTML = `
        <div style="margin-bottom:10px;font-size:13px;color:var(--muted);">
          点击任意英雄进入专属指挥面板与完整纪念品池（<strong style="color:var(--hot)">专属 + 主池共享 + 补充池共享</strong>），绿框为 7020 新英雄，蓝框为第 2 幕新解锁：
        </div>
        <div class="relic-hero-index">
          ${DATA.heroes.map((h) => `
            <button class="hero-tile ${h.tag === "NEW" ? "is-new" : h.tag === "ACT2" ? "is-act2" : ""}" data-pick-hero="${esc(h.slug)}">
              <img class="hero-thumb" src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" decoding="async">
              <div style="min-width:0;">
                <div class="hero-tile-name">
                  <span>${esc(h.cn)}</span>
                  ${h.tag === "NEW" ? '<span class="badge b-new">新</span>' : h.tag === "ACT2" ? '<span class="badge b-act2">2幕</span>' : ""}
                </div>
                <div class="hero-tile-sub">${h.exclusive_relics} 件专属 · 共 ${h.total_relics} 件</div>
              </div>
            </button>
          `).join("")}
        </div>`;
      wrap.querySelectorAll("[data-pick-hero]").forEach((b) => {
        b.addEventListener("click", () => {
          state.hero = b.dataset.pickHero;
          state.page = 1;
          render();
        });
      });
      return true;
    }
    wrap.innerHTML = "";
    return false;
  }

  function render() {
    syncInputs();
    syncURL();
    renderHeroCommandBanner();

    const grid = $("results");
    if (renderHeroSelector()) {
      $("result-meta").textContent = `全部 31 位英雄 · 共 ${DATA.summary.categories.relic} 件纪念品本体（选择英雄或直接输入关键词搜索）`;
      $("result-meta-bottom").textContent = "";
      $("pager-top").innerHTML = "";
      $("pager-bottom").innerHTML = "";
      grid.innerHTML = "";
      return;
    }

    const filtered = getFiltered();

    if (state.category === "relic" && state.hero && !state.entryId) {
      const excl = filtered.filter((e) => e.exclusive && e.hero === state.hero);
      const prim = filtered.filter((e) => !e.exclusive && (e.primary_heroes || []).includes(state.hero));
      const extr = filtered.filter((e) => !e.exclusive && !(e.primary_heroes || []).includes(state.hero));
      $("result-meta").textContent = `共匹配 ${filtered.length} 件纪念品（${excl.length} 专属 · ${prim.length} 主池 · ${extr.length} 补充池）`;
      $("result-meta-bottom").textContent = "";
      $("pager-top").innerHTML = "";
      $("pager-bottom").innerHTML = "";
      let html = "";
      const addG = (t, arr) => {
        if (!arr.length) return;
        html += `<div class="group-banner"><h3>${t} · ${arr.length} 件</h3><span>展开条目查看完整效果、7020 数值变动与配置</span></div>`;
        html += arr.map((e) => renderCard(e)).join("");
      };
      addG("英雄专属", excl);
      addG("主池共享", prim);
      addG("补充池共享", extr);
      grid.innerHTML = html || `<div style="grid-column:1/-1;text-align:center;padding:36px;color:var(--muted);">没有符合条件的纪念品</div>`;
      wireCardActions();
      return;
    }

    if (state.category === "antique" && !state.entryId && filtered.length <= 60) {
      const pool = filtered.filter((e) => e.group === "pool");
      const craft = filtered.filter((e) => e.group === "craftable");
      const other = filtered.filter((e) => e.group === "other");
      $("result-meta").textContent = `共匹配 ${filtered.length} 件古董（英雄池 ${pool.length} · 其他可合成 ${craft.length} · 遗留定义 ${other.length}）`;
      $("result-meta-bottom").textContent = "";
      $("pager-top").innerHTML = "";
      $("pager-bottom").innerHTML = "";
      let html = "";
      const addG = (t, arr) => {
        if (!arr.length) return;
        html += `<div class="group-banner"><h3>${t} · ${arr.length} 件</h3><span>点击展开查看完整配方（带图标小件与子配方）、属性与英雄池</span></div>`;
        html += arr.map((e) => renderCard(e)).join("");
      };
      addG("英雄池古董（活跃可合成）", pool);
      addG("其他可合成古董", craft);
      addG("其他古董定义（非英雄商店池）", other);
      grid.innerHTML = html || `<div style="grid-column:1/-1;text-align:center;padding:36px;color:var(--muted);">没有符合条件的古董</div>`;
      wireCardActions();
      return;
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const start = (state.page - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);

    $("result-meta").textContent = state.entryId
      ? `正在查看单条定位：${state.entryId}（点击「清除筛选」返回全量图鉴）`
      : `共匹配 ${total.toLocaleString()} 条 · 当前显示第 ${total ? start + 1 : 0}–${start + slice.length} 条`;
    $("result-meta-bottom").textContent = total > PAGE_SIZE ? `第 ${state.page} / ${totalPages} 页` : "";
    renderPager($("pager-top"), state.page, totalPages);
    renderPager($("pager-bottom"), state.page, totalPages);

    if (!slice.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:42px;background:var(--panel);border:1px solid var(--line);border-radius:14px;color:var(--muted);">没有找到符合当前筛选条件的条目，试试清空搜索或切换分类。</div>`;
      return;
    }

    grid.innerHTML = slice.map((e) => renderCard(e, Boolean(state.entryId))).join("");
    wireCardActions();
  }

  function wireCardActions() {
    document.querySelectorAll("[data-pin]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = btn.dataset.pin;
        if (PINS.has(id)) PINS.delete(id); else PINS.add(id);
        btn.classList.toggle("pinned", PINS.has(id));
        btn.textContent = PINS.has(id) ? "★" : "☆";
        savePins();
      });
    });
    document.querySelectorAll("[data-open-entry]").forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        state.entryId = a.dataset.openEntry;
        state.page = 1;
        render();
        $("catalog").scrollIntoView({ behavior: "smooth" });
      });
    });
    document.querySelectorAll("[data-copy-id]").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(b.dataset.copyId);
          b.textContent = "已复制 ✓";
          setTimeout(() => { b.textContent = "复制"; }, 1200);
        } catch {}
      });
    });
    document.querySelectorAll("[data-jump-antique]").forEach((el) => {
      el.addEventListener("click", () => {
        state.category = "antique";
        state.entryId = el.dataset.jumpAntique;
        state.page = 1;
        render();
        $("catalog").scrollIntoView({ behavior: "smooth" });
      });
    });
    document.querySelectorAll("[data-pick-hero-inline]").forEach((el) => {
      el.addEventListener("click", () => {
        state.hero = el.dataset.pickHeroInline;
        state.entryId = "";
        state.page = 1;
        render();
        $("catalog").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderDrawer() {
    const body = $("drawer-body");
    const ids = [...PINS].filter((id) => ENTRY_MAP[id]);
    if (!ids.length) {
      body.innerHTML = `<div style="color:var(--muted);font-size:13px;padding:18px 0;">还没有收藏任何条目。<br/><br/>点击任意古董、纪念品或宝石卡片右上角的 <strong>☆</strong>，即可钉选到这里，并支持 <strong>⚖️ 同屏并排对比</strong>！</div>`;
      return;
    }
    body.innerHTML = ids.map((id) => {
      const e = ENTRY_MAP[id];
      const meta = CAT_META[e.category] || { label: e.category };
      return `
        <div class="drawer-item">
          <div style="display:flex;gap:10px;min-width:0;align-items:center;">
            ${e.icon ? `<img src="${esc(e.icon)}" alt="" style="width:36px;height:36px;border-radius:6px;object-fit:cover;flex-shrink:0;">` : ""}
            <div style="min-width:0;">
              <div style="font-size:11px;color:var(--hot);font-weight:700;">${esc(meta.label)}${e.cost ? ` · ${e.cost.toLocaleString()}g` : ""}</div>
              <div style="font-weight:800;font-size:13.5px;">${esc(e.title)}</div>
              ${e.recipes && e.recipes.length ? `<div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${esc(e.recipes[0].components.map(c => c.cn).join(" + "))}</div>` : ""}
            </div>
          </div>
          <div style="display:flex;gap:5px;flex-shrink:0;">
            <button class="clear-btn" style="padding:3px 7px;font-size:12px;" data-jump="${esc(id)}">查看</button>
            <button class="clear-btn" style="padding:3px 7px;font-size:12px;" data-unpin="${esc(id)}">×</button>
          </div>
        </div>`;
    }).join("");
    body.querySelectorAll("[data-unpin]").forEach((b) => {
      b.addEventListener("click", () => { PINS.delete(b.dataset.unpin); savePins(); render(); });
    });
    body.querySelectorAll("[data-jump]").forEach((b) => {
      b.addEventListener("click", () => {
        const e = ENTRY_MAP[b.dataset.jump];
        state.category = e.category;
        state.entryId = e.id;
        closeDrawer();
        render();
        $("catalog").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderCompareModal() {
    const ids = [...PINS].filter((id) => ENTRY_MAP[id]);
    const body = $("compare-body");
    if (!ids.length) {
      body.innerHTML = `<div style="text-align:center;padding:30px;color:var(--muted);">请先点击卡片右上角 ☆ 收藏至少 1~4 个条目再进行同屏对比！</div>`;
      return;
    }
    body.innerHTML = `<div class="compare-grid">${ids.slice(0, 6).map((id) => {
      const e = ENTRY_MAP[id];
      const meta = CAT_META[e.category] || { label: e.category };
      const rec = (e.recipes && e.recipes.length)
        ? `<div style="font-size:12px;color:var(--hot);">配方：${esc(e.recipes[0].components.map(c => c.cn).join(" + ") + (e.recipes[0].scroll_cost ? ` + 卷轴${e.recipes[0].scroll_cost}` : ""))}</div>`
        : "";
      const statLines = (e.stats && e.stats.length)
        ? `<dl class="antique-stats">${e.stats.slice(0, 10).map((s) => `<div class="antique-stat-row"><dt>${esc(s.label)}</dt><dd>${esc(s.val)}</dd></div>`).join("")}</dl>`
        : (e.rows && e.rows.length ? renderStatTable(e.rows) : "");
      return `
        <div class="compare-col">
          <div style="display:flex;align-items:center;gap:10px;">
            ${e.icon ? `<img src="${esc(e.icon)}" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover;">` : ""}
            <div>
              <div style="font-size:11px;color:var(--hot);font-weight:700;">${esc(meta.label)}${e.cost ? ` · ${e.cost.toLocaleString()}g` : ""} ${patchBadge(e)}</div>
              <div style="font-weight:800;font-size:15px;">${esc(e.title)}</div>
            </div>
          </div>
          ${rec}
          ${e.desc ? `<div style="font-size:12.5px;color:var(--muted);line-height:1.55;">${esc(e.desc)}</div>` : ""}
          ${renderDiffBox(e)}
          ${statLines}
        </div>`;
    }).join("")}</div>`;
  }

  function updateCalculator() {
    const actIdx = parseInt($("calc-act").value, 10);
    const rolls = parseInt($("calc-rolls").value, 10);
    const disc = parseInt($("calc-disc").value, 10);
    const stage = parseInt($("calc-stage").value, 10);

    $("calc-rolls-val").textContent = `${rolls} 次`;
    $("calc-disc-val").textContent = `${disc}g`;
    $("calc-stage-val").textContent = `第 ${stage} 关`;

    const base = [50, 125, 200][actIdx] || 50;
    const costAt = (n) => Math.max(0, base + 15 * n + 5 * n * n - disc);
    let total = 0;
    for (let i = 0; i < rolls; i++) total += costAt(i);
    const nthCost = costAt(rolls - 1);
    const legPct = (1.0 + 0.2 * (stage - 1)).toFixed(1);

    $("calc-next").textContent = `${nthCost.toLocaleString()}g`;
    $("calc-total").textContent = `${total.toLocaleString()}g`;
    $("calc-leg").textContent = `${legPct}%`;
    $("calc-rare").textContent = `8.0% / 30.0%`;
  }

  function openDrawer() { $("drawer").classList.add("open"); $("drawer-backdrop").classList.add("open"); }
  function closeDrawer() { $("drawer").classList.remove("open"); $("drawer-backdrop").classList.remove("open"); }

  function applyQuick(kind) {
    state.entryId = ""; state.q = ""; state.tier = ""; state.page = 1;
    if (kind === "antique_new") { state.category = "antique"; state.hero = ""; state.patchOnly = true; }
    else if (kind === "event_changed") { state.category = "event"; state.hero = ""; state.patchOnly = true; }
    else if (kind === "elite_new") { state.category = "elite"; state.hero = ""; state.patchOnly = true; }
    else if (kind === "hero_changed") { state.category = "hero"; state.hero = ""; state.patchOnly = true; }
    else if (kind === "bex") { state.category = "relic"; state.hero = "bex"; state.patchOnly = false; }
    else if (kind === "dawnbreaker") { state.category = "relic"; state.hero = "dawnbreaker"; state.patchOnly = false; }
    else if (kind === "gyro") { state.category = "relic"; state.hero = "gyrocopter"; state.patchOnly = false; }
    render();
    $("catalog").scrollIntoView({ behavior: "smooth" });
  }

  async function init() {
    const resp = await fetch("catalog.json" + IMG_VER);
    DATA = await resp.json();

    DATA.heroes.forEach((h) => { HERO_MAP[h.slug] = h; });
    DATA.entries.forEach((e) => {
      ENTRY_MAP[e.id] = e;
      if (e.category === "antique") ANTIQUE_IDS.add(e.id);
      e._search = buildSearchIndex(e);
    });

    const s = DATA.summary, c = s.categories;
    if ($("hero-total-cnt")) $("hero-total-cnt").textContent = s.total.toLocaleString();
    $("st-affixes").textContent = ((c.hero || 0) + (c.souvenir || 0) + (c.item || 0) + (c.eldritch || 0)).toLocaleString();
    $("st-relics").textContent = (c.relic || 0).toLocaleString();
    $("st-antiques").textContent = (c.antique || 0).toLocaleString();
    $("st-events").textContent = ((c.event || 0) + (c.elite || 0)).toLocaleString();
    $("st-diff").textContent = `+${s.patch_new} / ~${s.patch_changed}`;
    $("cta-patch-cnt").textContent = String(s.patch_new + s.patch_changed);
    $("spotlight-list").innerHTML = DATA.meta_7020.recent_changes.slice(0, 6).map((t) => `<li>${esc(t)}</li>`).join("");

    const hSel = $("hero-select");
    DATA.heroes.forEach((h) => {
      const opt = document.createElement("option");
      opt.value = h.slug;
      const suffix = h.tag === "NEW" ? " [7020新]" : h.tag === "ACT2" ? " [2幕解锁]" : "";
      opt.textContent = `${h.cn}${suffix} (${h.total_relics}纪念品 · ${h.antiques}古董)`;
      hSel.appendChild(opt);
    });

    const catWrap = $("categories");
    catWrap.innerHTML = CAT_ORDER.map((k) => {
      const m = CAT_META[k];
      const cnt = k === "" ? s.total : (c[k] || 0);
      return `<button class="pill" data-cat="${k}" aria-pressed="false" style="--accent:${m.color}">
        <span>${m.sym} ${m.label}</span>
        <span class="pill-cnt">${cnt}</span>
      </button>`;
    }).join("");

    catWrap.querySelectorAll(".pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = btn.dataset.cat;
        state.entryId = "";
        state.page = 1;
        if (!HERO_CATS.has(state.category)) state.hero = "";
        if (!TIER_CATS.has(state.category)) state.tier = "";
        render();
      });
    });

    let qTimer = null;
    $("q").addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { state.q = $("q").value; state.entryId = ""; state.page = 1; render(); }, 90);
    });
    $("hero-select").addEventListener("change", () => { state.hero = $("hero-select").value; state.entryId = ""; state.page = 1; render(); });
    $("tier-select").addEventListener("change", () => { state.tier = $("tier-select").value; state.entryId = ""; state.page = 1; render(); });
    $("sort-select").addEventListener("change", () => { state.sort = $("sort-select").value; state.page = 1; render(); });
    $("patch-only").addEventListener("click", () => { state.patchOnly = !state.patchOnly; state.entryId = ""; state.page = 1; render(); });
    $("clear-btn").addEventListener("click", () => {
      Object.assign(state, { category: "", hero: "", tier: "", q: "", patchOnly: false, sort: "patch_first", page: 1, entryId: "" });
      render();
    });

    // Bilingual toggle
    $("toggle-en").addEventListener("click", () => {
      const on = document.body.classList.toggle("show-en");
      $("toggle-en").setAttribute("aria-pressed", on ? "true" : "false");
    });

    // Expand/Collapse all
    $("expand-all-btn").addEventListener("click", () => {
      document.querySelectorAll("#results details.entry").forEach((d) => { d.open = true; });
    });
    $("collapse-all-btn").addEventListener("click", () => {
      document.querySelectorAll("#results details.entry").forEach((d) => { d.open = false; });
    });

    // CTAs & nav
    $("cta-patch").addEventListener("click", () => { state.category = ""; state.hero = ""; state.q = ""; state.entryId = ""; state.patchOnly = true; state.page = 1; render(); $("catalog").scrollIntoView({ behavior: "smooth" }); });
    $("cta-antiques").addEventListener("click", () => { state.category = "antique"; state.hero = ""; state.q = ""; state.entryId = ""; state.patchOnly = false; state.page = 1; render(); $("catalog").scrollIntoView({ behavior: "smooth" }); });
    $("cta-relics").addEventListener("click", () => { state.category = "relic"; state.hero = ""; state.q = ""; state.entryId = ""; state.patchOnly = false; state.page = 1; render(); $("catalog").scrollIntoView({ behavior: "smooth" }); });
    if ($("nav-antiques")) $("nav-antiques").addEventListener("click", (ev) => { ev.preventDefault(); $("cta-antiques").click(); });
    document.querySelectorAll("[data-quick]").forEach((el) => {
      el.addEventListener("click", (ev) => { ev.preventDefault(); applyQuick(el.dataset.quick); });
    });

    // Drawer & Compare Modal
    $("open-tray").addEventListener("click", openDrawer);
    $("close-tray").addEventListener("click", closeDrawer);
    $("drawer-backdrop").addEventListener("click", closeDrawer);
    $("clear-tray").addEventListener("click", () => { PINS.clear(); savePins(); render(); });
    $("open-compare").addEventListener("click", () => {
      closeDrawer();
      renderCompareModal();
      $("compare-backdrop").classList.add("open");
    });
    $("close-compare").addEventListener("click", () => { $("compare-backdrop").classList.remove("open"); });
    $("compare-backdrop").addEventListener("click", (ev) => { if (ev.target === $("compare-backdrop")) $("compare-backdrop").classList.remove("open"); });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        $("compare-backdrop").classList.remove("open");
        if ($("wechat-backdrop")) $("wechat-backdrop").classList.remove("open");
        closeDrawer();
      }
    });

    $("copy-tray").addEventListener("click", async () => {
      const txt = [...PINS].map((id) => {
        const e = ENTRY_MAP[id];
        if (!e) return "";
        const rec = (e.recipes && e.recipes.length) ? ` | 配方: ${e.recipes[0].components.map(c => c.cn).join("+")}` : "";
        return `• [${CAT_META[e.category]?.label || e.category}] ${e.title}${e.cost ? ` (${e.cost}g)` : ""}${rec}`;
      }).filter(Boolean).join("\n");
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        $("copy-tray").textContent = "已复制 ✓";
        setTimeout(() => { $("copy-tray").textContent = "复制文本"; }, 1600);
      } catch {}
    });

    // Calculator
    ["calc-act", "calc-rolls", "calc-disc", "calc-stage"].forEach((id) => {
      $(id).addEventListener("input", updateCalculator);
      $(id).addEventListener("change", updateCalculator);
    });
    updateCalculator();

    initShopMatrix();
    initCompBuilder();

    // One-click copy for Steam Friend ID
    document.querySelectorAll("[data-copy-steam]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sid = btn.dataset.copySteam;
        const hint = btn.querySelector(".steam-copy-hint");
        try {
          await navigator.clipboard.writeText(sid);
          if (hint) {
            hint.textContent = "已复制 ✓";
            setTimeout(() => { hint.textContent = "点击复制"; }, 1800);
          }
        } catch {
          window.prompt("复制 Steam 好友代码：", sid);
        }
      });
    });

    // WeChat Group QR Modal
    document.querySelectorAll("[data-open-wechat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if ($("wechat-backdrop")) $("wechat-backdrop").classList.add("open");
      });
    });
    if ($("close-wechat")) {
      $("close-wechat").addEventListener("click", () => $("wechat-backdrop").classList.remove("open"));
    }
    if ($("wechat-backdrop")) {
      $("wechat-backdrop").addEventListener("click", (ev) => {
        if (ev.target === $("wechat-backdrop")) $("wechat-backdrop").classList.remove("open");
      });
    }
    if ($("close-float-qr") && $("float-qr-dock")) {
      $("close-float-qr").addEventListener("click", () => $("float-qr-dock").classList.add("hidden"));
    }

    readURL();
    savePins();
    render();
  }

  // =========================================================================
  // Bidirectional Hero x Item Shop Pool Matrix (#shop-matrix)
  // =========================================================================
  function initShopMatrix() {
    const smData = DATA.shop_matrix;
    if (!smData || !$("sm-item-grid")) return;

    const ITEM_MAP = {};
    smData.items.forEach((it) => { ITEM_MAP[it.id] = it; });
    const COMP_META = smData.comp_meta || {};

    function compInfo(cid) {
      return COMP_META[cid] || ITEM_MAP[cid] || { cn: cid.replace("item_dc_", "").replace("item_", ""), icon: "", cost: 0, recipes: [] };
    }

    function recipePlainText(iid) {
      const m = compInfo(iid);
      if (!m.recipes || !m.recipes.length) return "基础散件（商店直接购买）";
      return m.recipes.map((r) => {
        const parts = r.comps.map((c) => {
          const cm = compInfo(c);
          return `${cm.cn}${cm.cost ? `(${cm.cost}g)` : ""}`;
        });
        if (r.scroll_cost > 0) parts.push(`图纸(${r.scroll_cost}g)`);
        return parts.join(" + ");
      }).join(" 或 ");
    }

    function renderRecipeBox(it) {
      const recs = it.recipes || [];
      const buildsInto = it.builds_into || [];
      const recLines = recs.length
        ? recs.map((r, rIdx) => {
            const compHtml = r.comps.map((cid) => {
              const cm = compInfo(cid);
              const clickable = Boolean(ITEM_MAP[cid]);
              return `<span class="sm-rec-comp ${clickable ? "clickable" : ""}" ${clickable ? `data-sm-jump="${esc(cid)}" title="点击查看「${esc(cm.cn)}」的合成与可用英雄"` : ""}>
                ${cm.icon ? `<img src="${imgUrl(cm.icon)}" alt="" />` : ""}
                <span>${esc(cm.cn)}</span>
                ${cm.cost ? `<span class="sm-rec-cost">${cm.cost.toLocaleString()}g</span>` : ""}
              </span>`;
            }).join(`<span class="sm-rec-plus">+</span>`);

            const scrollHtml = r.scroll_cost > 0
              ? `<span class="sm-rec-plus">+</span><span class="sm-rec-comp sm-rec-scroll"><img src="${imgUrl("art/items/recipe.png")}" alt="" /><span>图纸</span><span class="sm-rec-cost">${r.scroll_cost.toLocaleString()}g</span></span>`
              : `<span class="sm-rec-noscroll">无需图纸</span>`;

            // Sub-recipes for craftable first-level components (deduped)
            const seenSub = new Set();
            const subRows = [];
            r.comps.forEach((cid) => {
              if (seenSub.has(cid)) return;
              seenSub.add(cid);
              const cm = compInfo(cid);
              if (cm.recipes && cm.recipes.length) {
                const sr = cm.recipes[0];
                const sp = sr.comps.map((sc) => {
                  const scm = compInfo(sc);
                  return `<span class="sm-sub-chip">${scm.icon ? `<img src="${imgUrl(scm.icon)}" alt="" />` : ""}${esc(scm.cn)}${scm.cost ? ` <em>${scm.cost}g</em>` : ""}</span>`;
                }).join(`<span class="sm-rec-plus">+</span>`);
                const ssc = sr.scroll_cost > 0 ? `<span class="sm-rec-plus">+</span><span class="sm-sub-chip">图纸 <em>${sr.scroll_cost}g</em></span>` : "";
                subRows.push(`<div class="sm-sub-row"><span class="sm-sub-lead">↳ ${esc(cm.cn)}：</span>${sp}${ssc}</div>`);
              }
            });

            return `
              <div class="sm-rec-line">
                ${recs.length > 1 ? `<span class="sm-rec-alt">路线${rIdx + 1}</span>` : ""}
                <div class="sm-rec-flow">${compHtml}${scrollHtml}</div>
              </div>
              ${subRows.length ? `<div class="sm-sub-wrap">${subRows.join("")}</div>` : ""}
            `;
          }).join("")
        : `<div class="sm-rec-base">基础散件 · 商店直接购买（无需合成）</div>`;

      const intoHtml = buildsInto.length
        ? `<div class="sm-into-row">
            <span class="sm-sub-lead">⬆️ 可合成：</span>
            ${buildsInto.map((bid) => {
              const bm = compInfo(bid);
              return `<button class="sm-into-chip" data-sm-jump="${esc(bid)}">
                ${bm.icon ? `<img src="${imgUrl(bm.icon)}" alt="" />` : ""}
                <span>${esc(bm.cn)}</span>
                ${bm.cost ? `<span class="sm-rec-cost">${bm.cost.toLocaleString()}g</span>` : ""}
              </button>`;
            }).join("")}
          </div>`
        : "";

      return `
        <div class="sm-recipe-box">
          <div class="sm-recipe-head">
            ${it.icon ? `<img src="${imgUrl(it.icon)}" alt="" />` : ""}
            <strong>${esc(it.cn)}</strong>
            <span class="en-inline">${esc(it.en)}</span>
            ${it.cost ? `<span class="sm-recipe-total">总价 ${it.cost.toLocaleString()}g</span>` : ""}
            <span class="sm-recipe-tag">7.42 合成路线</span>
          </div>
          ${recLines}
          ${intoHtml}
        </div>
      `;
    }

    function renderMiniRecipeStrip(it) {
      if (!it.recipes || !it.recipes.length) return "";
      const r0 = it.recipes[0];
      const icons = r0.comps.map((cid) => {
        const cm = compInfo(cid);
        return cm.icon
          ? `<img class="sm-mini-comp" src="${imgUrl(cm.icon)}" alt="${esc(cm.cn)}" title="${esc(cm.cn)}${cm.cost ? ` (${cm.cost}g)` : ""}" />`
          : `<span class="sm-mini-more">${esc(cm.cn)}</span>`;
      }).join(`<span class="sm-mini-plus">+</span>`);
      const sc = r0.scroll_cost > 0 ? `<span class="sm-mini-plus">+</span><span class="sm-mini-scroll" title="图纸 ${r0.scroll_cost}g">📜${r0.scroll_cost}</span>` : "";
      const alt = it.recipes.length > 1 ? `<span class="sm-mini-more">(${it.recipes.length}路线)</span>` : "";
      return `<div class="sm-mini-rec" title="合成：${esc(recipePlainText(it.id))}"><span class="sm-mini-rec-lbl">合成</span>${icons}${sc}${alt}</div>`;
    }

    const smState = {
      mode: "item", // "item" | "hero"
      kind: "all",  // "all" | "item" | "antique" | "component" | "lto"
      q: "",
      selectedItems: ["item_mage_slayer"], // Default highlight a super popular example!
      hero: "gyrocopter",
    };

    const KIND_TABS = [
      { key: "all",       label: "全部装备",       cnt: smData.items.length },
      { key: "item",      label: "⚔️ 商店大件",    cnt: smData.items.filter((x) => x.kind === "item").length },
      { key: "antique",   label: "🏺 可合古董",    cnt: smData.items.filter((x) => x.kind === "antique").length },
      { key: "component", label: "🧩 关键中间件",  cnt: smData.items.filter((x) => x.kind === "component").length },
      { key: "lto",       label: "⚡ 限时特惠全员池", cnt: smData.items.filter((x) => x.lto_global).length },
    ];

    function itemHeroesSet(it) {
      const s = new Set(it.direct_heroes || []);
      Object.keys(it.via_heroes || {}).forEach((h) => s.add(h));
      Object.keys(it.lto_upgrade_heroes || {}).forEach((h) => s.add(h));
      return s;
    }

    function heroItemSourceTags(heroSlug, it) {
      const tags = [];
      if ((it.direct_heroes || []).includes(heroSlug)) {
        if (it.kind === "antique") tags.push(`<span class="sm-src-tag sm-src-antique">古董池</span>`);
        else tags.push(`<span class="sm-src-tag sm-src-direct">商店大件</span>`);
      }
      const viaParents = (it.via_heroes || {})[heroSlug];
      if (viaParents && viaParents.length) {
        const pNames = viaParents.slice(0, 2).map((pid) => ITEM_MAP[pid]?.cn || pid.replace("item_dc_", "").replace("item_", "")).join(" / ");
        const more = viaParents.length > 2 ? ` 等${viaParents.length}件` : "";
        tags.push(`<span class="sm-src-tag sm-src-via">合成 ${esc(pNames)}${more} 刷出</span>`);
      }
      const ltoBase = (it.lto_upgrade_heroes || {})[heroSlug];
      if (ltoBase) {
        const bCn = ITEM_MAP[ltoBase]?.cn || ltoBase;
        tags.push(`<span class="sm-src-tag sm-src-lto">限时 ${esc(bCn)} 升阶</span>`);
      }
      return tags.join("");
    }

    function setMode(mode) {
      smState.mode = mode;
      $("sm-mode-item").classList.toggle("active", mode === "item");
      $("sm-mode-hero").classList.toggle("active", mode === "hero");
      $("sm-mode-item").setAttribute("aria-pressed", mode === "item" ? "true" : "false");
      $("sm-mode-hero").setAttribute("aria-pressed", mode === "hero" ? "true" : "false");
      $("sm-item-view").style.display = mode === "item" ? "" : "none";
      $("sm-hero-view").style.display = mode === "hero" ? "" : "none";
      if (mode === "hero") renderHeroView();
      else renderItemView();
    }

    function renderKindPills() {
      $("sm-kind-pills").innerHTML = KIND_TABS.map((t) => `
        <button class="pill" data-sm-kind="${t.key}" aria-pressed="${smState.kind === t.key ? "true" : "false"}">
          <span>${t.label}</span>
          <span class="pill-cnt">${t.cnt}</span>
        </button>
      `).join("");
      $("sm-kind-pills").querySelectorAll(".pill").forEach((b) => {
        b.addEventListener("click", () => {
          smState.kind = b.dataset.smKind;
          renderItemView();
        });
      });
    }

    function renderSelectionPanel() {
      const panel = $("sm-selection-panel");
      if (!smState.selectedItems.length) {
        panel.innerHTML = "";
        return;
      }
      const selObjs = smState.selectedItems.map((id) => ITEM_MAP[id]).filter(Boolean);
      // Compute hero intersection across all selected items
      let matched = DATA.heroes.map((h) => h.slug);
      selObjs.forEach((it) => {
        const set = itemHeroesSet(it);
        if (it.kind === "lto_only" && set.size === 0) return; // all 31 via LTO
        matched = matched.filter((slug) => set.has(slug));
      });
      // Also compute LTO-inclusive intersection when any selected item is in global LTO pool
      const hasLtoSel = selObjs.some((x) => x.lto_global);
      let ltoMatched = [];
      if (hasLtoSel) {
        ltoMatched = DATA.heroes.map((h) => h.slug);
        selObjs.forEach((it) => {
          if (it.lto_global) return; // reachable by all 31 heroes via LTO
          const set = itemHeroesSet(it);
          ltoMatched = ltoMatched.filter((slug) => set.has(slug));
        });
      }
      const displayHeroes = matched.length ? matched : ltoMatched;
      const usingLtoFallback = !matched.length && ltoMatched.length > 0;
      const singleAllLto = selObjs.length === 1 && selObjs[0].lto_global && selObjs[0].kind !== "lto_only";
      const hasMageSlayer = selObjs.some((x) => x.id === "item_mage_slayer");

      const ltoGlobalNames = selObjs.filter((x) => x.lto_global).map((x) => x.cn);
      const chipsHtml = selObjs.map((it) => `
        <button class="sm-sel-chip" data-sm-unpick="${esc(it.id)}" title="点击移除">
          ${it.icon ? `<img src="${imgUrl(it.icon)}" alt="" />` : ""}
          <span>${esc(it.cn)}</span>
          <span style="opacity:.75;">×</span>
        </button>
      `).join("");

      const heroesHtml = displayHeroes.length
        ? `<div class="sm-match-heroes">${displayHeroes.map((slug) => {
            const h = HERO_MAP[slug];
            if (!h) return "";
            const rows = selObjs.map((it) => {
              const st = heroItemSourceTags(slug, it);
              if (!st && it.lto_global) return selObjs.length > 1
                ? `<div style="font-size:11px;color:var(--muted);margin-top:3px;"><strong>${esc(it.cn)}</strong>：<span class="sm-src-tag sm-src-lto">限时特惠全员可刷</span></div>`
                : `<div class="sm-src-tags"><span class="sm-src-tag sm-src-lto">限时特惠全员可刷</span></div>`;
              return selObjs.length > 1
                ? `<div style="font-size:11px;color:var(--muted);margin-top:3px;"><strong>${esc(it.cn)}</strong>：${st}</div>`
                : `<div class="sm-src-tags">${st}</div>`;
            }).join("");
            return `
              <div class="sm-hero-match-card" data-sm-inspect-hero="${esc(slug)}" title="点击查看 ${esc(h.cn)} 完整商店装备池">
                <img src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:700;font-size:13px;color:var(--ink);">${esc(h.cn)} <span class="en-inline">${esc(h.en)}</span></div>
                  ${rows}
                </div>
              </div>
            `;
          }).join("")}</div>`
        : `<div style="color:#ff9e9e;font-size:13px;padding:6px 2px;">没有单一英雄的商店池同时包含以上全部 ${selObjs.length} 件装备（可点击上方装备标签移除其中一件再查）。</div>`;

      const recipesHtml = `<div class="sm-recipes-stack">${selObjs.map((it) => renderRecipeBox(it)).join("")}</div>`;
      const reachBadgeText = usingLtoFallback
        ? `常规池 0 位 · ⚡ 含限时特惠 ${ltoMatched.length} / 31 位可组合`
        : singleAllLto
          ? `常规池 ${matched.length} 位 · ⚡ 限时特惠全 31 位可刷`
          : `${matched.length} / 31 位英雄可买`;

      panel.innerHTML = `
        <div class="sm-sel-panel">
          <div class="sm-sel-head">
            <div class="sm-sel-chips">
              <span style="font-size:13px;font-weight:700;color:var(--ink);">已选装备（${selObjs.length}）：</span>
              ${chipsHtml}
              <span class="badge b-new">${reachBadgeText}</span>
            </div>
            <button class="clear-btn" id="sm-unpick-all" style="padding:4px 10px;font-size:12px;">清空选中</button>
          </div>
          ${recipesHtml}
          ${ltoGlobalNames.length ? `<div style="font-size:12px;color:#8ad3ff;">⚡ 提示：<strong>${esc(ltoGlobalNames.join("、"))}</strong> 位于「27 件全局限时特惠池」，<strong>全 31 位英雄</strong>（含斧王、火枪等非常规池英雄）均有概率在商店「限时特惠槽」直接刷出！${usingLtoFallback ? "（下方已自动按「常规池 + 限时特惠」为你列出可组合英雄）" : ""}</div>` : ""}
          ${hasMageSlayer ? `<div style="font-size:12px;color:var(--green);">💡 <strong>实测跨池黑科技</strong>：除下列 9 位常规池稳出英雄外，其余 22 位英雄若在「限时特惠槽」买到全局池里的<strong>猎鹰战刃</strong>，点开猎鹰战刃的合成树（亲王短匕）同样可以解锁购买<strong>原版法师克星</strong>！</div>` : ""}
          ${heroesHtml}
        </div>
      `;

      panel.querySelectorAll("[data-sm-jump]").forEach((el) => {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const targetId = el.dataset.smJump;
          if (ITEM_MAP[targetId]) {
            smState.selectedItems = [targetId];
            renderItemView();
          }
        });
      });

      panel.querySelectorAll("[data-sm-unpick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          smState.selectedItems = smState.selectedItems.filter((x) => x !== btn.dataset.smUnpick);
          renderItemView();
        });
      });
      if ($("sm-unpick-all")) {
        $("sm-unpick-all").addEventListener("click", () => {
          smState.selectedItems = [];
          renderItemView();
        });
      }
      panel.querySelectorAll("[data-sm-inspect-hero]").forEach((el) => {
        el.addEventListener("click", () => {
          smState.hero = el.dataset.smInspectHero;
          setMode("hero");
        });
      });
    }

    function renderItemView() {
      renderKindPills();
      renderSelectionPanel();

      const q = smState.q.trim().toLowerCase();
      const list = smData.items.filter((it) => {
        if (smState.kind === "item" && it.kind !== "item") return false;
        if (smState.kind === "antique" && it.kind !== "antique") return false;
        if (smState.kind === "component" && it.kind !== "component") return false;
        if (smState.kind === "lto" && !it.lto_global) return false;
        if (q) {
          const hay = `${it.cn} ${it.en} ${it.id}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      $("sm-item-meta").textContent = `显示 ${list.length} / ${smData.items.length} 件可购装备 · 已选中 ${smState.selectedItems.length} 件`;

      const kindBadge = {
        item: `<span class="sm-src-tag sm-src-direct">大件</span>`,
        antique: `<span class="sm-src-tag sm-src-antique">古董</span>`,
        component: `<span class="sm-src-tag sm-src-via">中间件</span>`,
        lto_only: `<span class="sm-src-tag sm-src-lto">仅限时</span>`,
      };

      $("sm-item-grid").innerHTML = list.map((it) => {
        const heroes = [...itemHeroesSet(it)];
        const isSel = smState.selectedItems.includes(it.id);
        const preview = heroes.slice(0, 10).map((slug) => {
          const h = HERO_MAP[slug];
          return h ? `<img class="sm-mini-hero" src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" title="${esc(h.cn)}" />` : "";
        }).join("");
        const more = heroes.length > 10 ? `<span class="sm-mini-more">+${heroes.length - 10}</span>` : "";
        const reachTxt = it.kind === "lto_only"
          ? "全 31 英雄限时特惠"
          : it.lto_global
            ? `常规 ${heroes.length} 位 · 全员限时可刷`
            : `${heroes.length} / 31 英雄`;
        return `
          <div class="sm-item-card ${isSel ? "selected" : ""}" data-sm-toggle="${esc(it.id)}">
            <div class="sm-item-top">
              ${it.icon ? `<img class="sm-item-icon" src="${imgUrl(it.icon)}" alt="${esc(it.cn)}" />` : ""}
              <div style="min-width:0;flex:1;">
                <div class="sm-item-name">${esc(it.cn)} <span class="en-inline">${esc(it.en)}</span></div>
                <div class="sm-item-meta">
                  ${kindBadge[it.kind] || ""}
                  ${it.cost ? `<span style="color:var(--tier3);font-weight:700;">${it.cost.toLocaleString()}g</span>` : ""}
                  <span>${reachTxt}</span>
                  ${it.lto_global && it.kind !== "lto_only" ? `<span class="sm-src-tag sm-src-lto">限时全员</span>` : ""}
                </div>
              </div>
            </div>
            ${renderMiniRecipeStrip(it)}
            ${heroes.length ? `<div class="sm-mini-heroes">${preview}${more}</div>` : `<div style="font-size:11.5px;color:#8ad3ff;">⚡ 仅通过限时特惠栏位全员随机刷新</div>`}
          </div>
        `;
      }).join("");

      $("sm-item-grid").querySelectorAll("[data-sm-toggle]").forEach((card) => {
        card.addEventListener("click", () => {
          const id = card.dataset.smToggle;
          if (smState.selectedItems.includes(id)) {
            smState.selectedItems = smState.selectedItems.filter((x) => x !== id);
          } else {
            smState.selectedItems.push(id);
          }
          renderItemView();
        });
      });
    }

    function renderHeroView() {
      $("sm-hero-picker").innerHTML = DATA.heroes.map((h) => `
        <button class="sm-hero-btn ${smState.hero === h.slug ? "active" : ""}" data-sm-h="${esc(h.slug)}">
          <img src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(h.cn)}</span>
        </button>
      `).join("");
      $("sm-hero-picker").querySelectorAll("[data-sm-h]").forEach((btn) => {
        btn.addEventListener("click", () => {
          smState.hero = btn.dataset.smH;
          renderHeroView();
        });
      });

      const h = HERO_MAP[smState.hero] || DATA.heroes[0];
      if (!h) return;

      // Gather key craftable components reachable by this hero
      const comps = smData.items
        .filter((it) => it.kind === "component" && (it.via_heroes || {})[h.slug])
        .sort((a, b) => (b.cost || 0) - (a.cost || 0));

      const mkItemChip = (id, cn, icon, cost, extra) => `
        <button class="sm-detail-chip" data-sm-jump-item="${esc(id)}" title="合成：${esc(recipePlainText(id))}｜点击查看完整合成路线 & 反查共有英雄">
          ${icon ? `<img src="${imgUrl(icon)}" alt="" />` : ""}
          <span>
            <strong>${esc(cn)}</strong>
            ${cost ? `<span class="sub"> ${cost.toLocaleString()}g</span>` : ""}
            ${extra ? `<span class="sub"> · ${extra}</span>` : ""}
          </span>
        </button>
      `;

      const ltoHtml = (h.lto_upgrades && h.lto_upgrades.length)
        ? `<div>
            <h4 class="sm-hero-sec-title">⚡ 专属限时特惠自动升阶（${h.lto_upgrades.length}）</h4>
            <div class="sm-chip-grid">
              ${h.lto_upgrades.map((u) => mkItemChip(u.upgrade_id, u.upgrade_cn, u.upgrade_icon, 0, `由 ${esc(u.base_cn)} 升阶`)).join("")}
            </div>
          </div>`
        : "";

      const regularIds = new Set([...(h.shop_items || []).map((x) => x.id), ...(h.shop_antiques || []).map((x) => x.id)]);
      const ltoExtra = smData.items
        .filter((it) => it.lto_global && !regularIds.has(it.id))
        .sort((a, b) => (b.cost || 0) - (a.cost || 0));
      const ltoGlobalHtml = ltoExtra.length
        ? `<div>
            <h4 class="sm-hero-sec-title" style="color:#8ad3ff;">🎲 全局限时特惠池也可刷出（${ltoExtra.length} 件 · 全 31 英雄共享）</h4>
            <div class="sm-chip-grid">
              ${ltoExtra.map((x) => mkItemChip(x.id, x.cn, x.icon, x.cost, "限时特惠")).join("")}
            </div>
          </div>`
        : "";

      $("sm-hero-detail").innerHTML = `
        <div class="sm-hero-detail-box">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
            <div style="display:flex;align-items:center;gap:12px;">
              <img class="hero-banner-img" src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
              <div>
                <div style="font-size:17px;font-weight:800;color:var(--ink);">${esc(h.cn)} <span style="font-size:13px;color:var(--dim);font-weight:500;">${esc(h.en)}</span></div>
                <div style="font-size:12.5px;color:var(--muted);margin-top:2px;">
                  商店大件 <strong>${(h.shop_items || []).length}</strong> · 可合古董 <strong>${(h.shop_antiques || []).length}</strong> · 衍生中间件 <strong>${comps.length}</strong>（点击任意装备可反查其他共有英雄）
                </div>
              </div>
            </div>
            <button class="btn-ghost" id="sm-hero-open-catalog" style="padding:6px 12px;font-size:12.5px;">去主图鉴看 ${esc(h.cn)} 全部技能与纪念品 →</button>
          </div>

          <div>
            <h4 class="sm-hero-sec-title">⚔️ 商店成品大件（${(h.shop_items || []).length}）</h4>
            <div class="sm-chip-grid">
              ${(h.shop_items || []).map((x) => mkItemChip(x.id, x.cn, x.icon, x.cost, "")).join("")}
            </div>
          </div>

          <div>
            <h4 class="sm-hero-sec-title">🏺 专属可合古董（${(h.shop_antiques || []).length}）</h4>
            <div class="sm-chip-grid">
              ${(h.shop_antiques || []).map((x) => mkItemChip(x.id, x.cn, x.icon, x.cost, "")).join("")}
            </div>
          </div>

          ${ltoHtml}
          ${ltoGlobalHtml}

          <div>
            <h4 class="sm-hero-sec-title">🧩 随合成路线刷出的关键中间件 / 散件（${comps.length}）</h4>
            <div class="sm-chip-grid">
              ${comps.map((c) => {
                const parents = (c.via_heroes[h.slug] || []).slice(0, 2).map((pid) => ITEM_MAP[pid]?.cn || pid).join("/");
                return mkItemChip(c.id, c.cn, c.icon, c.cost, `→ ${esc(parents)}`);
              }).join("")}
            </div>
          </div>
        </div>
      `;

      $("sm-hero-detail").querySelectorAll("[data-sm-jump-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          smState.selectedItems = [btn.dataset.smJumpItem];
          smState.kind = "all";
          smState.q = "";
          if ($("sm-q")) $("sm-q").value = "";
          setMode("item");
          $("shop-matrix").scrollIntoView({ behavior: "smooth" });
        });
      });
      if ($("sm-hero-open-catalog")) {
        $("sm-hero-open-catalog").addEventListener("click", () => {
          state.category = "";
          state.hero = h.slug;
          state.entryId = "";
          state.q = "";
          state.tier = "";
          state.patchOnly = false;
          state.page = 1;
          render();
          $("catalog").scrollIntoView({ behavior: "smooth" });
        });
      }
    }

    // Bind events
    $("sm-mode-item").addEventListener("click", () => setMode("item"));
    $("sm-mode-hero").addEventListener("click", () => setMode("hero"));
    let smTimer = null;
    $("sm-q").addEventListener("input", () => {
      clearTimeout(smTimer);
      smTimer = setTimeout(() => { smState.q = $("sm-q").value; renderItemView(); }, 80);
    });
    $("sm-clear").addEventListener("click", () => {
      smState.q = "";
      smState.kind = "all";
      smState.selectedItems = [];
      $("sm-q").value = "";
      renderItemView();
    });
    document.querySelectorAll("[data-sm-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.smPick;
        if (!smState.selectedItems.includes(id)) smState.selectedItems = [id];
        smState.kind = "all";
        smState.q = "";
        $("sm-q").value = "";
        setMode("item");
      });
    });

    window.__openShopMatrixItem = (id) => {
      if (!ITEM_MAP[id]) return;
      smState.selectedItems = [id];
      smState.kind = "all";
      smState.q = "";
      if ($("sm-q")) $("sm-q").value = "";
      setMode("item");
      $("shop-matrix").scrollIntoView({ behavior: "smooth" });
    };

    renderItemView();
  }

  /* ============================================================
     High-Difficulty Interactive 4-Hero Team Comp Builder (难5+ / 疯魔)
     ============================================================ */
  function initCompBuilder() {
    if (!$("comp-builder") || !DATA.shop_matrix) return;

    const ITEM_MAP = {};
    DATA.shop_matrix.items.forEach((it) => { ITEM_MAP[it.id] = it; });

    const heroCanBuy = (slug, itemId) => {
      const it = ITEM_MAP[itemId];
      if (!it) return false;
      if (it.lto_global) return true;
      if ((it.direct_heroes || []).includes(slug)) return true;
      if (it.via_heroes && it.via_heroes[slug]) return true;
      if (it.lto_upgrade_heroes && it.lto_upgrade_heroes[slug]) return true;
      return false;
    };

    const MAGE_SLAYER_HEROES = new Set(Object.keys(ITEM_MAP.item_mage_slayer?.via_heroes || {}));
    const ARCANIST_HEROES = new Set(ITEM_MAP.item_dc_arcanists_armor?.direct_heroes || []);

    // Verified per-hero high-difficulty build profiles (100% matched to catalog.json shop & relic pools)
    const HERO_GUIDES = {
      mars: {
        shortTag: "🔥 大招庆功宴叠攻+回血核心",
        souvenirs: ["大角斗场", "全面谴戒", "军团战旗"],
        items: ["item_ultimate_scepter", "item_wind_waker", "item_octarine_core", "item_dc_quickening_charm", "item_black_king_bar", "item_dc_arcanists_armor"],
        gems: "【A 杖必出】优先镶嵌「大角斗场 +1 墙 / +2s 持续」（传说）+「热血竞技场冷却 / 庆功宴击杀加攻回血」+「风之杖 物品额外充能 +1」。",
        tips: "绝对战术核心！出 A 杖后，大招竞技场内每死 1 个敌人，全队场内友军 100% 满额共享回复 20% 血蓝 + 叠加 +25% 攻击力（10秒，可无限叠）！配合「大角斗场」2~3 层同心盾墙叠加效果，团战主动把小怪/木偶兵圈进大招，让炮台站墙内杀小怪直接叠满核弹攻击力+狂回血，容错与爆发双拉满。"
      },
      lina: {
        shortTag: "💥 远程核弹炮台 · 难8实测33.8万Boss伤",
        souvenirs: ["隐燃之魂", "最亮核心", "龙翼"],
        items: ["item_greater_crit", "item_dc_ballista", "item_satanic", "item_hurricane_pike", "item_wind_waker", "item_treads_of_ermacor"],
        gems: "【全队喂宝石】全队把刷到的「装备基础属性 +%」（稀世/传说）集中砸到莉娜的大炮上（实测可叠 +275%）；弩炮与撒旦优先镶「物品额外充能 +1」。",
        tips: "吃玛尔斯「庆功宴」收益最高的顶级炮台！进 Boss 房先站进玛尔斯竞技场，趁清小怪瞬间叠满炽魂 + 多层庆功宴百分比攻击力，再对着科里奥克奇/真身倾泻大炮暴击；真身双倍滚轮逼近时直接大吹风自保或大推推拉身位。"
      },
      gyrocopter: {
        shortTag: "✈️ 全能法克/炮台双修 · 可买法师克星",
        souvenirs: ["火箭装置", "燃油阵列", "僚机徽章"],
        items: ["item_mage_slayer", "item_greater_crit", "item_dc_vindicators_axe", "item_satanic", "item_wind_waker", "item_dc_ballista"],
        gems: "法克流必把「装备基础属性 +%」全砸给原版法师克星（千万别合亲王短刀！）；零法克炮台流则把基础属性宝石全砸大炮或 7020 新古董复仇者之斧。",
        tips: "高射火炮全屏 AOE 清小怪极快，完美触发玛尔斯竞技场「庆功宴」叠攻！若走法克流，自己高攻速挂 debuff 或把叠满宝石的法克直接共享给莉娜/风行，木偶王全套法伤瞬间变刮痧。"
      },
      sniper: {
        shortTag: "🎯 超远射程炮台 · 弹鼓无脑站撸",
        souvenirs: ["弹鼓", "短管枪筒", "高射炮弹"],
        items: ["item_greater_crit", "item_dc_ballista", "item_satanic", "item_hurricane_pike", "item_wind_waker", "item_black_king_bar"],
        gems: "「装备基础属性 +%」集中砸代达罗斯之殇（大炮）；弩炮/大吹风补「物品额外充能 +1」；技能石优先瞄准攻速与爆头伤害。",
        tips: "超远攻击距离让他在玛尔斯盾墙后方极其安逸地输出，开「弹鼓」叠满攻速后配合玛尔斯大招杀怪加攻，Boss 血条融化极快；注意留大推推与大吹风躲真身贴脸滚轮与紫线。"
      },
      windrunner: {
        shortTag: "🌪️ 远程法克+全局风行光环 · 双流派通吃",
        souvenirs: ["散射棱镜", "带刃箭羽", "晴风细绳"],
        items: ["item_mage_slayer", "item_greater_crit", "item_dc_ballista", "item_hurricane_pike", "item_wind_waker", "item_octarine_core"],
        gems: "法克流主砸原版法师克星基础属性（绝不合亲王短刀）；副砸集中火力冷却/伤害与大吹风额外充能。",
        tips: "集中火力超高攻速是全游最稳定的远程法克挂件，「带刃箭羽」还能把风行变成全队闪避光环大幅拉高容错，配合玛尔斯庆功宴打爆发同样一流。"
      },
      muerta: {
        shortTag: "👻 法克炮台 · 越界无视物免暴力清场",
        souvenirs: ["越界行者之衣", "神枪手燧发枪", "无休之弹"],
        items: ["item_mage_slayer", "item_greater_crit", "item_mjollnir", "item_hurricane_pike", "item_wind_waker", "item_octarine_core"],
        gems: "法克流全砸原版法师克星基础属性；技能石主拿神枪在手触发率、越界持续时间与冷却缩减。",
        tips: "既能买法师克星又自带顶级弹跳爆发，开越界自带飞行移速躲地形极强；站在玛尔斯大招里清完一波小怪直接延长越界时间 + 叠满庆功宴攻击力。"
      },
      snapfire: {
        shortTag: "🔥 散射铁手炮台 · 饼干救队友+高爆清场",
        souvenirs: ["散射铁手", "翻糖饼干", "自动火炮"],
        items: ["item_greater_crit", "item_dc_ballista", "item_satanic", "item_hurricane_pike", "item_wind_waker", "item_black_king_bar"],
        gems: "「装备基础属性 +%」集中喂大炮；霹雳铁手次数/减甲宝石优先度极高；补大吹风额外充能。",
        tips: "拿「散射铁手」后普攻同时轰 3 个目标，配合玛尔斯大招清怪叠攻速度极快；「翻糖饼干」还能在危急时刻把队友顶出滚轮轨道并回血。"
      },
      mirana: {
        shortTag: "🌙 团队隐身魔抗+远程物理炮台",
        souvenirs: ["旭日箭袋", "月行者鞍座", "唤星者之视"],
        items: ["item_greater_crit", "item_dc_ballista", "item_satanic", "item_hurricane_pike", "item_wind_waker", "item_butterfly"],
        gems: "大炮主吃「装备基础属性 +%」；跳跃充能与星落冷却石提升机动与清杂效率。",
        tips: "「月行者鞍座」落地给周围队友套隐身 +20% 魔抗，本身高机动极难死；注意白虎商店买不到法师克星，走法克流需由 1 号位队友出法克后共享给她或队友挂。"
      },
      axe: {
        shortTag: "🪓 难8实测最硬前排 · 仅3死吃10.7万伤",
        souvenirs: ["血腥战旗", "血腥浓汤", "狂暴旋翼"],
        items: ["item_pipe", "item_consecrated_wraps", "item_dc_paladin_sword", "item_arcane_blink", "item_dc_arcanists_armor", "item_treads_of_ermacor"],
        gems: "优先给奥术师护甲/洞察烟斗镶「物品额外充能 +1」与「主动技能 +25%」；技能石优先狂战士之吼护甲/持续时间与反击螺旋。",
        tips: "顶在炮台最前面用「血腥战旗」7秒持续嘲讽锁死所有精英怪与木偶小兵，直接帮队友拉进玛尔斯竞技场收割！「血腥浓汤」还能把吸血共享给 600 码内队友，全局稳如泰山。"
      },
      shredder: {
        shortTag: "🪚 活性护甲铁人 · 锯链给队友套满盾",
        souvenirs: ["生命锯链", "带刺护板", "扭曲锯刃"],
        items: ["item_dc_arcanists_armor", "item_shivas_guard", "item_octarine_core", "item_wind_waker", "item_guardian_greaves", "item_bloodstone"],
        gems: "奥术师护甲优先镶「物品额外充能 +1」+「主动强化」；技能石堆活性护甲上限与飞轮纯粹伤害。",
        tips: "既是最硬的常规肉盾，又能商店直出奥术师护甲！拿「生命锯链」直接钩炮台队友，瞬间把满层活性护甲 + 高额护盾套在炮台身上，高难防暴毙神技。"
      },
      legion_commander: {
        shortTag: "⚔️ 强攻驱散+奥术甲前排 · 友军共享勇气反击",
        souvenirs: ["石堂城护手", "焚火烙印", "古铜军团徽章"],
        items: ["item_dc_arcanists_armor", "item_assault", "item_satanic", "item_black_king_bar", "item_dc_paladin_sword", "item_ristuls_devotion"],
        gems: "奥术师护甲镶「物品额外充能 +1」；强攻冷却与攻速/生命恢复宝石拉满。",
        tips: "强攻自带强驱散（瞬间解精英怪控制/减益）和高额攻速回血，完美奶炮台；「石堂城护手」让全队攻击都有概率触发勇气之霎反击，兼顾前排坦度与团队增伤。"
      },
      dawnbreaker: {
        shortTag: "☀️ 7020新英雄 · 全图大招救场+奥术甲",
        souvenirs: ["脉冲星爆", "闪光重锤", "太阳能电池"],
        items: ["item_dc_arcanists_armor", "item_guardian_greaves", "item_shivas_guard", "item_assault", "item_satanic", "item_black_king_bar"],
        gems: "奥术师护甲镶「物品额外充能 +1」；天光现世冷却/治疗与熠熠生辉宝石优先。",
        tips: "7020 超强新前排！大招全图飞降晕怪+群体奶血，配「脉冲星爆」落地 8 方向飞锤清场极猛；可直出奥术师护甲与卫士胫甲，是玛尔斯外的顶级团队容错副轴。"
      },
      spirit_breaker: {
        shortTag: "🐂 法克+奥术甲双持前排 · 无限连环重击",
        souvenirs: ["沉重骰子", "位面转移护手", "统帅华服"],
        items: ["item_mage_slayer", "item_dc_arcanists_armor", "item_octarine_core", "item_wind_waker", "item_shivas_guard", "item_black_king_bar"],
        gems: "全游极少数能同时直出「法师克星」与「奥术师护甲」的英雄！法克流先喂法克基础属性，零法克流给奥术甲上额外充能 +1。",
        tips: "极度灵活的功能前排！冲锋打断精英怪关键施法，「位面转移护手」大招后 6 秒虚无仍能普攻安全挂法克，兼具控制、抗伤与双核团队装。"
      },
      largo: {
        shortTag: "🐸 难8实测12万治疗核盾 · 双充能奥术甲专家",
        souvenirs: ["无底食道", "跺脚节拍器", "绝唱乐谱"],
        items: ["item_dc_arcanists_armor", "item_ristuls_devotion", "item_guardian_greaves", "item_wind_waker", "item_octarine_core", "item_shivas_guard"],
        gems: "【本流派灵魂！】奥术师护甲务必镶嵌「物品额外充能 +1（传说）」+「物品主动技能 +25%」，大招期间两层群盾无缝顶穿真身二阶段！",
        tips: "前期靠「无底食道」吃怪叠永久力量与护盾极其能抗，带队稳渡 1~2 幕；打 Boss 时全程跟紧炮台，卡着木偶王放双倍滚轮/全屏魔法弹幕前 1 秒连拍双层奥术师护甲 + 瑞斯图尔的奉献，团队几乎不掉血。"
      },
      oracle: {
        shortTag: "🔮 虚妄保核+魔免反伤 · 直出奥术师护甲",
        souvenirs: ["虚妄先知的手稿", "命运纺织者的丝线", "织焰者的火花"],
        items: ["item_dc_arcanists_armor", "item_guardian_greaves", "item_wind_waker", "item_octarine_core", "item_shivas_guard", "item_pipe"],
        gems: "奥术师护甲优先镶「物品额外充能 +1」+「主动强化」；技能石优先虚妄之诺冷却与持续时间。",
        tips: "手握全游最强单保大招「虚妄之诺」+「命运敕令」100% 魔抗（配丝线还能 300% 魔法反伤），零法克体系下直接保着炮台在 Boss 技能雨里硬站桩输出！"
      },
      dazzle: {
        shortTag: "💜 薄葬防暴毙+全体护盾 · 直出奥术师护甲",
        souvenirs: ["掘墓人斗篷", "德尊护符", "虚无徽记"],
        items: ["item_dc_arcanists_armor", "item_guardian_greaves", "item_wind_waker", "item_octarine_core", "item_hurricane_pike", "item_pipe"],
        gems: "奥术师护甲镶「物品额外充能 +1」；技能石拉满薄葬冷却/范围与暗影波减甲治疗。",
        tips: "薄葬+「掘墓人斗篷」（薄葬期间杀怪回血）与玛尔斯大招清怪配合天衣无缝！暗影波顺带削减 Boss 护甲，大幅放大物理炮台的大炮暴击伤害。"
      },
      keeper_of_the_light: {
        shortTag: "💡 查克拉减CD加速玛尔斯大招 · 直出奥术甲",
        souvenirs: ["念珠", "神圣法衣", "巫师法杖"],
        items: ["item_dc_arcanists_armor", "item_octarine_core", "item_wind_waker", "item_guardian_greaves", "item_shivas_guard", "item_dc_spell_prism"],
        gems: "奥术师护甲镶「物品额外充能 +1」；查克拉减 CD 与致盲之光护盾词条拉满。",
        tips: "「念珠」让查克拉魔法一次给 2 个队友疯狂刷冷却+回蓝——直接让玛尔斯大招、炮台技能和自己奥术师护甲转得飞快，「神圣法衣」致盲还顺带套群盾！"
      },
      crystal_maiden: {
        shortTag: "❄️ 全图套盾+全队回蓝光环 · 直出奥术甲",
        souvenirs: ["霜冻吊坠", "微型冰屋", "北极外套"],
        items: ["item_dc_arcanists_armor", "item_wind_waker", "item_black_king_bar", "item_octarine_core", "item_guardian_greaves", "item_shivas_guard"],
        gems: "奥术师护甲镶「物品额外充能 +1」；冰霜新星全图套盾半径/冷却宝石优先。",
        tips: "「霜冻吊坠」实现全图冰霜新星给队友无缝套冰盾，「微型冰屋」可对队友放回血冰封，配合奥术师护甲双盾保炮台非常舒适。"
      },
      bex: {
        shortTag: "🐙 7020新英雄 · 尖啸全队40%双吸血+奥术甲",
        souvenirs: ["诅咒口哨", "鲸吞宝珠", "繁殖裹布"],
        items: ["item_dc_arcanists_armor", "item_guardian_greaves", "item_octarine_core", "item_wind_waker", "item_shivas_guard", "item_ristuls_devotion"],
        gems: "奥术师护甲镶「物品额外充能 +1」；尖啸治疗/吸血与大招持续时间宝石优先。",
        tips: "7020 顶级新辅助！拿「诅咒口哨」后尖啸直接给队友群奶 + 40% 物理与魔法双吸血，让炮台不用出撒旦也能瞬间吸满，还能直出奥术师护甲与大鞋。"
      },
      hoodwink: {
        shortTag: "🐿️ 远程法克神辅/副核 · 满屏种树自动控场",
        souvenirs: ["种子连发器", "强盗之网", "针叶铁蒺藜"],
        items: ["item_mage_slayer", "item_greater_crit", "item_dc_ballista", "item_wind_waker", "item_octarine_core", "item_guardian_greaves"],
        gems: "法克流把「装备基础属性 +%」全喂给原版法师克星（绝不合亲王短刀！）；副堆爆栗弹跳次数与网冷却。",
        tips: "「种子连发器」普攻自动弹爆栗，全屏挂法师克星减伤极其轻松！本身还能顺带出卫士胫甲与大吹风，兼具控制、破法与副核输出。"
      },
      arc_warden: {
        shortTag: "⚡ 双倍磁场+双倍法克/物品 · 上限极高",
        souvenirs: ["双倍泡泡", "调谐核心", "爆火幽魂"],
        items: ["item_mage_slayer", "item_greater_crit", "item_dc_ballista", "item_hurricane_pike", "item_wind_waker", "item_satanic"],
        gems: "法克流全砸原版法师克星基础属性（本体+分身双重覆盖，且绝不合亲王短刀！）；炮台装优先大炮与弩炮。",
        tips: "「双倍泡泡」两层磁场攻速可叠加，本体和无惩罚分身双倍放磁场罩住炮台队友，还能双倍开主动道具，后期爆发与功能性直接溢出。"
      },
      marci: {
        shortTag: "🥊 法克+奥术甲全能双持 · 团队175%共享护盾",
        souvenirs: ["皇家护卫肩带", "风暴束衣", "弹跳之靴"],
        items: ["item_mage_slayer", "item_dc_arcanists_armor", "item_black_king_bar", "item_satanic", "item_greater_crit", "item_wind_waker"],
        gems: "同时能直出法师克星与奥术师护甲！法克流主喂法克基础属性，也可顺带给奥术师护甲上额外充能 +1。",
        tips: "「皇家护卫肩带」把护卫术变成 400 码团队光环（175% 护盾共享 + 友军打队长自动续盾）！怒拳破超高攻速挂法克极快，还能补奥术甲，顶级万能拼图。"
      },
      void_spirit: {
        shortTag: "🌀 法克+全队异化躲滚轮急救包",
        souvenirs: ["裂隙急救包", "跨维度之刃", "回荡手套"],
        items: ["item_mage_slayer", "item_octarine_core", "item_wind_waker", "item_greater_crit", "item_satanic", "item_black_king_bar"],
        gems: "法克流全砸原版法师克星基础属性；技能石主拿异化冷却与共鸣脉冲护盾值。",
        tips: "「裂隙急救包」堪称神技——异化直接把周围甚至远处队友拉进 1.5 秒无敌灵扉并传送+治疗，木偶王真身放绝杀滚轮时一键全队躲避！"
      },
      kez: {
        shortTag: "🦅 极速连斩法克核 · 全伤招架+团队渡鸦隐身",
        souvenirs: ["能手之爪", "隼影护符", "共鸣打刀"],
        items: ["item_mage_slayer", "item_greater_crit", "item_satanic", "item_black_king_bar", "item_wind_waker", "item_butterfly"],
        gems: "法克流全砸原版法师克星基础属性；大炮吃次级基础属性宝石，技能石堆猛禽之舞与渡鸦冷却。",
        tips: "「能手之爪」全类型伤害招架+50%吸血让他近战极其耐打，「隼影护符」把渡鸦之纱加成扩散给全队，高攻速贴脸挂满法克。"
      },
      troll_warlord: {
        shortTag: "🪓 狂暴攻速战神 · 吃玛尔斯庆功宴直接劈死Boss",
        souvenirs: ["迷幻盐", "狂暴乐队", "狂战士器具"],
        items: ["item_greater_crit", "item_satanic", "item_dc_ballista", "item_black_king_bar", "item_wind_waker", "item_butterfly"],
        gems: "「装备基础属性 +%」集中砸代达罗斯之殇；战斗专注持续时间与热血战魂层数宝石优先。",
        tips: "「迷幻盐」大招期间杀人疯狂续时间（最高 +200%），全程免死站撸；切远程吃玛尔斯「庆功宴」叠攻，打单挑 Boss 的秒伤极其恐怖。"
      },
      ursa: {
        shortTag: "🐻 怒意狂击叠伤怪物 · 激怒减伤硬扛Boss",
        souvenirs: ["熊童军肩带", "横行之爪", "利爪撕碎者"],
        items: ["item_greater_crit", "item_satanic", "item_black_king_bar", "item_wind_waker", "item_butterfly", "item_skadi"],
        gems: "激怒冷却/持续与怒意狂击伤害宝石拉满，大炮吃基础属性宝石。",
        tips: "「熊童军肩带」召唤 3 只无敌小熊疯狂帮叠怒意狂击，配合法克流队友把 Boss 法伤降成刮痧后，拍拍熊开大贴脸几秒融化木偶王。"
      },
      kunkka: {
        shortTag: "⚓ 幽灵船全队45%延迟减伤 · 团战容错副轴",
        souvenirs: ["小船", "船长舵轮", "铁帆弯刀"],
        items: ["item_greater_crit", "item_satanic", "item_shivas_guard", "item_octarine_core", "item_wind_waker", "item_assault"],
        gems: "幽灵船冷却/减伤与水刀伤害宝石优先，补大吹风额外充能。",
        tips: "若不想玩玛尔斯，船长「小船」每发洪流都能顺带给全队套朗姆酒延迟减伤，清杂与团战防秒杀能力极强（但爆发上限仍不及玛尔斯庆功宴）。"
      },
      dark_seer: {
        shortTag: "🟣 真空聚怪+复制墙+奔腾回血 · 直出奥术甲",
        souvenirs: ["达玛瑞克斯的腰带", "量子指套", "袖珍镜"],
        items: ["item_dc_arcanists_armor", "item_guardian_greaves", "item_shivas_guard", "item_octarine_core", "item_wind_waker", "item_pipe"],
        gems: "奥术师护甲镶「物品额外充能 +1」；真空半径/冷却与离子外壳宝石优先。",
        tips: "真空聚怪配合炮台 AOE 或玛尔斯大招极其爽快，「达玛瑞克斯的腰带」套奔腾跑路直接狂回血，还能直出奥术师护甲撑起全队防线。"
      }
    };

    const ARCHETYPES = {
      mars_turret: {
        id: "mars_turret",
        name: "零法克 · 玛尔斯 + 炮台 + 奥术护甲硬顶流",
        bannerTitle: "🛡️ 为什么【玛尔斯】是零法克难 8 通关的绝对核心？（本地解包实锤）",
        bannerDesc:
          "哪怕全队<strong>1 件法师克星都不出</strong>（我们难 8 Match 9132744869 实测 0 法克通关！），只要核心锁死 <strong>玛尔斯（A 杖 + 纪念品「大角斗场」）</strong>：大招「热血竞技场」内<strong>每阵亡 1 个敌人</strong>，玛尔斯与<strong>场内所有友军（100% 满额共享）</strong>立刻回复 <strong>20% 最大血蓝</strong> + 获得<strong>可无限叠加的 +25% 攻击力</strong>（持续 10 秒，专属宝石再加 +10~25% 攻）！再由炮台站大招里顺手杀小怪直接叠出海啸级攻击力打核弹爆发+超高容错，辅以 <strong>双充能奥术师护甲</strong> 硬吃真身双倍滚轮即可正面打穿！",
        pills: [
          { text: "🔥 玛尔斯 A 杖：杀怪全队 +25% 攻（可叠加）+ 20% 血蓝", cls: "" },
          { text: "🏛️ 大角斗场：2~3 层盾墙加成叠加", cls: "" },
          { text: "🛡️ 必配：奥术师护甲 + 额外充能 +1", cls: "ok" },
          { text: "💥 全队基础属性宝石全喂炮台大炮", cls: "ok" }
        ],
        presets: [
          { label: "🏆 难8实测原班（玛尔斯+莉娜+斧王+朗戈）", team: ["mars", "lina", "axe", "largo"] },
          { label: "✈️ 高爆变阵（玛尔斯+直升机+伐木机+神谕）", team: ["mars", "gyrocopter", "shredder", "oracle"] },
          { label: "☀️ 新英雄版（玛尔斯+狙击手+破晓+贝格至友）", team: ["mars", "sniper", "dawnbreaker", "bex"] }
        ],
        slots: [
          {
            role: "位 1 · 核心引擎（大招叠攻+回血）",
            hint: "强烈首选玛尔斯（独一档 A 杖「庆功宴」杀怪加攻+回血，炮台爆发与容错双核心）；实在没选再用其他团战轴心平替。",
            primary: ["mars"],
            alts: ["dawnbreaker", "kunkka", "dark_seer"]
          },
          {
            role: "位 2 · 远程核弹炮台（吃叠攻打Boss）",
            hint: "站在玛尔斯竞技场内清小怪叠满攻击力，全队把「装备基础属性 +%」宝石喂给炮台大炮，直接压崩 Boss 两阶段。",
            primary: ["lina", "gyrocopter", "sniper"],
            alts: ["windrunner", "muerta", "snapfire", "mirana", "troll_warlord"]
          },
          {
            role: "位 3 · 前排硬肉（拉仇恨/聚怪进圈）",
            hint: "顶在炮台前方嘲讽锁怪、吃精英爆发，把小怪聚进玛尔斯竞技场给炮台当叠攻充电宝，同时补团队光环/副盾。",
            primary: ["axe", "shredder", "dawnbreaker"],
            alts: ["legion_commander", "spirit_breaker", "marci", "kunkka"]
          },
          {
            role: "位 4 · 前期辅 / 奥术师护甲核盾",
            hint: "以下全部英雄商店均可直出【奥术师护甲 (8,250g)】！务必镶嵌「物品额外充能 +1（传说）」+「主动强化 +25%」硬顶真身爆发。",
            primary: ["largo", "oracle", "bex"],
            alts: ["dazzle", "keeper_of_the_light", "crystal_maiden", "dark_seer"]
          }
        ],
        phases: [
          {
            title: "① 1~2 幕发育与宝石分配铁律",
            text: "前期靠 4 号位（朗戈/贝格/神谕）和 3 号位前排稳线；第 1 幕刷新仅 50g 多找核心纪念品（玛尔斯必找「大角斗场」）。全队刷到的「装备基础属性 +%」宝石全部扔给 2 号位炮台的大炮，「物品额外充能 +1」优先给 4 号位奥术师护甲 + 全队风之杖！"
          },
          {
            title: "② 终局战 1：科里奥克奇一阶段",
            text: "玛尔斯第一时间开 A 杖竞技场把 Boss 与刷出的小怪一起框住——炮台站进圈内顺手清掉小怪，立刻触发多层「庆功宴」（每次杀怪全队 +25% 攻击力 & 回 20% 血蓝），伤害直接翻倍！前排拉住外围精英，4 号位卡 Boss 弹幕开第 1 层奥术师护甲保炮台站桩速压。"
          },
          {
            title: "③ 终局战 2：木偶王真身狂暴（THE ENCORE）",
            text: "二阶段全屏双倍金色滚轮 + 紫线爆发无视 BKB！不要硬吃滚轮：先拍第 1 层奥术师护甲抗前排爆发 → 滚轮贴脸瞬间直接开【风之杖】飞天硬穿 → 落地马上接第 2 层充能奥术师护甲 + 玛尔斯竞技场杀小怪瞬间把全队血蓝抬满并叠满攻击力，两轮爆发直接收割！"
          }
        ]
      },
      mage_slayer: {
        id: "mage_slayer",
        name: "法师克星逃课速通流（难 5 ~ 难 8+ 最省心）",
        bannerTitle: "🔮 为什么【法师克星流】是难 5+ 冲榜与带萌新最稳的逃课解法？",
        bannerDesc:
          "全队锁定 <strong>9 位商店可买亲王短刀的英雄</strong> 之一，合出 <strong>原版法师克星 (3,100g)</strong> 后<strong>千万不要合成亲王短刀（合成会丢失 40% 法术减伤被动！）</strong>，把全队「装备基础属性 +%」宝石砸满法师克星（实测可叠至接近 100% 法术减伤，<strong>连真身金色滚轮也吃满原版法克减伤！</strong>），甚至可以把法克直接<strong>共享扔给攻速最快的远程炮台</strong>挂 debuff！若 3 号位再搭 <strong>玛尔斯</strong>，还能同步白嫖大招杀怪叠攻 + 回血，既不掉血又秒 Boss！",
        pills: [
          { text: "🔮 原版法克 + 基础属性宝石 ≈ 法伤归零", cls: "ok" },
          { text: "⚠️ 绝对不要合成亲王短刀！", cls: "" },
          { text: "🤝 可直接把法克扔给高攻速远程队友共享", cls: "ok" },
          { text: "🔥 3 号位配玛尔斯 = 逃课 + 叠攻双倍快乐", cls: "" }
        ],
        presets: [
          { label: "🔮 难5~8全能王（直升机+莉娜+玛尔斯+朗戈）", team: ["gyrocopter", "lina", "mars", "largo"] },
          { label: "🏹 双远程安逸流（风行者+狙击手+伐木机+贝格）", team: ["windrunner", "sniper", "shredder", "bex"] },
          { label: "⚡ 物理暴力逃课（琼英碧灵+巨魔+玛尔斯+神谕）", team: ["muerta", "troll_warlord", "mars", "oracle"] }
        ],
        slots: [
          {
            role: "位 1 · 法克工具人 / 破法核（必选 9 人池）",
            hint: "以下 9 位是全游唯一商店能买【法师克星】的英雄！合出法克立刻锁死不升级亲王短刀，优先选远程高攻速位。",
            primary: ["gyrocopter", "windrunner", "hoodwink", "muerta"],
            alts: ["arc_warden", "marci", "spirit_breaker", "void_spirit", "kez"]
          },
          {
            role: "位 2 · 爆发主炮台 / Boss 终结者",
            hint: "法克把 Boss 伤害削成刮痧后，你需要一个极致输出的炮台尽快打穿木偶王与精英怪（也可以由 1 号位把法克共享给他挂！）。",
            primary: ["lina", "sniper", "troll_warlord"],
            alts: ["gyrocopter", "muerta", "windrunner", "snapfire", "ursa", "mirana"]
          },
          {
            role: "位 3 · 强控叠攻 / 铁壁前排",
            hint: "首选玛尔斯（大招杀怪全队叠 +25% 攻击力+回血，极大缩短 Boss 战）；也可用斧王/伐木机/破晓稳稳顶住前排。",
            primary: ["mars", "axe", "shredder"],
            alts: ["dawnbreaker", "legion_commander", "dark_seer", "kunkka"]
          },
          {
            role: "位 4 · 奶盾辅助 / 奥术甲双保险",
            hint: "防止高难精英词缀（爆裂尸体/炸弹）和偷装备宝箱翻车，补齐奥术师护甲/卫士胫甲/大吹风兜底。",
            primary: ["largo", "bex", "oracle"],
            alts: ["dazzle", "keeper_of_the_light", "crystal_maiden", "marci"]
          }
        ],
        phases: [
          {
            title: "① 法克制作、强化与共享铁律",
            text: "1 号位第 1~2 幕尽快攒出原版【法师克星 (3,100g)】（配方：坚韧球 + 抗魔斗篷 + 攻击之爪 + 淬毒之珠），立刻停止升级亲王短刀！全队把「装备基础属性 +%」宝石全给法克持有者；如果 1 号位是近战（如白牛/玛西/凯），进 Boss 房前可以直接把叠满宝石的法克拖到地上共享给远程炮台佩戴！"
          },
          {
            title: "② 防翻车红线：偷装备宝箱 & 高难精英",
            text: "法克只能减免法术伤害，不能防物理重击和机制杀！遇到「偷装备宝箱」千万远离别让法克被偷走；打爆裂尸体/美杜莎石化/炸弹精英怪时靠 3 号位嘲讽/控场 + 4 号位奥术师护甲兜底，全队备好风之杖。"
          },
          {
            title: "③ Boss 双阶段挂满 debuff 站撸收割",
            text: "无论是科里奥克奇一阶段还是木偶王真身二阶段（含双倍金色滚轮！），只要远程法克手全程保持普攻不断 debuff（持续 3 秒），Boss 的法伤基本归零！如果队里有玛尔斯，开大把小怪圈死给全队叠满「庆功宴」攻击力，2 分钟内轻松无伤带走！"
          }
        ]
      }
    };

    const cbState = {
      arch: "mars_turret",
      team: ["mars", "lina", "axe", "largo"],
      activeSlot: 0
    };

    function getArch() { return ARCHETYPES[cbState.arch]; }

    function renderCB() {
      const arch = getArch();

      // Tabs
      document.querySelectorAll("#cb-arch-tabs .cb-arch-btn").forEach((b) => {
        const on = b.dataset.arch === cbState.arch;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });

      // Banner
      $("cb-banner").innerHTML = `
        <div class="cb-banner-title">${arch.bannerTitle}</div>
        <div class="cb-banner-desc">${arch.bannerDesc}</div>
        <div class="cb-banner-pills">
          ${arch.pills.map((p) => `<span class="cb-mech-pill ${p.cls}">${esc(p.text)}</span>`).join("")}
        </div>
      `;

      // Presets
      $("cb-presets").innerHTML =
        `<span class="cb-preset-label">⚡ 一键载入满配：</span>` +
        arch.presets.map((pr, idx) => `<button class="cb-preset-btn" data-cb-preset="${idx}">${esc(pr.label)}</button>`).join("");

      // 4 Slots
      $("cb-slots").innerHTML = arch.slots.map((sl, i) => {
        const slug = cbState.team[i];
        const h = slug ? HERO_MAP[slug] : null;
        const g = slug ? HERO_GUIDES[slug] : null;
        const isActive = cbState.activeSlot === i;
        return `
          <div class="cb-slot ${isActive ? "active" : ""} ${h ? "filled" : ""}" data-cb-slot="${i}">
            <div class="cb-slot-top">
              <span class="cb-slot-step">第 ${i + 1} 位 · ${h ? "已锁定" : (isActive ? "正在选人..." : "待选择")}</span>
              ${h ? `<button class="cb-slot-clear" data-cb-clear="${i}" title="移除该位英雄并重选">×</button>` : ""}
            </div>
            <div class="cb-slot-role">${esc(sl.role)}</div>
            ${h ? `
              <div class="cb-slot-hero">
                <img src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
                <div style="min-width:0;">
                  <div class="cb-slot-hero-name">${esc(h.cn)}</div>
                  <div class="cb-slot-hero-sub">${esc(g?.shortTag || h.en)}</div>
                </div>
              </div>
            ` : `
              <div class="cb-slot-empty">👆 点击下方推荐英雄或平替填入</div>
            `}
          </div>
        `;
      }).join("");

      // Live Synergy Diagnostics (computed directly from real catalog.json shop pools!)
      const picked = cbState.team.filter(Boolean);
      const msCarriers = picked.filter((s) => MAGE_SLAYER_HEROES.has(s));
      const arcCarriers = picked.filter((s) => ARCANIST_HEROES.has(s));
      const hasMars = picked.includes("mars");
      const turretPool = new Set(["lina", "gyrocopter", "sniper", "windrunner", "muerta", "snapfire", "mirana", "troll_warlord", "arc_warden", "hoodwink"]);
      const turrets = picked.filter((s) => turretPool.has(s));

      const synCards = [
        {
          title: "⚔️ 玛尔斯大招叠攻核心",
          status: hasMars ? "ok" : (cbState.arch === "mars_turret" ? "miss" : "warn"),
          badge: hasMars ? "已激活 ✓" : (cbState.arch === "mars_turret" ? "强烈建议补上" : "可选升级"),
          val: hasMars
            ? "玛尔斯 A 杖杀怪全队 +25% 攻（无限叠）+ 20% 血蓝，炮台爆发与容错拉满！"
            : "当前未选玛尔斯：缺少大招庆功宴叠加攻击力与瞬间回血，Boss 战时间会拉长。"
        },
        {
          title: "🛡️ 奥术师护甲直出池",
          status: arcCarriers.length >= 2 ? "ok" : (arcCarriers.length === 1 ? "ok" : "miss"),
          badge: arcCarriers.length ? `${arcCarriers.length} 人可买 ✓` : "缺护甲位！",
          val: arcCarriers.length
            ? `可直出：${arcCarriers.map((s) => HERO_MAP[s]?.cn || s).join("、")}（建议至少 1 人镶额外充能 +1）`
            : "当前无直出奥术师护甲英雄！零法克体系务必在第 3/4 位补朗戈/斧王/神谕/伐木机等。"
        },
        {
          title: "🔮 法师克星覆盖检测",
          status: msCarriers.length ? "ok" : (cbState.arch === "mage_slayer" ? "miss" : "warn"),
          badge: msCarriers.length ? `${msCarriers.length} 人可买 ✓` : (cbState.arch === "mage_slayer" ? "缺法克英雄！" : "零法克模式"),
          val: msCarriers.length
            ? `可买原版法克：${msCarriers.map((s) => HERO_MAP[s]?.cn || s).join("、")}（记得绝不合亲王短刀！）`
            : (cbState.arch === "mage_slayer"
                ? "法克流至少需在 1 号位选 1 名 9 人法克池英雄（直升机/风行/小松鼠/小枪等）！"
                : "零法克硬顶配置：靠双充能奥术师护甲 + 全队风之杖 + 玛尔斯庆功宴正面打穿！")
        },
        {
          title: "💥 远程炮台 Boss 火力",
          status: turrets.length >= 1 ? "ok" : "miss",
          badge: turrets.length ? `${turrets.length} 名核心 ✓` : "缺爆发炮台！",
          val: turrets.length
            ? `主力输出：${turrets.map((s) => HERO_MAP[s]?.cn || s).join("、")}（全队装备基础属性宝石优先喂其大炮）`
            : "当前缺少远程高 DPS 炮台，建议在第 2 位补莉娜 / 直升机 / 狙击手 / 风行者。"
        }
      ];
      $("cb-synergy").innerHTML = synCards.map((c) => `
        <div class="cb-syn-card ${c.status}">
          <div class="cb-syn-head"><span>${c.title}</span><span>${c.badge}</span></div>
          <div class="cb-syn-val">${esc(c.val)}</div>
        </div>
      `).join("");

      // Guided Hero Picker for current activeSlot
      const slotDef = arch.slots[cbState.activeSlot];
      const currentSlug = cbState.team[cbState.activeSlot];
      const usedOther = new Set(cbState.team.filter((s, idx) => s && idx !== cbState.activeSlot));
      const allCands = [
        ...slotDef.primary.map((s) => ({ slug: s, tier: "t0" })),
        ...slotDef.alts.map((s) => ({ slug: s, tier: "alt" }))
      ];

      // Dynamic synergy hint for this step
      let dynamicTip = slotDef.hint;
      if (picked.length > 0 && !currentSlug) {
        if (cbState.arch === "mars_turret" && !arcCarriers.length && cbState.activeSlot === 3) {
          dynamicTip = "⚡ 检测到前 3 位还缺【奥术师护甲】核心盾位，下面推荐的 4 号位全部可商店直出奥术师护甲！";
        } else if (cbState.arch === "mars_turret" && hasMars && cbState.activeSlot === 1) {
          dynamicTip = "🔥 已锁定玛尔斯！下面为你优先推荐最能吃满「庆功宴」杀怪加攻击力爆发的远程炮台与平替：";
        } else if (cbState.arch === "mage_slayer" && msCarriers.length && cbState.activeSlot === 2) {
          dynamicTip = `🔮 已由【${HERO_MAP[msCarriers[0]]?.cn}】解决法师克星！第 3 位强烈推荐补【玛尔斯】吃大招杀怪加攻，或选硬前排保排：`;
        }
      }

      $("cb-picker").innerHTML = `
        <div class="cb-picker-head">
          <div>
            <div class="cb-picker-title">👇 第 ${cbState.activeSlot + 1} 步 / 共 4 步：选择【${esc(slotDef.role)}】与平替英雄</div>
            <div class="cb-picker-sub">${esc(dynamicTip)}</div>
          </div>
          <span style="font-size:12px;color:var(--dim);">已搭 ${picked.length} / 4 人 · 点英雄自动跳下一空位</span>
        </div>
        <div class="cb-pick-grid">
          ${allCands.map((cand) => {
            const h = HERO_MAP[cand.slug];
            if (!h) return "";
            const g = HERO_GUIDES[cand.slug];
            const isSel = currentSlug === cand.slug;
            const isUsed = usedOther.has(cand.slug);
            const extraBadges = [];
            if (cand.tier === "t0") extraBadges.push(`<span class="cb-tier-badge t0">⭐ 首选</span>`);
            else extraBadges.push(`<span class="cb-tier-badge alt">🔄 平替</span>`);
            if (MAGE_SLAYER_HEROES.has(cand.slug)) extraBadges.push(`<span class="cb-tier-badge alt" style="color:#d8b2ff;border-color:rgba(216,178,255,0.4);">法克</span>`);
            if (ARCANIST_HEROES.has(cand.slug)) extraBadges.push(`<span class="cb-tier-badge alt" style="color:#9ae5ad;border-color:rgba(154,229,173,0.4);">奥术甲</span>`);
            return `
              <button class="cb-pick-card ${isSel ? "selected" : ""} ${isUsed ? "used-elsewhere" : ""}" data-cb-pick="${cand.slug}" ${isUsed ? "disabled" : ""}>
                <img src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
                <div class="cb-pick-info">
                  <div class="cb-pick-name">${esc(h.cn)} ${extraBadges.join("")}</div>
                  <div class="cb-pick-note">${isUsed ? "已在其他位置选中" : esc(g?.shortTag || h.en)}</div>
                </div>
              </button>
            `;
          }).join("")}
        </div>
      `;

      // Complete Playbook Output
      const teamTitle = picked.length === 4
        ? `✅ 当前 4 人通关阵容已成型：${cbState.team.map((s) => HERO_MAP[s]?.cn || "?").join(" + ")}`
        : `🛠️ 实时配队攻略预览（已选 ${picked.length}/4 人，选满 4 人自动补齐完整分工）`;

      const heroCardsHtml = cbState.team.map((slug, idx) => {
        if (!slug) {
          return `
            <div class="cb-hcard" style="opacity:0.6;border-style:dashed;justify-items:center;align-content:center;min-height:160px;text-align:center;">
              <div style="font-size:13.5px;font-weight:700;color:var(--muted);">第 ${idx + 1} 位【${esc(arch.slots[idx].role)}】待选择</div>
              <button class="btn-ghost cb-sm-btn" data-cb-jump-slot="${idx}">👆 去选择该位置英雄</button>
            </div>
          `;
        }
        const h = HERO_MAP[slug];
        const g = HERO_GUIDES[slug];
        if (!h || !g) return "";
        const itemChips = g.items.map((iid) => {
          const it = ITEM_MAP[iid];
          if (!it) return "";
          return `<button class="cb-item-chip" data-cb-item="${iid}" title="点击去英雄装备池查看 ${esc(it.cn)} 合成配方">
            ${it.icon ? `<img src="${imgUrl(it.icon)}" alt="${esc(it.cn)}" />` : ""}
            <span>${esc(it.cn)}</span>
          </button>`;
        }).join("");

        const relicChips = g.souvenirs.map((rTitle) => {
          const rEntry = DATA.entries.find((e) => e.category === "relic" && e.title === rTitle);
          return `<button class="cb-relic-chip" data-cb-relic="${esc(rEntry ? rEntry.id : "")}" data-cb-relic-q="${esc(rTitle)}" title="点击去主图鉴查看「${esc(rTitle)}」详细数值">✧ ${esc(rTitle)}</button>`;
        }).join("");

        return `
          <div class="cb-hcard">
            <div class="cb-hcard-head">
              <div class="cb-hcard-id">
                <img src="${imgUrl(h.icon)}" alt="${esc(h.cn)}" />
                <div>
                  <div class="cb-hcard-title">${esc(h.cn)} <span style="font-size:12px;color:var(--dim);font-weight:500;">${esc(h.en)}</span></div>
                  <div class="cb-hcard-role">位 ${idx + 1} · ${esc(arch.slots[idx].role)}</div>
                </div>
              </div>
              <button class="clear-btn cb-sm-btn" data-cb-jump-slot="${idx}">换平替</button>
            </div>
            <div class="cb-hcard-sec">
              <div class="cb-hcard-lbl">✧ 纪念品优先级（点击直查图鉴详情）</div>
              <div class="cb-chip-row">${relicChips}</div>
            </div>
            <div class="cb-hcard-sec">
              <div class="cb-hcard-lbl">⚔️ 核心出装路线（点击直查 7.42 合成配方）</div>
              <div class="cb-chip-row">${itemChips}</div>
            </div>
            <div class="cb-hcard-sec">
              <div class="cb-hcard-lbl">💎 宝石镶嵌重点</div>
              <div class="cb-gem-text">${esc(g.gems)}</div>
            </div>
            <div class="cb-hcard-sec">
              <div class="cb-hcard-lbl">🎯 实战打法要点</div>
              <div class="cb-tip-text">${esc(g.tips)}</div>
            </div>
          </div>
        `;
      }).join("");

      $("cb-playbook").innerHTML = `
        <div class="cb-team-guide">
          <h3>${esc(teamTitle)}</h3>
          <div class="cb-phase-grid">
            ${arch.phases.map((ph) => `
              <div class="cb-phase-box">
                <strong>${esc(ph.title)}</strong>
                <p>${esc(ph.text)}</p>
              </div>
            `).join("")}
          </div>
        </div>
        <div class="cb-hero-cards">${heroCardsHtml}</div>
      `;

      // Bind dynamic interactive events
      $("cb-presets").querySelectorAll("[data-cb-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pr = arch.presets[parseInt(btn.dataset.cbPreset, 10)];
          if (!pr) return;
          cbState.team = pr.team.slice();
          cbState.activeSlot = 0;
          renderCB();
        });
      });

      $("cb-slots").querySelectorAll("[data-cb-slot]").forEach((el) => {
        el.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-cb-clear]")) return;
          cbState.activeSlot = parseInt(el.dataset.cbSlot, 10);
          renderCB();
        });
      });

      $("cb-slots").querySelectorAll("[data-cb-clear]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const idx = parseInt(btn.dataset.cbClear, 10);
          cbState.team[idx] = "";
          cbState.activeSlot = idx;
          renderCB();
        });
      });

      $("cb-picker").querySelectorAll("[data-cb-pick]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const slug = btn.dataset.cbPick;
          cbState.team[cbState.activeSlot] = slug;
          // Auto-advance to the next empty slot so the user builds a full 4-hero comp smoothly!
          const nextEmpty = cbState.team.findIndex((s) => !s);
          if (nextEmpty >= 0) cbState.activeSlot = nextEmpty;
          renderCB();
        });
      });

      $("cb-playbook").querySelectorAll("[data-cb-jump-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          cbState.activeSlot = parseInt(btn.dataset.cbJumpSlot, 10);
          renderCB();
          $("cb-picker").scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });

      $("cb-playbook").querySelectorAll("[data-cb-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          location.assign("./?item=" + encodeURIComponent(btn.dataset.cbItem));
        });
      });

      $("cb-playbook").querySelectorAll("[data-cb-relic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const eid = btn.dataset.cbRelic;
          const q = btn.dataset.cbRelicQ;
          state.category = "relic";
          state.hero = "";
          state.patchOnly = false;
          state.entryId = eid || "";
          state.q = eid ? "" : q;
          state.page = 1;
          render();
          $("catalog").scrollIntoView({ behavior: "smooth" });
        });
      });
    }

    // Bind static controls once
    document.querySelectorAll("#cb-arch-tabs .cb-arch-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextArch = btn.dataset.arch;
        if (cbState.arch === nextArch) return;
        cbState.arch = nextArch;
        cbState.team = ARCHETYPES[nextArch].presets[0].team.slice();
        cbState.activeSlot = 0;
        renderCB();
      });
    });

    $("cb-reset").addEventListener("click", () => {
      cbState.team = ["", "", "", ""];
      cbState.activeSlot = 0;
      renderCB();
    });

    $("cb-copy-plan").addEventListener("click", async () => {
      const arch = getArch();
      const lines = [
        `【迷幻奇境 难5+/疯魔通关配队】${arch.name}`,
        `阵容：${cbState.team.map((s, i) => `位${i + 1}:${s ? (HERO_MAP[s]?.cn || s) : "待定"}`).join(" | ")}`,
        ""
      ];
      cbState.team.forEach((s, i) => {
        if (!s) return;
        const h = HERO_MAP[s];
        const g = HERO_GUIDES[s];
        if (!h || !g) return;
        const its = g.items.map((id) => ITEM_MAP[id]?.cn || id).join(" / ");
        lines.push(`• 位${i + 1} ${h.cn}：纪念品【${g.souvenirs.join(" > ")}】｜出装【${its}】｜宝石：${g.gems}`);
      });
      lines.push("", "🌐 在线互动配队器 & 7022 全量图鉴：https://dota2midway.site （KOOK开黑 ID: 43627612）");
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        $("cb-copy-plan").textContent = "已复制配队攻略 ✓";
        setTimeout(() => { $("cb-copy-plan").textContent = "📋 复制文字版攻略给队友"; }, 1800);
      } catch {
        window.prompt("复制文字版配队攻略：", lines.join("\n"));
      }
    });

    renderCB();
  }

  init().catch((err) => { $("result-meta").textContent = "加载 catalog.json 失败：" + err.message; });
})();

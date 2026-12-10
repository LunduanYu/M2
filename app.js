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

    renderItemView();
  }

  init().catch((err) => { $("result-meta").textContent = "加载 catalog.json 失败：" + err.message; });
})();

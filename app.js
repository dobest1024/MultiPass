'use strict';

/*
 * Multi-Account Browser · MultiPass — renderer.
 *
 * Drives the UI from real state (via the `mp` bridge) and embeds real
 * <webview>s for reading and for logging in. Rendering is split per section
 * (titlebar / sidebar / main / modal) so the two live webviews keep their
 * page state: a webview is only (re)created when its account partition or
 * target URL actually changes — never on incidental re-renders.
 */
(function () {
  const api = window.mp;

  // Accent + default strategy. Theme values live in tokens.css.
  const ACCENT = 'var(--color-accent)';
  const DEFAULT_STRATEGY = 'least';

  // ----- UI-only state ---------------------------------------------------
  const ui = {
    view: 'accounts', // accounts | reading | stats
    selectedSiteId: null,
    strategy: DEFAULT_STRATEGY,
    limit: 20, // per-account use cap (0 = unlimited) — gates auto-switch
    cooldown: 30, // minutes; a recently used account is "cooling down"
    sidebarOpen: true,
    readControlsCollapsed: true,
    addingSite: false,
    modalOpen: false,
    captured: false,
    pending: null, // { accountId, siteId, partition, loginUrl, relogin? }
    hint: '',
    renaming: null, // accountId being inline-renamed
  };

  // Server-owned data, mirrored locally and refreshed from IPC returns.
  let store = { sites: [], accounts: [], currentBySite: {}, log: [] };
  // Cookie count per accountId (async; drives the status badge).
  const cookieCount = {};

  // ----- Selectors -------------------------------------------------------
  const siteById = (id) => store.sites.find((s) => s.id === id);
  const site = () => siteById(ui.selectedSiteId) || store.sites[0];
  const accts = () => store.accounts.filter((a) => a.siteId === ui.selectedSiteId);
  const currentId = () => store.currentBySite[ui.selectedSiteId];
  const current = () => accts().find((a) => a.id === currentId()) || accts()[0] || null;

  // ----- Status derivation (real, from cookies + cooldown) ---------------
  function displayStatus(a) {
    const c = cookieCount[a.id];
    if (c === undefined) return 'checking';
    if (c === 0) return 'expired';
    if (ui.cooldown > 0 && a.last && Date.now() - a.last < ui.cooldown * 60000) return 'cooldown';
    return 'valid';
  }

  function ago(ts) {
    if (!ts) return '未使用';
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }

  async function refreshStatuses() {
    const list = accts();
    const s = site();
    if (!s) return;
    await Promise.all(
      list.map(async (a) => {
        const info = await api.cookieInfo({ partition: a.partition, url: s.url });
        cookieCount[a.id] = info.count;
      })
    );
    render();
  }

  // ----- Style helpers ---------------------------------------------------
  const css = (o) =>
    Object.entries(o)
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`)
      .join(';');

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const statusMap = {
    valid: { label: 'Cookie 有效', c: 'var(--color-success)', bg: 'var(--color-success-soft)' },
    expired: { label: '未登录 / 已过期', c: 'var(--color-danger)', bg: 'var(--color-danger-soft)' },
    cooldown: { label: '冷却中', c: 'var(--color-warning)', bg: 'var(--color-warning-soft)' },
    checking: { label: '检测中…', c: 'var(--color-ink-3)', bg: 'var(--color-paper-2)' },
  };

  function avatar(color, size) {
    return {
      width: size + 'px', height: size + 'px', borderRadius: '6px', background: color, color: 'var(--color-accent-ink)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.42 + 'px', fontWeight: 700, flex: `0 0 ${size}px`,
    };
  }

  const statusPill = (st) => ({ display: 'inline-block', fontSize: '11px', fontWeight: 600, padding: '4px 8px', borderRadius: '20px', color: statusMap[st].c, background: statusMap[st].bg, whiteSpace: 'nowrap' });

  // Stable, distinct color per account (hashed from its id).
  const ACCT_PALETTE = [
    'var(--color-avatar-blue)',
    'var(--color-avatar-coral)',
    'var(--color-avatar-violet)',
    'var(--color-avatar-green)',
    'var(--color-avatar-amber)',
    'var(--color-avatar-cyan)',
    'var(--color-avatar-pink)',
    'var(--color-avatar-indigo)',
  ];
  function acctColor(a) {
    let h = 0;
    for (let i = 0; i < a.id.length; i++) h = (h * 31 + a.id.charCodeAt(i)) >>> 0;
    return ACCT_PALETTE[h % ACCT_PALETTE.length];
  }

  // ----- Preferences (persist across launches) ---------------------------
  const PREF_KEY = 'multipass:prefs';
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      if (p.strategy) ui.strategy = p.strategy;
      if (typeof p.limit === 'number') ui.limit = p.limit;
      if (typeof p.cooldown === 'number') ui.cooldown = p.cooldown;
      if (typeof p.sidebarOpen === 'boolean') ui.sidebarOpen = p.sidebarOpen;
      if (typeof p.readControlsCollapsed === 'boolean') ui.readControlsCollapsed = p.readControlsCollapsed;
      ui._lastSite = p.selectedSiteId || null;
    } catch (_) {}
  }
  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        strategy: ui.strategy, limit: ui.limit, cooldown: ui.cooldown,
        sidebarOpen: ui.sidebarOpen, readControlsCollapsed: ui.readControlsCollapsed,
        selectedSiteId: ui.selectedSiteId,
      }));
    } catch (_) {}
  }

  // ----- Mutations -------------------------------------------------------
  async function applyUse(a, tag) {
    store = await api.useAccount({ siteId: ui.selectedSiteId, accountId: a.id, tag });
    if (ui.view === 'accounts') ui.view = 'reading';
    render();
    refreshStatuses();
  }

  function autoPick() {
    const pool = accts().filter(
      (a) => displayStatus(a) === 'valid' && (ui.limit === 0 || a.uses < ui.limit)
    );
    if (!pool.length) {
      ui.hint = '没有可用账号（都在冷却、超限或未登录）';
      render();
      return;
    }
    let a;
    if (ui.strategy === 'random') a = pool[Math.floor(Math.random() * pool.length)];
    else if (ui.strategy === 'time') a = pool.slice().sort((x, y) => (x.last || 0) - (y.last || 0))[0];
    else a = pool.slice().sort((x, y) => x.uses - y.uses)[0]; // least (default)
    const tag = { manual: '手动', random: '随机', least: '按次数', time: '按时间' }[ui.strategy];
    applyUse(a, tag);
  }

  async function removeAccount(id) {
    store = await api.removeAccount(id);
    delete cookieCount[id];
    render();
  }

  async function openAdd() {
    const s = site();
    ui.pending = await api.beginLogin(s.id);
    ui.modalOpen = true;
    ui.captured = false;
    ui.hint = '';
    render();
  }

  async function closeAdd() {
    // Only wipe the partition for a fresh login that was abandoned; a re-login
    // must keep the existing account's cookies.
    if (ui.pending && !ui.pending.relogin) await api.cancelLogin(ui.pending.accountId);
    ui.modalOpen = false;
    ui.pending = null;
    ui.captured = false;
    render();
  }

  // Re-login into an existing account to refresh its cookies (same partition).
  async function relogin(accountId) {
    const p = await api.beginRelogin(accountId);
    if (!p) return;
    ui.pending = p;
    ui.modalOpen = true;
    ui.captured = false;
    ui.hint = '';
    render();
  }

  function startRename(id) {
    ui.renaming = id;
    render();
    const i = document.getElementById('renameInput');
    if (i) { i.focus(); i.select(); }
  }
  async function confirmRename() {
    if (!ui.renaming) return;
    const input = document.getElementById('renameInput');
    const name = input ? input.value.trim() : '';
    const id = ui.renaming;
    ui.renaming = null;
    if (name) store = await api.renameAccount({ accountId: id, name });
    render();
  }
  function cancelRename() { ui.renaming = null; render(); }

  async function checkCapture() {
    if (!ui.pending) return;
    const s = siteById(ui.pending.siteId);
    const info = await api.cookieInfo({ partition: ui.pending.partition, url: s.url });
    if (info.count > 0 && !ui.captured) {
      ui.captured = true;
      ui.hint = '';
      updateModalDynamic();
    }
  }

  async function saveAccount() {
    if (!ui.pending) return;
    await checkCapture();
    if (!ui.captured) {
      ui.hint = '还没检测到该网站的 Cookie —— 请先在上方完成登录';
      updateModalDynamic();
      return;
    }
    if (ui.pending.relogin) {
      // Cookies already refreshed in the existing partition; just log & close.
      const acc = store.accounts.find((a) => a.id === ui.pending.accountId);
      store = await api.pushLog({ text: `刷新「${acc ? acc.name : '账号'}」Cookie`, tag: '登录', kind: 'login' });
      ui.modalOpen = false; ui.pending = null; ui.captured = false;
      render(); refreshStatuses();
      return;
    }
    const input = document.getElementById('newNameInput');
    const name = (input && input.value.trim()) || `${site().name}账号${accts().length + 1}`;
    store = await api.saveAccount({ accountId: ui.pending.accountId, siteId: ui.pending.siteId, name });
    ui.modalOpen = false;
    ui.pending = null;
    ui.captured = false;
    render();
    refreshStatuses();
  }

  async function confirmAddSite() {
    const name = document.getElementById('siteNameInput').value.trim();
    let url = document.getElementById('siteUrlInput').value.trim();
    if (!name || !url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let host = url;
    try { host = new URL(url).host; } catch (_) {}
    store = await api.addSite({ name, host, url, loginUrl: url });
    ui.addingSite = false;
    render();
  }

  // ==================================================================
  //  Section renderers
  // ==================================================================
  function titlebarHtml() {
    const tab = (id, label) => {
      const active = ui.view === id;
      const act = { accounts: 'goAccounts', reading: 'goReading', stats: 'goStats' }[id];
      return `<button class="mp-viewtab${active ? ' is-active' : ''}" data-act="${act}"${active ? ' aria-current="page"' : ''}>${label}</button>`;
    };
    return `
    <div class="mp-titlebar">
      <button class="mp-sidebar-toggle" data-act="toggleSidebar" title="显示/隐藏侧栏" aria-label="显示或隐藏侧栏">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" stroke-width="1.3"/><rect x="1.5" y="2.5" width="5" height="11" rx="2" fill="currentColor" opacity="0.85"/></svg>
      </button>
      <div class="mp-brand">
        <img src="assets/icon.svg" alt="">
        <span>MultiPass</span>
        <small>身份工作台</small>
      </div>
      <nav class="mp-viewnav" aria-label="主要视图">
        ${tab('accounts', '账号管理')}${tab('reading', '阅读模式')}${tab('stats', '使用统计')}
      </nav>
      <div class="mp-local-state">数据仅保存在本机</div>
    </div>`;
  }

  function sidebarHtml() {
    const el = document.getElementById('sidebar');
    el.className = `mp-sidebar${ui.sidebarOpen ? '' : ' is-closed'}`;

    const rows = store.sites
      .map((s) => {
        const active = s.id === ui.selectedSiteId;
        const count = store.accounts.filter((a) => a.siteId === s.id).length;
        const canRemove = store.sites.length > 1;
        return `
        <div class="mp-siterow${active ? ' is-active' : ''}" data-act="selectSite" data-id="${s.id}" style="--site-color:${esc(s.color)}" tabindex="0"${active ? ' aria-current="true"' : ''}>
          <span class="mp-site-avatar">${esc(s.initial)}</span>
          <div class="mp-site-copy">
            <div class="mp-site-name">${esc(s.name)}</div>
            <div class="mp-site-host">${esc(s.host)}</div>
          </div>
          ${canRemove ? `<button class="mp-siteremove" data-act="removeSite" data-id="${s.id}" title="删除网站" aria-label="删除网站 ${esc(s.name)}">✕</button>` : ''}
          <span class="mp-site-count">${count}</span>
        </div>`;
      })
      .join('');

    const addForm = ui.addingSite
      ? `
      <div class="mp-add-site">
        <input id="siteNameInput" placeholder="网站名称" />
        <input id="siteUrlInput" placeholder="网址 https://…" />
        <div class="mp-add-site-actions">
          <button class="mp-primary" data-act="confirmAddSite" style="flex:1">添加</button>
          <button class="mp-secondary" data-act="cancelAddSite" style="flex:1">取消</button>
        </div>
      </div>`
      : '';

    return `
    <div class="mp-sidebar-head">
      <span class="mp-section-label">目标网站</span>
      <button class="mp-icon-button" data-act="toggleAddSite" title="添加网站" aria-label="添加网站">+</button>
    </div>
    ${addForm}
    <div class="mp-site-list">${rows}</div>
    <div class="mp-sidebar-foot">
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2" stroke="currentColor" stroke-width="1.5"/><rect x="2.5" y="7" width="11" height="7" rx="2" stroke="currentColor" stroke-width="1.5"/></svg>
      <span>账号分区彼此隔离</span>
    </div>`;
  }

  function emptyState(title, desc, withBtn) {
    return `
    <div class="mp-empty-state">
      <div class="mp-empty-mark"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" stroke="currentColor" stroke-width="1.7"/><rect x="4.5" y="11" width="15" height="10" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M12 15v2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></div>
      <div class="mp-empty-title">${esc(title)}</div>
      <div class="mp-empty-desc">${esc(desc)}</div>
      ${withBtn ? '<button class="mp-primary" data-act="openAdd" style="margin-top:8px">添加账号</button>' : ''}
    </div>`;
  }

  function accountsHtml() {
    const s = site();
    const list = accts();
    const curId = currentId();
    const headIcon = { ...avatar(s.color, 38), borderRadius: '10px', fontSize: '16px' };

    const table = list.length
      ? `
      <div class="mp-account-head" style="display:grid;grid-template-columns:minmax(0,1.8fr) 1.05fr 0.75fr auto;gap:0 12px;font-size:11px;font-weight:600;color:var(--color-ink-3);text-transform:uppercase;letter-spacing:0.04em;padding:0 12px 8px;">
        <span>账号</span><span>状态</span><span style="white-space:nowrap;">使用次数</span><span style="text-align:right;">操作</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${list.map((a) => {
          const st = displayStatus(a);
          const isCur = a.id === curId;
          const cardStyle = { background: 'var(--color-panel)', border: isCur ? `1.5px solid ${ACCENT}` : '1px solid var(--color-rule)', borderRadius: '8px', padding: '12px', boxShadow: isCur ? 'var(--shadow-accent)' : 'var(--shadow-xs)' };
          const useBtn = { height: '30px', padding: '0 12px', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '12.5px', fontWeight: 600, background: ACCENT, color: 'var(--color-accent-ink)', whiteSpace: 'nowrap' };
          const iconBtn = 'width:30px;height:30px;border:1px solid var(--color-rule);background:var(--color-panel);border-radius:8px;cursor:pointer;font-size:13px;';
          const nameCell = ui.renaming === a.id
            ? `<input id="renameInput" value="${esc(a.name)}" style="height:28px;border:1px solid ${ACCENT};border-radius:6px;padding:0 8px;font-size:13px;font-weight:600;outline:none;width:100%;max-width:180px;" />`
            : `<div style="font-size:13.5px;font-weight:600;display:flex;align-items:center;gap:8px;min-width:0;">
                 <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(a.name)}</span>
                 <span data-act="startRename" data-id="${a.id}" title="重命名" style="color:var(--color-ink-3);font-size:11px;cursor:pointer;flex:0 0 auto;">✎</span>
               </div>`;
          return `
          <div style="${css(cardStyle)}">
            <div class="mp-account-row" style="display:grid;grid-template-columns:minmax(0,1.8fr) 1.05fr 0.75fr auto;gap:0 12px;align-items:center;">
              <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                <span style="${css({ ...avatar(acctColor(a), 34) })}">${esc(a.name[0])}</span>
                <div style="min-width:0;">
                  ${nameCell}
                  <div style="font-size:11px;color:var(--color-ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:4px;">${esc(a.note)} · ${esc(ago(a.last))}</div>
                </div>
              </div>
              <div><span style="${css(statusPill(st))}">${esc(statusMap[st].label)}</span></div>
              <div style="white-space:nowrap;">
                <span style="font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;">${a.uses}</span>
                <span style="font-size:11px;color:var(--color-ink-3);"> 次</span>
              </div>
              <div style="display:flex;gap:8px;justify-content:flex-end;">
                <button data-act="useAccount" data-id="${a.id}" title="用此账号阅读" style="${css(useBtn)}">使用</button>
                <button data-act="relogin" data-id="${a.id}" title="刷新 Cookie / 重新登录" style="${iconBtn}color:var(--color-ink-2);">↻</button>
                <button class="btn-remove" data-act="removeAccount" data-id="${a.id}" title="删除" style="${iconBtn}color:var(--color-ink-3);font-size:14px;">✕</button>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>`
      : emptyState('这个网站还没有账号', `点击「＋ 添加账号」，在弹出的登录页里登录一次，${s.name}的 Cookie 会自动保存为一个独立账号。`, true);

    const strat = [
      { id: 'manual', title: '手动切换', desc: '每次自己下拉选择账号' },
      { id: 'random', title: '随机切换', desc: '在有效账号中随机挑选' },
      { id: 'least', title: '按使用次数', desc: '优先用得最少的账号' },
      { id: 'time', title: '按使用时间', desc: '优先最久没用过的账号' },
    ].map((d) => {
      const active = d.id === ui.strategy;
      const style = { display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px', borderRadius: '8px', cursor: 'pointer', border: active ? `1.5px solid ${ACCENT}` : '1px solid var(--color-rule)', background: active ? 'var(--color-accent-soft)' : 'var(--color-panel)' };
      const radio = { width: '16px', height: '16px', borderRadius: '50%', border: active ? `5px solid ${ACCENT}` : '2px solid var(--color-rule-strong)', flex: '0 0 16px', marginTop: '4px', boxSizing: 'border-box', display: 'block' };
      return `
      <button type="button" data-act="selectStrategy" data-id="${d.id}" aria-pressed="${active}" style="${css({ ...style, width: '100%', textAlign: 'left', font: 'inherit' })}">
        <span style="${css(radio)}"></span>
        <div>
          <div style="font-size:13px;font-weight:600;">${d.title}</div>
          <div style="font-size:11px;color:var(--color-ink-3);margin-top:4px;">${d.desc}</div>
        </div>
      </button>`;
    }).join('');

    const limitLabel = ui.limit === 0 ? '不限制' : ui.limit + ' 次';

    return `
    <div class="mp-page">
      <div class="mp-page-head">
        <span style="${css(headIcon)}">${esc(s.initial)}</span>
        <div class="mp-page-head-copy">
          <h1 class="mp-page-title">${esc(s.name)}</h1>
          <div class="mp-page-subtitle">${esc(s.url)} · ${list.length} 个账号</div>
        </div>
        <div class="mp-page-actions">
          <button class="mp-primary" data-act="openAdd">添加账号</button>
          <button class="mp-secondary" data-act="goReading">开始阅读 →</button>
        </div>
      </div>
      <div class="mp-page-body">
        <div class="mp-account-list">${table}</div>
        <aside class="mp-settings-panel">
          <div style="font-size:13px;font-weight:700;margin-bottom:4px;">切换策略</div>
          <div style="font-size:11.5px;color:var(--color-ink-3);margin-bottom:16px;">阅读时如何在多个账号间切换</div>
          <div style="display:flex;flex-direction:column;gap:8px;">${strat}</div>
          <div style="border-top:1px solid var(--color-paper-2);margin-top:16px;padding-top:16px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
              <span style="font-size:12.5px;color:var(--color-ink-2);">每账号使用上限</span>
              <span id="limitLabel" style="font-size:12.5px;font-weight:600;">${limitLabel}</span>
            </div>
            <input type="range" min="0" max="50" value="${ui.limit}" data-act="setLimit" style="width:100%;accent-color:${ACCENT};" />
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:16px;">
              <span style="font-size:12.5px;color:var(--color-ink-2);">冷却时间（分钟）</span>
              <span id="cooldownLabel" style="font-size:12.5px;font-weight:600;">${ui.cooldown}</span>
            </div>
            <input type="range" min="0" max="120" step="5" value="${ui.cooldown}" data-act="setCooldown" style="width:100%;accent-color:${ACCENT};margin-top:8px;" />
          </div>
        </aside>
      </div>
    </div>`;
  }

  function statsHtml() {
    const s = site();
    const list = accts();
    const maxUses = Math.max(1, ...list.map((a) => a.uses));
    const curId = currentId();
    const dist = list.length
      ? list.map((a) => {
          const bar = { height: '100%', width: Math.round((a.uses / maxUses) * 100) + '%', background: a.id === curId ? ACCENT : 'var(--color-chart-alt)', borderRadius: '4px' };
          return `
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
              <span style="${css(avatar(acctColor(a), 22))}">${esc(a.name[0])}</span>
              <span style="font-size:12.5px;font-weight:500;">${esc(a.name)}</span>
              <span style="margin-left:auto;font-size:12.5px;font-weight:600;color:var(--color-ink-2);font-variant-numeric:tabular-nums;">${a.uses} 次</span>
            </div>
            <div style="height:10px;background:var(--color-paper-2);border-radius:6px;overflow:hidden;"><div style="${css(bar)}"></div></div>
          </div>`;
        }).join('')
      : '<div style="font-size:12.5px;color:var(--color-ink-3);">暂无账号数据。</div>';

    const log = store.log.length
      ? store.log.map((l) => {
          const tc = {
            switch: { c: ACCENT, bg: 'var(--color-accent-soft)' },
            login: { c: 'var(--color-success)', bg: 'var(--color-success-soft)' },
            warn: { c: 'var(--color-danger)', bg: 'var(--color-danger-soft)' },
          }[l.kind] || { c: 'var(--color-ink-3)', bg: 'var(--color-paper-2)' };
          const tag = { marginLeft: '8px', fontSize: '10px', fontWeight: 600, padding: '4px 8px', borderRadius: '20px', color: tc.c, background: tc.bg, whiteSpace: 'nowrap' };
          return `
          <div style="display:flex;gap:12px;padding:8px 0;border-bottom:1px solid var(--color-paper-2);">
            <span style="font-size:11px;color:var(--color-ink-3);font-variant-numeric:tabular-nums;white-space:nowrap;padding-top:4px;">${esc(l.time)}</span>
            <div style="min-width:0;"><span style="font-size:12.5px;color:var(--color-ink);">${esc(l.text)}</span><span style="${css(tag)}">${esc(l.tag)}</span></div>
          </div>`;
        }).join('')
      : '<div style="font-size:12.5px;color:var(--color-ink-3);">还没有操作记录。</div>';

    return `
    <div class="mp-page">
      <div class="mp-page-head">
        <div class="mp-page-head-copy">
          <h1 class="mp-page-title">使用统计</h1>
          <div class="mp-page-subtitle">${esc(s.name)} · 各账号调用分布与操作日志</div>
        </div>
      </div>
      <div class="mp-stats-body">
        <section class="mp-panel">
          <div style="font-size:13px;font-weight:700;margin-bottom:16px;">账号使用次数分布</div>
          <div style="display:flex;flex-direction:column;gap:16px;">${dist}</div>
        </section>
        <section class="mp-panel" style="display:flex;flex-direction:column;min-height:0">
          <div style="font-size:13px;font-weight:700;margin-bottom:16px;">操作日志</div>
          <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:4px;">${log}</div>
        </section>
      </div>
    </div>`;
  }

  // ----- Reading view (chrome updated per-render; webview kept stable) ----
  function readSwitchBarHtml() {
    if (ui.readControlsCollapsed) return '';
    const cur = current();
    const options = accts()
      .map((a) => `<option value="${a.id}"${a.id === currentId() ? ' selected' : ''}>${esc(a.name)} · ${a.uses} 次 · ${esc(statusMap[displayStatus(a)].label)}</option>`)
      .join('');
    const curStatus = cur ? displayStatus(cur) : 'expired';
    const badge = statusMap[curStatus];
    return `
    <div class="mp-reading-toolbar">
      <div id="readingSwitchControls" class="mp-reading-controls">
        <label class="mp-reading-field">
          <span>当前账号</span>
          <select data-act="pickAccount">
            ${options || '<option>（无账号）</option>'}
          </select>
        </label>
        <label class="mp-reading-field">
          <span>策略</span>
          <select data-act="pickStrategy">
          <option value="manual"${ui.strategy === 'manual' ? ' selected' : ''}>手动选择</option>
          <option value="random"${ui.strategy === 'random' ? ' selected' : ''}>随机切换</option>
          <option value="least"${ui.strategy === 'least' ? ' selected' : ''}>按次数（少的优先）</option>
          <option value="time"${ui.strategy === 'time' ? ' selected' : ''}>按时间（久未用优先）</option>
          </select>
        </label>
      </div>
      <button class="mp-primary mp-reading-next" data-act="nextAccount"${cur ? '' : ' disabled aria-disabled="true"'}>下一个账号</button>
      <div class="mp-reading-status" style="--status-color:${badge.c};--status-bg:${badge.bg}">
        <span class="mp-reading-status-dot" aria-hidden="true"></span>
        <span>${esc(cur ? cur.name : '—')} · ${esc(badge.label)}</span>
      </div>
      <button
        class="mp-reading-toggle"
        data-act="toggleReadControls"
        aria-controls="readTop"
        aria-expanded="true"
        title="收起账号控制"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 10.25 8 5.75l4.5 4.5"/></svg>
        <span>收起</span>
      </button>
    </div>`;
  }

  // Refresh a tab's back/forward availability from its live webview.
  function updateNavState(tab) {
    if (!tab || !tab.wv) return;
    try { tab.canBack = tab.wv.canGoBack(); tab.canFwd = tab.wv.canGoForward(); } catch (_) {}
  }

  // Address-bar navigation: URL, bare domain, or free-text search.
  function navigateAddress(raw) {
    const t = activeTab();
    if (!t || !t.wv) return;
    const v = (raw || '').trim();
    if (!v) return;
    let url;
    if (/^https?:\/\//i.test(v)) url = v;
    else if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(v)) url = 'https://' + v;
    else url = 'https://www.bing.com/search?q=' + encodeURIComponent(v);
    t.url = url;
    t.wv.src = url;
  }

  // ----- Reading tabs (browser-like: new-window requests become tabs) -----
  function readTabsHtml() {
    const cur = current();
    const curStatus = cur ? displayStatus(cur) : 'expired';
    const badge = statusMap[curStatus];
    const strategyLabel = {
      manual: '手动',
      random: '随机',
      least: '按次数',
      time: '按时间',
    }[ui.strategy];
    const tabs = readTabs.map((t) => {
      const active = t.id === activeTabId;
      const tabStyle = { display: 'flex', alignItems: 'center', gap: 'var(--space-2xs)', width: '176px', flex: '0 0 auto', padding: 'var(--space-3xs) var(--space-2xs)', borderRadius: 'var(--radius-md) var(--radius-md) 0 0', cursor: 'pointer', fontSize: 'var(--text-md)', background: active ? 'var(--color-panel)' : 'var(--color-paper-3)', color: active ? 'var(--color-ink)' : 'var(--color-ink-2)', border: 'var(--rule-thin) solid var(--color-rule)', borderBottom: active ? 'var(--rule-thin) solid var(--color-panel)' : 'var(--rule-thin) solid var(--color-rule)' };
      const icon = t.loading
        ? '<span class="mp-spin" style="flex:0 0 auto;"></span>'
        : (t.favicon
            ? `<img src="${esc(t.favicon)}" class="mp-favicon" onerror="this.remove()" />`
            : '<span style="flex:0 0 auto;font-size:12px;">🌐</span>');
      return `
      <div class="mp-read-tab${active ? ' is-active' : ''}" data-act="activateTab" data-id="${t.id}" title="${esc(t.title || t.url)}" style="${css(tabStyle)}" role="tab" tabindex="0" aria-selected="${active}">
        ${icon}
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;">${esc(t.title || t.url)}</span>
        <button data-act="closeTab" data-id="${t.id}" title="关闭标签" class="mp-tabclose" aria-label="关闭标签">✕</button>
      </div>`;
    }).join('');
    const compactControls = ui.readControlsCollapsed
      ? `
      <div class="mp-reading-tab-actions">
        <div class="mp-reading-summary" style="--status-color:${badge.c}">
          <span class="mp-reading-status-dot" aria-hidden="true"></span>
          <strong>${esc(cur ? cur.name : '暂无账号')}</strong>
          <span>· ${esc(badge.label)}</span>
          <span class="mp-reading-summary-strategy">${esc(strategyLabel)}</span>
        </div>
        <button class="mp-primary mp-reading-next" data-act="nextAccount"${cur ? '' : ' disabled aria-disabled="true"'}>下一个</button>
        <button
          class="mp-reading-toggle"
          data-act="toggleReadControls"
          aria-controls="readTop"
          aria-expanded="false"
          title="展开账号控制"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 10.25 8 5.75l4.5 4.5"/></svg>
          <span>展开</span>
        </button>
      </div>`
      : '';
    return `
    <div class="mp-tabstrip">
      <div class="mp-tabstrip-scroll">
        ${tabs}<button data-act="newTab" title="新建标签 (⌘T)" class="mp-tabadd"${cur ? '' : ' disabled aria-disabled="true"'}>＋</button>
      </div>
      ${compactControls}
    </div>`;
  }

  const READ_SKELETON = `
    <div class="read-shell">
      <div id="readTop"></div>
      <div id="readTabs"></div>
      <div class="read-body">
        <div class="read-card">
          <div class="mp-urlbar">
            <button id="navBack" data-act="readBack" title="后退 (⌘[)" class="mp-navbtn" aria-label="后退">‹</button>
            <button id="navFwd" data-act="readFwd" title="前进 (⌘])" class="mp-navbtn" aria-label="前进">›</button>
            <button id="navReload" data-act="reloadOrStop" title="刷新 (⌘R)" class="mp-navbtn" style="font-size:14px;" aria-label="刷新">⟳</button>
            <div class="mp-addr">
              <span style="color:var(--color-success);font-size:11px;flex:0 0 auto;">🔒</span>
              <input id="addrInput" placeholder="输入网址或搜索…" spellcheck="false" autocomplete="off" />
            </div>
            <span id="readAvatar"></span>
          </div>
          <div id="readLoadBar" class="mp-loadbar"><div class="mp-loadbar-fill"></div></div>
          <div id="readViewWrap" class="read-viewwrap"></div>
        </div>
      </div>
    </div>`;

  let mainMode = null;
  // Reading is a small tabbed browser. All tabs of the active account share
  // its partition (same cookies); each tab is its own <webview>.
  let readTabs = []; // { id, url, title, favicon, loading, canBack, canFwd, wv }
  let activeTabId = null;
  let readPartition = null; // partition backing the current tab set
  let readSiteId = null; // site backing the current tab set
  let tabSeq = 0;

  const activeTab = () => readTabs.find((t) => t.id === activeTabId) || null;

  function createTabWebview(tab) {
    const wv = document.createElement('webview');
    wv.setAttribute('partition', readPartition);
    wv.setAttribute('src', tab.url);
    wv.setAttribute('allowpopups', ''); // lets the window-open handler fire so we can tab it
    wv.style.position = 'absolute';
    wv.style.inset = '0';
    wv.style.width = '100%';
    wv.style.height = '100%';
    wv.style.display = 'none';
    const isActive = () => tab.id === activeTabId;
    wv.addEventListener('page-title-updated', (e) => { tab.title = e.title; paintTabs(); });
    wv.addEventListener('page-favicon-updated', (e) => { tab.favicon = (e.favicons && e.favicons[0]) || tab.favicon; paintTabs(); });
    wv.addEventListener('did-start-loading', () => { tab.loading = true; paintTabs(); if (isActive()) paintNav(); });
    wv.addEventListener('did-stop-loading', () => { tab.loading = false; updateNavState(tab); paintTabs(); if (isActive()) paintNav(); });
    const onNav = (e) => { if (e && e.url) tab.url = e.url; updateNavState(tab); paintTabs(); if (isActive()) paintNav(); };
    wv.addEventListener('did-navigate', onNav);
    wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame) onNav(e); });
    tab.wv = wv;
    document.getElementById('readViewWrap').appendChild(wv);
  }

  function openTab(url) {
    if (!readPartition) return; // no account → nothing to browse
    const tab = { id: 'tab' + ++tabSeq, url, title: url };
    readTabs.push(tab);
    activeTabId = tab.id;
    createTabWebview(tab);
    renderMain();
  }

  function closeTab(id) {
    const idx = readTabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const [removed] = readTabs.splice(idx, 1);
    if (removed.wv) removed.wv.remove();
    if (activeTabId === id) {
      const next = readTabs[idx] || readTabs[idx - 1];
      activeTabId = next ? next.id : null;
    }
    if (!readTabs.length && readPartition) {
      // Never leave the browser empty: reopen the site's home as one tab.
      const base = { id: 'tab' + ++tabSeq, url: site().url, title: site().name };
      readTabs.push(base);
      activeTabId = base.id;
      createTabWebview(base);
    }
    renderMain();
  }

  function ensureReadingTabs() {
    const wrap = document.getElementById('readViewWrap');
    const cur = current();
    if (!cur) {
      wrap.innerHTML = emptyState('该网站还没有账号', '先到「账号管理」添加一个账号，再回到这里用它的身份浏览。', false);
      readTabs = [];
      activeTabId = null;
      readPartition = null;
      readSiteId = null;
      return;
    }
    if (readPartition !== cur.partition) {
      // Same site, different account → keep the open pages and reload them under
      // the new account (view the same path as a different identity).
      // Different site → fresh home tab.
      const sameSite = readSiteId === cur.siteId;
      const keep = sameSite && readTabs.length
        ? readTabs.map((t) => ({ url: t.url, title: t.title, active: t.id === activeTabId }))
        : null;
      wrap.innerHTML = '';
      readPartition = cur.partition;
      readSiteId = cur.siteId;
      readTabs = [];
      activeTabId = null;
      if (keep) {
        keep.forEach((p) => {
          const tab = { id: 'tab' + ++tabSeq, url: p.url, title: p.title };
          readTabs.push(tab);
          createTabWebview(tab);
          if (p.active) activeTabId = tab.id;
        });
        if (!activeTabId && readTabs[0]) activeTabId = readTabs[0].id;
      } else {
        const base = { id: 'tab' + ++tabSeq, url: site().url, title: site().name };
        readTabs.push(base);
        activeTabId = base.id;
        createTabWebview(base);
      }
    }
    // Show the active tab, hide the rest (hidden webviews stay alive).
    readTabs.forEach((t) => { if (t.wv) t.wv.style.display = t.id === activeTabId ? 'flex' : 'none'; });
  }

  // Granular chrome painters — webview events only repaint what changed, so
  // the editable address bar keeps focus and the switch bar isn't rebuilt on
  // every page navigation.
  function paintSwitchBar() {
    const top = document.getElementById('readTop');
    if (top) top.innerHTML = readSwitchBarHtml();
  }
  function paintTabs() {
    const el = document.getElementById('readTabs');
    if (el) el.innerHTML = readTabsHtml();
  }
  function paintNav() {
    const t = activeTab();
    const cur = current();
    const addr = document.getElementById('addrInput');
    if (addr && document.activeElement !== addr) addr.value = t ? t.url : (site() ? site().url : '');
    const back = document.getElementById('navBack');
    const fwd = document.getElementById('navFwd');
    if (back) { back.style.opacity = t && t.canBack ? '1' : '0.3'; back.style.cursor = t && t.canBack ? 'pointer' : 'default'; }
    if (fwd) { fwd.style.opacity = t && t.canFwd ? '1' : '0.3'; fwd.style.cursor = t && t.canFwd ? 'pointer' : 'default'; }
    const reload = document.getElementById('navReload');
    if (reload) reload.textContent = t && t.loading ? '✕' : '⟳';
    const bar = document.getElementById('readLoadBar');
    if (bar) bar.style.opacity = t && t.loading ? '1' : '0';
    const av = document.getElementById('readAvatar');
    if (av) {
      const stl = { ...avatar(cur ? acctColor(cur) : ACCENT, 22), borderRadius: '7px', fontSize: '10px', display: 'inline-flex' };
      av.setAttribute('style', css(stl));
      av.textContent = cur ? cur.name[0] : '?';
    }
  }
  function renderReadingChrome() {
    if (!document.getElementById('readTop')) return; // not in reading view
    paintSwitchBar();
    paintTabs();
    paintNav();
  }

  function renderMain() {
    const main = document.getElementById('main');
    if (ui.view === 'reading') {
      if (mainMode !== 'reading') {
        main.innerHTML = READ_SKELETON;
        mainMode = 'reading';
        readTabs = [];
        activeTabId = null;
        readPartition = null;
        readSiteId = null;
      }
      ensureReadingTabs();
      renderReadingChrome();
    } else {
      main.innerHTML = ui.view === 'accounts' ? accountsHtml() : statsHtml();
      mainMode = ui.view;
      readTabs = [];
      activeTabId = null;
      readPartition = null;
      readSiteId = null;
    }
  }

  // ----- Login modal (skeleton stable while open; webview kept stable) ----
  let modalMode = null;
  let loginWebview = null;

  function modalSkeletonHtml() {
    const s = siteById(ui.pending.siteId);
    const relogin = !!ui.pending.relogin;
    const headIcon = { ...avatar(s.color, 38), borderRadius: '10px', fontSize: '16px' };
    const footer = relogin
      ? `<div style="flex:1;font-size:12px;color:var(--color-ink-3);">重新登录后该账号的 Cookie 会被刷新</div>
         <button id="saveAccountBtn" data-act="saveAccount" style="height:44px;padding:0 16px;border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;color:var(--color-accent-ink);background:var(--color-rule-strong);">完成刷新</button>`
      : `<span style="font-size:12px;color:var(--color-ink-3);">账号备注</span>
         <input id="newNameInput" placeholder="例如：主号 / 备用号 A" style="flex:1;height:44px;border:1px solid var(--color-rule);border-radius:8px;padding:0 12px;font-size:13px;" />
         <button id="saveAccountBtn" data-act="saveAccount" style="height:44px;padding:0 16px;border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;color:var(--color-accent-ink);background:var(--color-rule-strong);">保存账号</button>`;
    return `
    <div id="modalBackdrop" data-act="closeAdd" class="backdrop">
      <div class="modal">
        <div style="height:52px;flex:0 0 52px;border-bottom:1px solid var(--color-rule);display:flex;align-items:center;padding:0 16px;gap:12px;">
          <span style="${css(headIcon)}">${esc(s.initial)}</span>
          <div style="flex:1;">
            <div style="font-size:14px;font-weight:600;">${relogin ? '刷新 Cookie · ' : '登录到 '}${esc(s.name)}</div>
            <div style="font-size:11px;color:var(--color-ink-3);">${relogin ? '在下方重新登录，新的 Cookie 会写回同一个账号' : '在下方真实登录，登录后 Cookie 会自动抓取并保存为一个独立账号'}</div>
          </div>
          <button data-act="closeAdd" style="width:30px;height:30px;border:none;background:var(--color-paper-2);border-radius:8px;cursor:pointer;color:var(--color-ink-2);font-size:15px;">✕</button>
        </div>
        <div style="height:60px;flex:0 0 60px;background:var(--color-panel);border-bottom:1px solid var(--color-rule);display:flex;align-items:center;gap:8px;padding:0 12px;">
          <span style="color:var(--color-rule-strong);font-size:15px;">‹ ›</span>
          <div style="flex:1;height:44px;background:var(--color-panel);border:1px solid var(--color-rule);border-radius:7px;display:flex;align-items:center;padding:0 8px;gap:8px;">
            <span style="color:var(--color-success);font-size:11px;">🔒</span>
            <input id="loginUrlInput" value="${esc(ui.pending.loginUrl)}" placeholder="登录页 URL" style="flex:1;border:none;outline:none;font-size:11.5px;color:var(--color-ink);background:transparent;" />
          </div>
          <button data-act="openUrl" style="height:44px;padding:0 12px;border:1px solid var(--color-rule);background:var(--color-panel);border-radius:7px;font-size:12px;font-weight:500;cursor:pointer;color:var(--color-ink);">打开</button>
        </div>
        <div class="modal-view"><div id="loginViewWrap" class="login-viewwrap"></div></div>
        <div id="loginStatus"></div>
        <div style="height:72px;flex:0 0 72px;border-top:1px solid var(--color-rule);display:flex;align-items:center;padding:0 16px;gap:12px;">
          ${footer}
        </div>
      </div>
    </div>`;
  }

  function loginStatusHtml() {
    if (ui.captured) {
      return `
      <div style="padding:8px 16px;background:var(--color-success-ink);color:var(--color-success-soft);display:flex;align-items:center;gap:12px;">
        <span style="width:22px;height:22px;border-radius:50%;background:var(--color-success);color:var(--color-success-ink);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;">✓</span>
        <div style="flex:1;"><div style="font-size:13px;font-weight:600;">已检测到登录并抓取 Cookie</div><div style="font-size:11px;opacity:0.75;">Cookie 已写入该账号的独立分区，点「保存账号」记住它。</div></div>
      </div>`;
    }
    const msg = ui.hint || '登录成功后会自动检测该网站的 Cookie…';
    const warn = !!ui.hint;
    return `<div style="padding:8px 16px;font-size:12px;color:${warn ? 'var(--color-danger)' : 'var(--color-ink-3)'};background:${warn ? 'var(--color-danger-soft)' : 'var(--color-panel)'};border-top:1px solid var(--color-rule);">${esc(msg)}</div>`;
  }

  function ensureLoginWebview() {
    const wrap = document.getElementById('loginViewWrap');
    wrap.innerHTML = '';
    const wv = document.createElement('webview');
    wv.setAttribute('partition', ui.pending.partition);
    wv.setAttribute('src', ui.pending.loginUrl);
    wv.setAttribute('allowpopups', '');
    const onNav = () => checkCapture();
    wv.addEventListener('did-navigate', onNav);
    wv.addEventListener('did-navigate-in-page', onNav);
    wv.addEventListener('did-frame-finish-load', onNav);
    wrap.appendChild(wv);
    loginWebview = wv;
  }

  function updateModalDynamic() {
    const status = document.getElementById('loginStatus');
    if (status) status.innerHTML = loginStatusHtml();
    const btn = document.getElementById('saveAccountBtn');
    if (btn) btn.style.background = ui.captured ? ACCENT : 'var(--color-rule-strong)';
  }

  let capturePoll = null;

  function renderModal() {
    const host = document.getElementById('modalHost');
    if (!ui.modalOpen) {
      if (modalMode) {
        host.innerHTML = '';
        modalMode = null;
        loginWebview = null;
        if (capturePoll) { clearInterval(capturePoll); capturePoll = null; }
      }
      return;
    }
    if (modalMode !== 'open') {
      host.innerHTML = modalSkeletonHtml();
      modalMode = 'open';
      ensureLoginWebview();
      // Some sites set cookies via XHR without a navigation event; poll as a
      // backstop so capture is detected even then.
      if (capturePoll) clearInterval(capturePoll);
      capturePoll = setInterval(() => { if (!ui.captured) checkCapture(); }, 1500);
    }
    updateModalDynamic();
  }

  // ==================================================================
  //  Render orchestration
  // ==================================================================
  function render() {
    const titlebar = document.getElementById('titlebar');
    titlebar.className = ui.view === 'reading' ? 'is-reading' : '';
    titlebar.innerHTML = titlebarHtml();
    document.getElementById('sidebar').innerHTML = sidebarHtml();
    renderMain();
    renderModal();
  }

  // ----- Events ----------------------------------------------------------
  const handlers = {
    toggleSidebar: () => { ui.sidebarOpen = !ui.sidebarOpen; savePrefs(); render(); },
    toggleReadControls: () => {
      ui.readControlsCollapsed = !ui.readControlsCollapsed;
      savePrefs();
      paintSwitchBar();
      paintTabs();
    },
    goAccounts: () => { ui.view = 'accounts'; render(); },
    goReading: () => { ui.view = 'reading'; render(); },
    goStats: () => { ui.view = 'stats'; render(); },
    selectSite: (id) => { ui.selectedSiteId = id; ui.hint = ''; ui.renaming = null; savePrefs(); render(); refreshStatuses(); },
    removeSite: async (id) => {
      const s = siteById(id);
      const ok = await api.confirm({ message: `删除网站「${s ? s.name : ''}」？`, detail: '该网站下的所有账号与其 Cookie 分区都会被清除，无法恢复。', confirmLabel: '删除' });
      if (!ok) return;
      store = await api.removeSite(id);
      if (!siteById(ui.selectedSiteId)) ui.selectedSiteId = store.sites[0] ? store.sites[0].id : null;
      savePrefs();
      render();
      refreshStatuses();
    },
    selectStrategy: (id) => { ui.strategy = id; savePrefs(); render(); },
    toggleAddSite: () => { ui.addingSite = !ui.addingSite; render(); },
    confirmAddSite,
    cancelAddSite: () => { ui.addingSite = false; render(); },
    openAdd,
    useAccount: (id) => {
      const a = accts().find((x) => x.id === id);
      if (a) applyUse(a, '手动');
    },
    relogin,
    startRename,
    removeAccount: async (id) => {
      const a = accts().find((x) => x.id === id);
      const ok = await api.confirm({ message: `删除账号「${a ? a.name : ''}」？`, detail: '该账号的本地 Cookie 分区也会一并清除，无法恢复。', confirmLabel: '删除' });
      if (ok) await removeAccount(id);
    },
    nextAccount: autoPick,
    newTab: () => { const s = site(); if (s) openTab(s.url); },
    reloadOrStop: () => { const t = activeTab(); if (t && t.wv) { t.loading ? t.wv.stop() : t.wv.reload(); } },
    readBack: () => { const t = activeTab(); if (t && t.wv && t.canBack) t.wv.goBack(); },
    readFwd: () => { const t = activeTab(); if (t && t.wv && t.canFwd) t.wv.goForward(); },
    activateTab: (id) => { activeTabId = id; renderMain(); },
    closeTab: (id, e) => { if (e) e.stopPropagation(); closeTab(id); },
    closeAdd,
    saveAccount,
    openUrl: () => {
      const input = document.getElementById('loginUrlInput');
      if (input && loginWebview) { loginWebview.src = input.value; }
    },
  };

  document.body.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    // Backdrop closes only when the click is the backdrop itself.
    if (el.id === 'modalBackdrop' && e.target !== el) return;
    const fn = handlers[el.dataset.act];
    if (fn) fn(el.dataset.id, e, el);
  });

  document.body.addEventListener('change', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'pickAccount') {
      const a = accts().find((x) => x.id === el.value);
      if (a) applyUse(a, '手动');
    } else if (el.dataset.act === 'pickStrategy') {
      ui.strategy = el.value;
      savePrefs();
      render();
    } else if (el.dataset.act === 'setLimit' || el.dataset.act === 'setCooldown') {
      savePrefs();
      render(); // reflect status/pill changes driven by limit/cooldown
    }
  });

  document.body.addEventListener('input', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'setLimit') {
      ui.limit = +el.value;
      const lbl = document.getElementById('limitLabel');
      if (lbl) lbl.textContent = ui.limit === 0 ? '不限制' : ui.limit + ' 次';
    } else if (el.dataset.act === 'setCooldown') {
      ui.cooldown = +el.value;
      const lbl = document.getElementById('cooldownLabel');
      if (lbl) lbl.textContent = ui.cooldown;
    }
  });

  // Address bar (Enter → navigate) and inline rename (Enter/Esc).
  document.body.addEventListener('keydown', (e) => {
    const actionTarget = e.target.closest('[data-act][tabindex="0"]');
    if (actionTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      const fn = handlers[actionTarget.dataset.act];
      if (fn) fn(actionTarget.dataset.id, e, actionTarget);
    } else if (e.target.id === 'addrInput') {
      if (e.key === 'Enter') { navigateAddress(e.target.value); e.target.blur(); }
    } else if (e.target.id === 'renameInput') {
      if (e.key === 'Enter') confirmRename();
      else if (e.key === 'Escape') cancelRename();
    } else if (e.target.id === 'loginUrlInput') {
      if (e.key === 'Enter' && loginWebview) loginWebview.src = e.target.value;
    }
  });

  // ----- Init ------------------------------------------------------------
  // A guest page asked to open a new window → route it into a tab instead of
  // letting a separate window pop up. Login pop-ups navigate in place.
  api.onOpenTab(({ url, guestId }) => {
    try {
      if (loginWebview && loginWebview.getWebContentsId && loginWebview.getWebContentsId() === guestId) {
        loginWebview.src = url;
        return;
      }
    } catch (_) {}
    if (ui.view !== 'reading') { ui.view = 'reading'; render(); }
    openTab(url);
  });

  // Menu accelerators (⌘T / ⌘W / ⌘R / ⌘L / ⌘[ / ⌘] / ⌘⇧A / ⌘⇧N).
  api.onShortcut((name) => {
    if (name === 'add-account') { if (!ui.modalOpen) openAdd(); return; }
    if (name === 'next-account') {
      if (ui.view !== 'reading') { ui.view = 'reading'; render(); }
      autoPick();
      return;
    }
    if (name === 'new-tab') {
      if (ui.view !== 'reading') { ui.view = 'reading'; render(); }
      const s = site();
      if (s) openTab(s.url);
      return;
    }
    if (name === 'close-tab') {
      // Close the active tab; if it's the last one (or we're not browsing),
      // ⌘W closes the window like a normal browser.
      if (ui.view === 'reading' && readTabs.length > 1 && activeTabId) closeTab(activeTabId);
      else window.close();
      return;
    }
    if (ui.view !== 'reading') return;
    const t = activeTab();
    switch (name) {
      case 'reload': if (t && t.wv) t.wv.reload(); break;
      case 'focus-address': { const a = document.getElementById('addrInput'); if (a) { a.focus(); a.select(); } break; }
      case 'back': if (t && t.wv && t.canBack) t.wv.goBack(); break;
      case 'forward': if (t && t.wv && t.canFwd) t.wv.goForward(); break;
    }
  });

  async function init() {
    loadPrefs();
    store = await api.getState();
    // Restore last-selected site if it still exists, else the first.
    ui.selectedSiteId = (ui._lastSite && siteById(ui._lastSite)) ? ui._lastSite : (store.sites[0] ? store.sites[0].id : null);
    render();
    refreshStatuses();
  }

  init();
})();

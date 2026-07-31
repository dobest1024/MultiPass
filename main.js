'use strict';

/*
 * Multi-Account Browser · MultiPass — main process.
 *
 * Core idea: one website, many accounts. Each account gets its own persistent
 * Electron session partition ("persist:mp_<accountId>"), which is a fully
 * isolated cookie / storage jar. A <webview> loaded with that partition is
 * therefore logged in as exactly that account — switching accounts is just
 * switching the partition. This is real isolation, not a mock.
 *
 * The main process owns:
 *   - the persisted store (sites, accounts, current selection, log)
 *   - creating / clearing partitions
 *   - reading a partition's cookies (to tell whether an account is logged in)
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_ICON = path.join(__dirname, 'assets', 'icon.png');

// A desktop Chrome UA improves login compatibility on sites that sniff Electron.
app.userAgentFallback =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const DEFAULT_SITES = [
  { id: 'geektime', name: '极客时间', host: 'time.geekbang.org', url: 'https://time.geekbang.org/', loginUrl: 'https://time.geekbang.org/', initial: '极', color: '#f36f21' },
  { id: 'dedao', name: '得到', host: 'www.dedao.cn', url: 'https://www.dedao.cn/', loginUrl: 'https://www.dedao.cn/login', initial: '得', color: '#e8503a' },
];
const DEFAULT_SITES_VERSION = 2;
const LEGACY_DEFAULT_SITE_IDS = new Set(['deepseek', 'baidu']);

let store = { sites: [], accounts: [], currentBySite: {}, log: [] };

const dataFile = () => path.join(app.getPath('userData'), 'multipass-data.json');
const partitionFor = (accountId) => 'persist:mp_' + accountId;

function loadStore() {
  try {
    store = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
  } catch (_) {
    store = {
      sites: DEFAULT_SITES.slice(),
      accounts: [],
      currentBySite: {},
      log: [],
      defaultSitesVersion: DEFAULT_SITES_VERSION,
    };
  }
  if (!Array.isArray(store.sites) || !store.sites.length) store.sites = DEFAULT_SITES.slice();
  if (!Array.isArray(store.accounts)) store.accounts = [];
  if (!store.currentBySite || typeof store.currentBySite !== 'object') store.currentBySite = {};
  if (!Array.isArray(store.log)) store.log = [];
  migrateDefaultSites();
  saveStore();
}

function migrateDefaultSites() {
  if (store.defaultSitesVersion === DEFAULT_SITES_VERSION) return;

  const usedSiteIds = new Set(store.accounts.map((account) => account.siteId));
  store.sites = store.sites.filter((site) => (
    !LEGACY_DEFAULT_SITE_IDS.has(site.id) || usedSiteIds.has(site.id)
  ));

  for (const defaultSite of DEFAULT_SITES) {
    const index = store.sites.findIndex((site) => site.id === defaultSite.id);
    if (index === -1) store.sites.push({ ...defaultSite });
    else store.sites[index] = { ...store.sites[index], ...defaultSite };
  }

  for (const siteId of LEGACY_DEFAULT_SITE_IDS) {
    if (!store.sites.some((site) => site.id === siteId)) delete store.currentBySite[siteId];
  }
  store.defaultSitesVersion = DEFAULT_SITES_VERSION;
}

function saveStore() {
  try {
    fs.writeFileSync(dataFile(), JSON.stringify(store, null, 2));
  } catch (e) {
    console.error('Failed to persist store:', e);
  }
}

function clock() {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

function pushLog(text, tag, kind) {
  store.log = [{ time: clock(), text, tag, kind, ts: Date.now() }, ...store.log].slice(0, 80);
}

function siteById(id) {
  return store.sites.find((s) => s.id === id);
}

function newId() {
  return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ----- Window -----------------------------------------------------------
function createWindow() {
  const b = store.win && typeof store.win === 'object' ? store.win : {};
  const win = new BrowserWindow({
    width: b.width || 1240,
    height: b.height || 820,
    x: Number.isInteger(b.x) ? b.x : undefined,
    y: Number.isInteger(b.y) ? b.y : undefined,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: '#f4f7fb',
    icon: APP_ICON,
    title: '多账号浏览器 · MultiPass',
    // Hide the native title bar so the in-app toolbar isn't duplicated by it;
    // keep the traffic lights, inset over our 44px toolbar.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 15 } }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true, // enables the <webview> we use for each account
    },
  });

  win.loadFile('index.html');

  // Remember window size/position between launches.
  const saveBounds = () => {
    if (!win.isMinimized() && !win.isFullScreen()) {
      store.win = win.getBounds();
      saveStore();
    }
  };
  win.on('close', saveBounds);

  // Harden embedded <webview>s and let login pop-ups (OAuth) open.
  win.webContents.on('will-attach-webview', (_e, webPreferences) => {
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    delete webPreferences.preload;
  });
  win.webContents.on('did-attach-webview', (_e, contents) => {
    // Don't let embedded pages spawn separate pop-up windows. Forward the URL
    // to the renderer so it opens as a tab (browser-like).
    contents.setWindowOpenHandler((details) => {
      win.webContents.send('mp:open-tab', { url: details.url, guestId: contents.id });
      return { action: 'deny' };
    });
  });

  return win;
}

// ----- Application menu (keyboard shortcuts route to the renderer) ------
function sendShortcut(name) {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  if (win) win.webContents.send('mp:shortcut', name);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const shortcut = (label, accelerator, name) => ({ label, accelerator, click: () => sendShortcut(name) });

  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' }, // copy/paste/select-all work in inputs and webviews
    {
      label: '标签页',
      submenu: [
        shortcut('新建标签', 'CmdOrCtrl+T', 'new-tab'),
        shortcut('关闭标签', 'CmdOrCtrl+W', 'close-tab'),
        { type: 'separator' },
        shortcut('刷新', 'CmdOrCtrl+R', 'reload'),
        shortcut('聚焦地址栏', 'CmdOrCtrl+L', 'focus-address'),
        shortcut('后退', 'CmdOrCtrl+[', 'back'),
        shortcut('前进', 'CmdOrCtrl+]', 'forward'),
      ],
    },
    {
      label: '账号',
      submenu: [
        shortcut('下一个账号', 'CmdOrCtrl+Shift+A', 'next-account'),
        shortcut('添加账号', 'CmdOrCtrl+Shift+N', 'add-account'),
      ],
    },
    // Custom view/window menus omit the default Reload (⌘R) and Close (⌘W)
    // items so they don't collide with the tab shortcuts above.
    { label: '视图', submenu: [{ role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [])] },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ----- IPC: state ------------------------------------------------------
ipcMain.handle('mp:getState', () => store);

// ----- IPC: login lifecycle -------------------------------------------
// beginLogin reserves an account id (and thus a partition) so the login
// webview writes cookies straight into the jar the account will keep.
ipcMain.handle('mp:beginLogin', (_e, siteId) => {
  const s = siteById(siteId);
  const accountId = newId();
  return { accountId, siteId, partition: partitionFor(accountId), loginUrl: s ? s.loginUrl : '' };
});

ipcMain.handle('mp:cancelLogin', async (_e, accountId) => {
  try {
    await session.fromPartition(partitionFor(accountId)).clearStorageData();
  } catch (_) {}
  return store;
});

ipcMain.handle('mp:saveAccount', (_e, { accountId, siteId, name }) => {
  const account = {
    id: accountId,
    siteId,
    name: name || '新账号',
    partition: partitionFor(accountId),
    note: '刚登录',
    uses: 0,
    last: Date.now(),
    createdAt: Date.now(),
  };
  store.accounts.push(account);
  if (!store.currentBySite[siteId]) store.currentBySite[siteId] = accountId;
  pushLog(`保存「${account.name}」Cookie`, '登录', 'login');
  saveStore();
  return store;
});

// ----- IPC: account operations ----------------------------------------
ipcMain.handle('mp:removeAccount', async (_e, accountId) => {
  const account = store.accounts.find((a) => a.id === accountId);
  store.accounts = store.accounts.filter((a) => a.id !== accountId);
  if (account) {
    if (store.currentBySite[account.siteId] === accountId) {
      const next = store.accounts.find((a) => a.siteId === account.siteId);
      if (next) store.currentBySite[account.siteId] = next.id;
      else delete store.currentBySite[account.siteId];
    }
    pushLog(`删除账号「${account.name}」`, '管理', 'warn');
    try {
      await session.fromPartition(partitionFor(accountId)).clearStorageData();
    } catch (_) {}
  }
  saveStore();
  return store;
});

ipcMain.handle('mp:useAccount', (_e, { siteId, accountId, tag }) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (account) {
    account.uses += 1;
    account.last = Date.now();
    store.currentBySite[siteId] = accountId;
    pushLog(`切换到「${account.name}」`, tag || '手动', 'switch');
    saveStore();
  }
  return store;
});

ipcMain.handle('mp:renameAccount', (_e, { accountId, name }) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (account && name && name.trim()) {
    account.name = name.trim();
    saveStore();
  }
  return store;
});

// Re-login into an EXISTING account's partition to refresh its cookies —
// reuses the same partition so no duplicate account is created.
ipcMain.handle('mp:beginRelogin', (_e, accountId) => {
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) return null;
  const s = siteById(account.siteId);
  return { accountId, siteId: account.siteId, partition: account.partition, loginUrl: s ? s.loginUrl : account.partition, relogin: true };
});

ipcMain.handle('mp:addSite', (_e, site) => {
  const id = 's' + Date.now().toString(36);
  store.sites.push({
    id,
    name: site.name,
    host: site.host,
    url: site.url,
    loginUrl: site.loginUrl || site.url,
    initial: (site.name || '?')[0],
    color: site.color || '#0a84ff',
  });
  saveStore();
  return store;
});

ipcMain.handle('mp:removeSite', async (_e, siteId) => {
  if (store.sites.length <= 1) return store; // keep at least one target site
  store.sites = store.sites.filter((s) => s.id !== siteId);
  const gone = store.accounts.filter((a) => a.siteId === siteId);
  store.accounts = store.accounts.filter((a) => a.siteId !== siteId);
  delete store.currentBySite[siteId];
  for (const a of gone) {
    try { await session.fromPartition(a.partition).clearStorageData(); } catch (_) {}
  }
  saveStore();
  return store;
});

ipcMain.handle('mp:pushLog', (_e, { text, tag, kind }) => {
  pushLog(text, tag, kind);
  saveStore();
  return store;
});

// Native confirm dialog (window.confirm is unavailable under contextIsolation).
ipcMain.handle('mp:confirm', async (_e, { message, detail, confirmLabel }) => {
  const win = BrowserWindow.getFocusedWindow();
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['取消', confirmLabel || '确定'],
    defaultId: 1,
    cancelId: 0,
    message: message || '确认操作？',
    detail: detail || '',
  });
  return response === 1;
});

// ----- IPC: cookie inspection -----------------------------------------
// How we know an account is "logged in": its partition holds cookies that
// would be sent to the site URL.
ipcMain.handle('mp:cookieInfo', async (_e, { partition, url }) => {
  try {
    const cookies = await session.fromPartition(partition).cookies.get({ url });
    const hasSession = cookies.some((c) => /sess|token|sid|auth|uid|pass/i.test(c.name));
    return { count: cookies.length, hasSession };
  } catch (_) {
    return { count: 0, hasSession: false };
  }
});

ipcMain.handle('mp:openExternal', (_e, url) => shell.openExternal(url));

// ----- App lifecycle ---------------------------------------------------
app.whenReady().then(() => {
  // BrowserWindow.icon is ignored by macOS. Set the Dock icon explicitly so
  // `npm start` uses the same artwork as packaged builds.
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(APP_ICON);
  loadStore();
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

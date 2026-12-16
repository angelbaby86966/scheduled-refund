/**
 * 阿里云云主机批量管理工作台 - 前端逻辑 v3.5
 * 纯前端版本：直接调用阿里云 API，无需后端服务器
 * 支持管理员/普通用户角色管理 + 多账号数据隔离
 */
console.log('%c[app.js] v119 已加载 - 修复立即退订排除实例被误退（byRegion 源头过滤 + 执行器兜底 excludeMap）', 'background:#3b82f6;color:white;padding:4px 8px;font-weight:bold;border-radius:4px;');
console.log('[app.js] 加载时间:', new Date().toISOString(), 'WB_SUPABASE_FUNCTIONS:', window.WB_SUPABASE_FUNCTIONS);

// ====== 用户命名空间（多账号数据隔离） ======
function getUserPrefix() {
  try {
    if (currentUser && currentUser.user) return 'wb_' + currentUser.user + '_';
  } catch(e) {}
  return 'wb_default_';
}

// ====== 登录检查 v2（双重存储保险） ======
(function() {
  var KEY = 'wb_logged_in_v2';
  var loggedIn = false;
  try {
    if (sessionStorage.getItem(KEY)) { loggedIn = true; }
    else if (localStorage.getItem(KEY)) {
      try { sessionStorage.setItem(KEY, localStorage.getItem(KEY)); } catch(e) {}
      loggedIn = true;
    }
  } catch(e) {}
  if (!loggedIn) {
    window.location.replace('login.html');
  }
})();

// ====== 当前用户信息 ======
var currentUser = null;
(function() {
  try {
    var key = 'wb_logged_in_v2';
    var raw = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (raw) { currentUser = JSON.parse(raw); }
  } catch(e) {}
})();

// ====== 用户管理（管理员权限） ======
// 用户数据现在从云端 Supabase 读取，localStorage 作为缓存
var USERS_KEY = 'wb_users_cache';

function getUserDB() {
  try {
    var db = localStorage.getItem(USERS_KEY);
    if (db) return JSON.parse(db);
  } catch(e) {}
  return { admin: 'zhangruiyao', users: {} };
}

function saveUserDB(db) {
  try { localStorage.setItem(USERS_KEY, JSON.stringify(db)); return true; }
  catch(e) { return false; }
}

function isAdmin() {
  return currentUser && currentUser.role === 'admin';
}

function showUserManager() {
  if (!isAdmin()) return;
  document.getElementById('userMgrModal').style.display = 'flex';
  renderUserList();
}

function hideUserManager() {
  document.getElementById('userMgrModal').style.display = 'none';
}

function renderUserList() {
  var container = document.getElementById('userListContainer');
  container.innerHTML = '<div style="color:#999;text-align:center;padding:12px;">☁️ 正在从云端加载...</div>';

  // 从云端刷新用户数据
  if (window.CloudStore) {
    CloudStore.getAllUsers().then(function(db) {
      saveUserDB(db);
      renderUserListFromDB(db);
    }).catch(function(err) {
      // 云端失败，用本地缓存
      var db = getUserDB();
      renderUserListFromDB(db);
      container.innerHTML = '<div style="color:#faad14;text-align:center;padding:4px;font-size:12px;">⚠️ 云端加载失败，显示本地缓存</div>' + container.innerHTML;
    });
  } else {
    renderUserListFromDB(getUserDB());
  }
}

function renderUserListFromDB(db) {
  var container = document.getElementById('userListContainer');
  var users = db.users || {};
  var keys = Object.keys(users);

  if (keys.length === 0) {
    container.innerHTML = '<div style="color:#999;text-align:center;padding:12px;">暂无普通用户</div>';
    return;
  }

  var html = '<table style="width:100%;font-size:13px;border-collapse:collapse;">' +
    '<tr style="border-bottom:1px solid #eee;"><th style="text-align:left;padding:6px;">用户名</th><th style="text-align:left;padding:6px;">创建时间</th><th style="text-align:center;padding:6px;">操作</th></tr>';

  for (var i = 0; i < keys.length; i++) {
    var u = users[keys[i]];
    var time = u.createdAt ? new Date(u.createdAt).toLocaleDateString('zh-CN') : '-';
    html += '<tr style="border-bottom:1px solid #f0f0f0;">' +
      '<td style="padding:8px 6px;">' + escapeHtmlText(keys[i]) + '</td>' +
      '<td style="padding:8px 6px;color:#999;">' + time + '</td>' +
      '<td style="padding:8px 6px;text-align:center;">' +
        '<button onclick="deleteUser(\'' + escapeHtmlText(keys[i]) + '\')" style="color:#ff4d4f;border:none;background:none;cursor:pointer;font-size:12px;" ' +
        (keys[i] === 'xiaoshi' ? 'disabled title="默认用户不可删除" style="color:#ccc;"' : '') + '>删除</button>' +
      '</td></tr>';
  }
  html += '</table>';
  container.innerHTML = html;
}

function escapeHtmlText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function addUser() {
  var nameEl = document.getElementById('newUserName');
  var passEl = document.getElementById('newUserPass');
  var msgEl = document.getElementById('addUserMsg');
  var username = (nameEl.value || '').trim();
  var password = (passEl.value || '').trim();

  if (!username || !password) {
    msgEl.innerHTML = '<span style="color:#ff4d4f;">用户名和密码不能为空</span>';
    return;
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    msgEl.innerHTML = '<span style="color:#ff4d4f;">用户名只能包含英文、数字和下划线</span>';
    return;
  }
  if (username === 'zhangruiyao') {
    msgEl.innerHTML = '<span style="color:#ff4d4f;">不能使用管理员用户名</span>';
    return;
  }

  msgEl.innerHTML = '<span style="color:#1890ff;">☁️ 正在写入云端...</span>';

  // 从云端检查并写入
  CloudStore.getAllUsers().then(function(db) {
    if (db.users && db.users[username]) {
      msgEl.innerHTML = '<span style="color:#ff4d4f;">用户 "' + escapeHtmlText(username) + '" 已存在</span>';
      return Promise.reject('exists');
    }
    return CloudStore.addUser(username, password, currentUser.user);
  }).then(function() {
    msgEl.innerHTML = '<span style="color:#52c41a;">✅ 用户 "' + escapeHtmlText(username) + '" 新增成功（已同步云端）</span>';
    nameEl.value = '';
    passEl.value = '';
    renderUserList();
  }).catch(function(err) {
    if (err === 'exists') return;
    msgEl.innerHTML = '<span style="color:#ff4d4f;">❌ 添加失败: ' + (err.message || err) + '</span>';
  });
}

function deleteUser(username) {
  if (username === 'xiaoshi') {
    alert('xiaoshi 是默认用户，不可删除');
    return;
  }
  if (username === currentUser.user) {
    alert('不能删除自己');
    return;
  }
  if (!confirm('确定删除用户 "' + username + '"？删除后该用户将无法登录。')) return;

  // 从云端删除
  if (window.CloudStore) {
    CloudStore.deleteUser(username).then(function() {
      renderUserList();
    }).catch(function(err) {
      alert('删除失败: ' + (err.message || err));
    });
  } else {
    var db = getUserDB();
    if (db.users) delete db.users[username];
    saveUserDB(db);
    renderUserList();
  }
}

function exportUserDB() {
  var resultEl = document.getElementById('exportResult');
  // ⚠️ 2026-11-16：用户库含账号清单，属管理员操作，必须校验角色。
  //    （导出的 JSON 已不再包含任何账号口令 —— 服务端不再下发 password。）
  if (!isAdmin()) {
    resultEl.innerHTML = '<span style="color:#ff4d4f">仅管理员可导出用户库</span>';
    return;
  }
  resultEl.innerHTML = '<span style="color:#1890ff">☁️ 正在从云端加载...</span>';
  if (!window.CloudStore) {
    resultEl.innerHTML = '<span style="color:#ff4d4f">云端模块未加载</span>';
    return;
  }
  CloudStore.getAllUsers().then(function(db) {
    saveUserDB(db);
    try {
      var jsonStr = JSON.stringify(db, null, 2);
      // 复制到剪贴板
      var textarea = document.createElement('textarea');
      textarea.value = jsonStr;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      var success = document.execCommand('copy');
      document.body.removeChild(textarea);

      if (success) {
        resultEl.innerHTML = '<span style="color:#52c41a">✅ 已复制用户数据库到剪贴板（云端数据）</span>';
      } else {
        prompt('请复制以下用户数据库 JSON：', jsonStr);
        resultEl.innerHTML = '<span style="color:#1890ff">已弹出复制窗口</span>';
      }
    } catch(e) {
      resultEl.innerHTML = '<span style="color:#ff4d4f">❌ 导出失败: ' + e.message + '</span>';
    }
  }).catch(function(err) {
    resultEl.innerHTML = '<span style="color:#ff4d4f">❌ 加载失败: ' + (err.message || err) + '</span>';
  });
}

function updateUserBadge() {
  var badge = document.getElementById('userBadge');
  if (!badge) return;
  var roleLabel = isAdmin() ? '👑 管理员' : '👤 普通用户';
  var roleColor = isAdmin() ? '#f59e0b' : '#1677ff';
  badge.innerHTML = '<span style="padding:4px 10px;border-radius:12px;font-size:12px;font-weight:600;background:' + roleColor + ';color:#fff;">' + roleLabel + ': ' + currentUser.user + '</span>';
}

function updateAdminUI() {
  var btn = document.getElementById('userMgrBtn');
  if (btn && isAdmin()) {
    btn.style.display = 'inline-block';
  }
}

// 全局错误捕获
window.onerror = function(msg, url, line) {
  console.error('[JS ERROR]', msg, 'at', url, 'line', line);
  var container = document.getElementById('logArea');
  if (container) {
    var entry = document.createElement('div');
    entry.className = 'log-entry log-error';
    entry.textContent = '[' + new Date().toLocaleTimeString('zh-CN') + '] ❌ JS错误: ' + msg + ' (行' + line + ')';
    container.appendChild(entry);
    container.scrollTop = container.scrollHeight;
  }
};

window.addEventListener('unhandledrejection', function(event) {
  console.error('[UNHANDLED REJECTION]', event.reason);
  var container = document.getElementById('logArea');
  if (container) {
    var entry = document.createElement('div');
    entry.className = 'log-entry log-error';
    var errMsg = event.reason ? (event.reason.message || String(event.reason)) : '未知错误';
    entry.textContent = '[' + new Date().toLocaleTimeString('zh-CN') + '] ❌ 异步错误: ' + errMsg;
    container.appendChild(entry);
    container.scrollTop = container.scrollHeight;
  }
});

// ====== 状态 ======
var state = {
  hasCredentials: false,
  regionData: {},
  selectedRegions: new Set(),
  selectedInstances: new Map(),
  allTemplates: [],
  regionCommands: {},
  refundItems: [],          // 非全额退订搜索结果
  refundSelected: new Set(), // 已勾选的实例 ID
  scheduleTimerId: null,     // 前端定时退订 setTimeout ID
};

// 内置地区「默认注册表」：代码里的初始值，页面上的增删改都发生在运行时合并层
var REGION_INFO_DEFAULT = {
  'cn-hangzhou':  '杭州',
  'cn-beijing':   '北京',
  'cn-shanghai':  '上海',
  'cn-shenzhen':  '深圳',
  'cn-chengdu':   '成都',
  'cn-guangzhou': '广州',
  'cn-heyuan':    '河源',
  'cn-wuhan-lr':  '武汉',
  'cn-wulanchabu': '乌兰察布',
  'cn-qingdao':   '青岛',
  'cn-zhangjiakou': '张家口',
  'cn-huhehaote': '呼和浩特',
};

var REGION_COLORS_DEFAULT = {
  'cn-hangzhou':  '#1677ff',
  'cn-beijing':   '#ef4444',
  'cn-shanghai':  '#f59e0b',
  'cn-shenzhen':  '#10b981',
  'cn-chengdu':   '#f97316',
  'cn-guangzhou': '#8b5cf6',
  'cn-heyuan':    '#06b6d4',
  'cn-wuhan-lr':  '#ec4899',
  'cn-wulanchabu': '#14b8a6',
  'cn-qingdao':   '#6366f1',
  'cn-zhangjiakou': '#84cc16',
  'cn-huhehaote': '#d946ef',
};

// 内置地区的默认可用区（仅地区管理页展示用，下游逻辑不依赖）
var REGION_ZONE_DEFAULT = {
  'cn-hangzhou':  '华东1',
  'cn-beijing':   '华北2',
  'cn-shanghai':  '华东2',
  'cn-shenzhen':  '华南1',
  'cn-chengdu':   '西南1',
  'cn-guangzhou': '华南3',
  'cn-heyuan':    '华南2',
  'cn-wuhan-lr':  '华中1',
  'cn-wulanchabu': '华北6',
  'cn-qingdao':   '华北1',
  'cn-zhangjiakou': '华北3',
  'cn-huhehaote': '华北5',
};

// 【2026-09-19 页面式地区管理】运行时合并注册表（内置默认 + 自定义 + 改名覆盖）。
// 注意：保持这三个对象「引用不变、只改内容」—— 下游 31 处遍历点与大量
// 名称/颜色映射代码直接引用它们，合并后零下游改动。
var REGION_INFO = {};
var REGION_COLORS = {};
var REGION_ZONE_INFO = {};

// 自定义地区注册表持久化 key，结构：
// {"custom":[{"id","name","zone","color"}...],"overrides":{"cn-hangzhou":{"name","zone"}},"removed":["cn-xx"]}
//   - custom    自定义地区（完整定义，含颜色）
//   - overrides 内置地区的改名/改区（REGION_ID 不可改，只覆盖展示字段）
//   - removed   被删除的内置地区（默认注册表仍在代码里，「恢复默认」可一键找回）
var REGION_REGISTRY_KEY = 'wb_region_registry_v1';

// 自定义地区分配颜色的色板（优先取未占用的颜色；全占用则随机生成）
var REGION_COLOR_PALETTE = [
  '#f43f5e', '#d946ef', '#6366f1', '#0ea5e9', '#22c55e', '#eab308',
  '#fb923c', '#a855f7', '#2dd4bf', '#84cc16', '#f472b6', '#60a5fa',
];

// ====== 地区启用 / 禁用开关（2026-09-19 新增）======
// 需求：保留全量 9 个地区在页面与所有功能中可用；若后续需要临时摘掉某些地区，
// 把对应 regionId 放进 REGION_DISABLED_DEFAULT 即可，页面「⚙️ 地区管理」里也可切换。
// 实现：全量注册表不动，只维护一个「禁用名单」；所有需要遍历地区的代码统一走
//       activeRegionIds()，被禁用的地区就不会参与任何展示、请求与批量操作。
var REGION_DISABLED_DEFAULT = []; // 默认不禁用任何地区
var REGION_DISABLED_KEY = 'wb_region_disabled_v1';

function getDisabledRegions() {
  try {
    var raw = localStorage.getItem(REGION_DISABLED_KEY);
    if (raw !== null) {
      var arr = JSON.parse(raw);
      if (Object.prototype.toString.call(arr) === '[object Array]') {
        return arr.filter(function (r) { return !!REGION_INFO[r]; });
      }
    }
  } catch (e) { /* 无 local storage（隐私模式）时退回默认值 */ }
  return REGION_DISABLED_DEFAULT.slice();
}

function isRegionEnabled(rid) {
  return getDisabledRegions().indexOf(rid) === -1;
}

// 所有「要遍历地区」的地方统一从这里取 —— 已禁用地区一律不出现
function activeRegionIds() {
  return Object.keys(REGION_INFO).filter(isRegionEnabled);
}

// 名字后面带上「（已禁用）」标记，仅用于管理弹窗里区分状态
function regionDisplayName(rid) {
  return (REGION_INFO[rid] || rid) + (isRegionEnabled(rid) ? '' : '（已禁用）');
}

function saveDisabledRegions(arr) {
  var clean = (arr || []).filter(function (r) { return !!REGION_INFO[r]; });
  try { localStorage.setItem(REGION_DISABLED_KEY, JSON.stringify(clean)); } catch (e) {}
  // 禁用某个地区后，把它从「已勾选」里剔除，避免后续批量操作仍打到已禁用地区
  if (typeof state !== 'undefined' && state && state.selectedRegions) {
    clean.forEach(function (r) { state.selectedRegions.delete(r); });
  }
  refreshRegionCountTexts();
  return clean;
}

function resetDisabledRegions() {
  try { localStorage.removeItem(REGION_DISABLED_KEY); } catch (e) {}
  if (typeof state !== 'undefined' && state && state.selectedRegions) {
    REGION_DISABLED_DEFAULT.forEach(function (r) { state.selectedRegions.delete(r); });
  }
  refreshRegionCountTexts();
  return REGION_DISABLED_DEFAULT.slice();
}

// 页面上所有「N 个地区 / N 个地域」的文案统一刷新成当前启用数量
// （index.html 里这些位置写成 <span class="region-count-slot">9</span> 占位）
function refreshRegionCountTexts() {
  var n = activeRegionIds().length;
  var els = document.querySelectorAll('.region-count-slot');
  for (var i = 0; i < els.length; i++) els[i].textContent = n;
  return n;
}

// 默认名单的中文串（提示语里复用，避免写死）
function disabledRegionNames() {
  return REGION_DISABLED_DEFAULT.map(function (r) { return REGION_INFO[r]; }).join(' / ');
}

// ====== 页面式地区管理：注册表读取 / 合并（内置 + 自定义 + 覆盖 − 已删除）======

// 读 localStorage 注册表；数据缺失或损坏时退回空注册表（= 内置 9 地区全启用）
function loadRegionRegistry() {
  var reg = { custom: [], overrides: {}, removed: [] };
  try {
    var raw = localStorage.getItem(REGION_REGISTRY_KEY);
    if (raw) {
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        if (Object.prototype.toString.call(obj.custom) === '[object Array]') {
          reg.custom = obj.custom.filter(function (c) {
            return c && c.id && /^[a-z0-9-]+$/.test(c.id);
          });
        }
        if (obj.overrides && typeof obj.overrides === 'object' && obj.overrides !== null) {
          reg.overrides = obj.overrides;
        }
        if (Object.prototype.toString.call(obj.removed) === '[object Array]') {
          reg.removed = obj.removed.filter(function (r) { return !!REGION_INFO_DEFAULT[r]; });
        }
      }
    }
  } catch (e) { /* 隐私模式或 JSON 损坏时退回默认 */ }
  return reg;
}

function saveRegionRegistry(reg) {
  try { localStorage.setItem(REGION_REGISTRY_KEY, JSON.stringify(reg)); } catch (e) {}
  return reg;
}

// 把「默认注册表 + 改名覆盖 + 自定义 − 已删除内置」合并进运行时对象。
// 只清空并重写对象内容、不改对象引用 —— 下游所有直接引用
// REGION_INFO / REGION_COLORS 的代码无需任何改动。
function applyRegionRegistry() {
  var reg = loadRegionRegistry();
  Object.keys(REGION_INFO).forEach(function (k) { delete REGION_INFO[k]; });
  Object.keys(REGION_COLORS).forEach(function (k) { delete REGION_COLORS[k]; });
  Object.keys(REGION_ZONE_INFO).forEach(function (k) { delete REGION_ZONE_INFO[k]; });

  // 1) 内置地区（跳过已被删除的）
  Object.keys(REGION_INFO_DEFAULT).forEach(function (key) {
    if (reg.removed.indexOf(key) !== -1) return;
    REGION_INFO[key] = REGION_INFO_DEFAULT[key];
    REGION_COLORS[key] = REGION_COLORS_DEFAULT[key];
    REGION_ZONE_INFO[key] = REGION_ZONE_DEFAULT[key] || '-';
  });

  // 2) 内置地区改名/改区覆盖
  Object.keys(reg.overrides).forEach(function (key) {
    if (!REGION_INFO[key]) return; // 只对仍然存在的地区生效
    var o = reg.overrides[key] || {};
    if (o.name) REGION_INFO[key] = o.name;
    if (o.zone) REGION_ZONE_INFO[key] = o.zone;
  });

  // 3) 自定义地区
  reg.custom.forEach(function (c) {
    if (!c || !c.id) return;
    REGION_INFO[c.id] = c.name || c.id;
    REGION_COLORS[c.id] = c.color || pickRegionColor();
    REGION_ZONE_INFO[c.id] = c.zone || '-';
  });
}

// 初始化入口：必须在任何下游渲染前完成合并（幂等，可安全重复调用）。
// ① 脚本加载时立即执行一次（早于 DOMContentLoaded 的所有渲染逻辑）；
// ② init() 最顶部再兜底调用一次。
function initRegionRegistry() {
  applyRegionRegistry();
}
initRegionRegistry();

// 给自定义地区挑一个未被占用的颜色；色板用尽则随机生成一个 hex
function pickRegionColor() {
  var used = {};
  Object.keys(REGION_COLORS).forEach(function (k) { used[REGION_COLORS[k]] = true; });
  for (var i = 0; i < REGION_COLOR_PALETTE.length; i++) {
    if (!used[REGION_COLOR_PALETTE[i]]) return REGION_COLOR_PALETTE[i];
  }
  var hex = ('000000' + Math.floor(Math.random() * 0xffffff).toString(16)).slice(-6);
  return '#' + hex;
}

// 任何地区变更（添加/编辑/删除/启停/恢复默认）后统一调它：
// 刷新计数文案 + 地区管理表格 + 全部下游列表（地域卡片、实例、命令、模板、下单网格）
function refreshAllRegionUI() {
  refreshRegionCountTexts();
  renderRegionMgmtTable();
  if (typeof renderRegionCards === 'function') renderRegionCards();
  if (typeof updateSelectAllBtn === 'function') updateSelectAllBtn();
  if (typeof renderInstances === 'function') renderInstances();
  if (typeof updateSelectedList === 'function') updateSelectedList();
  if (typeof updateBatchUnsubBtn === 'function') updateBatchUnsubBtn();
  if (typeof initOrderGrid === 'function') initOrderGrid();
  if (typeof updateCmdRegionGrid === 'function') updateCmdRegionGrid();
  if (typeof updateStep2TemplateName === 'function') updateStep2TemplateName();
}

// ====== 「🗺️ 地区管理」页面（2026-09-19 由勾选弹窗升级为独立 tab 页）======
// 表格 + 启停 + 增删改 + 恢复默认；所有变更走 refreshAllRegionUI() 免刷新联动下游。

// HTML 属性转义（用户输入的名称/区域要写进 input value / innerHTML）
function escAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 渲染地区管理表格：REGION_ID | 名称 | 区域 | 状态 | 操作
function renderRegionMgmtTable() {
  var tbody = document.getElementById('regionMgmtTableBody');
  if (!tbody) return;
  var rids = Object.keys(REGION_INFO);
  if (rids.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state">暂无地区，点击「➕ 添加地域」新增，或「↩️ 恢复默认」找回内置地区</div></td></tr>';
    return;
  }
  tbody.innerHTML = rids.map(function (rid) {
    var enabled = isRegionEnabled(rid);
    var isBuiltin = !!REGION_INFO_DEFAULT[rid];
    var tag = isBuiltin ? '' : '<span class="region-custom-tag">自定义</span>';
    var badge = enabled
      ? '<span class="region-badge region-badge-on">启用</span>'
      : '<span class="region-badge region-badge-off">禁用</span>';
    // 操作列：编辑（蓝）+ 启用/禁用（按当前状态二选一）+ 删除（红）
    var toggleBtn = enabled
      ? '<button class="btn btn-xs" style="background:#ff9800;color:#fff;border:none;" onclick="toggleRegionEnabled(\'' + rid + '\')">禁用</button>'
      : '<button class="btn btn-xs" style="background:#10b981;color:#fff;border:none;" onclick="toggleRegionEnabled(\'' + rid + '\')">启用</button>';
    return '<tr>' +
      '<td class="mono">' + escHtml(rid) + '</td>' +
      '<td>' + escHtml(REGION_INFO[rid] || rid) + tag + '</td>' +
      '<td>' + escHtml(REGION_ZONE_INFO[rid] || '-') + '</td>' +
      '<td>' + badge + '</td>' +
      '<td class="region-actions">' +
        '<button class="btn btn-xs" style="background:#1677ff;color:#fff;border:none;" onclick="openRegionEditModal(\'' + rid + '\')">编辑</button>' +
        toggleBtn +
        '<button class="btn btn-xs" style="background:#e74c3c;color:#fff;border:none;" onclick="deleteRegion(\'' + rid + '\')">删除</button>' +
      '</td>' +
    '</tr>';
  }).join('');
}

// 添加 / 编辑共用的弹窗构建器
// opts: { title, id, idReadonly, name, zone, submitFn, submitLabel }
function buildRegionFormModal(opts) {
  var idField = opts.idReadonly
    ? '<input class="input" id="rgFormId" value="' + escAttr(opts.id) + '" disabled style="background:#f3f4f6;color:#6b7280;" title="REGION_ID 是下游 API 的 key，不可修改">'
    : '<input class="input" id="rgFormId" placeholder="如 cn-fujian" maxlength="64" autofocus>';
  var html =
    '<div class="modal-mask" id="regionFormMask" onclick="if(event.target===this)closeRegionFormModal()">' +
      '<div class="modal-dialog" style="max-width:440px;">' +
        '<div class="modal-header"><h3>' + opts.title + '</h3>' +
          '<button class="modal-close" onclick="closeRegionFormModal()">×</button></div>' +
        '<div class="modal-body">' +
          '<div class="form-group"><label>REGION_ID</label>' + idField + '</div>' +
          '<div class="form-group"><label>名称</label>' +
            '<input class="input" id="rgFormName" placeholder="如 福建" maxlength="32" value="' + escAttr(opts.name) + '"></div>' +
          '<div class="form-group"><label>区域（可留空，默认 -）</label>' +
            '<input class="input" id="rgFormZone" placeholder="如 华东1" maxlength="32" value="' + escAttr(opts.zone) + '"></div>' +
          '<div id="rgFormError" style="color:#e74c3c;font-size:12px;min-height:16px;"></div>' +
        '</div>' +
        '<div class="modal-footer">' +
          '<button class="btn btn-sm" onclick="closeRegionFormModal()">取消</button>' +
          '<button class="btn btn-sm btn-primary" onclick="' + opts.submitFn + '">' + opts.submitLabel + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  document.body.insertAdjacentHTML('beforeend', html);
  var idInput = document.getElementById('rgFormId');
  if (idInput && !idInput.disabled) {
    idInput.focus();
  } else {
    var nameInput = document.getElementById('rgFormName');
    if (nameInput) nameInput.focus();
  }
}

function closeRegionFormModal() {
  var m = document.getElementById('regionFormMask');
  if (m) m.remove();
}

function openRegionAddModal() {
  buildRegionFormModal({
    title: '➕ 添加地域',
    id: '', idReadonly: false, name: '', zone: '',
    submitFn: 'submitRegionAdd()', submitLabel: '确认添加',
  });
}

// 添加自定义地区：格式校验 + 查重 + 自动分配颜色，默认启用，写入注册表
function submitRegionAdd() {
  var errEl = document.getElementById('rgFormError');
  function fail(msg) { if (errEl) errEl.textContent = msg; }
  var id = (document.getElementById('rgFormId').value || '').trim();
  var name = (document.getElementById('rgFormName').value || '').trim();
  var zone = (document.getElementById('rgFormZone').value || '').trim();
  if (!/^[a-z0-9-]+$/.test(id)) { fail('REGION_ID 仅允许小写字母、数字和连字符（如 cn-fujian）'); return; }
  if (REGION_INFO[id]) { fail('REGION_ID「' + escHtml(id) + '」已存在，不能重复'); return; }
  if (!name) name = id;
  var reg = loadRegionRegistry();
  reg.custom.push({ id: id, name: name, zone: zone || '-', color: pickRegionColor() });
  saveRegionRegistry(reg);
  applyRegionRegistry();
  closeRegionFormModal();
  refreshAllRegionUI();
  log('➕ 已添加自定义地区：' + name + '（' + id + '），默认启用', 'info');
}

function openRegionEditModal(rid) {
  if (!REGION_INFO[rid]) return;
  buildRegionFormModal({
    title: '✏️ 编辑地区',
    id: rid, idReadonly: true,
    name: REGION_INFO[rid] || '', zone: REGION_ZONE_INFO[rid] || '',
    submitFn: "submitRegionEdit('" + rid + "')", submitLabel: '保存',
  });
}

// 编辑名称/区域：内置地区写 overrides，自定义地区直接改 custom 条目（REGION_ID 不可改）
function submitRegionEdit(rid) {
  var errEl = document.getElementById('rgFormError');
  function fail(msg) { if (errEl) errEl.textContent = msg; }
  if (!REGION_INFO[rid]) { fail('该地区已不存在，请刷新页面'); return; }
  var name = (document.getElementById('rgFormName').value || '').trim();
  var zone = (document.getElementById('rgFormZone').value || '').trim();
  if (!name) { fail('名称不能为空'); return; }
  var reg = loadRegionRegistry();
  if (REGION_INFO_DEFAULT[rid]) {
    reg.overrides[rid] = { name: name, zone: zone || '-' };
  } else {
    var found = false;
    reg.custom.forEach(function (c) {
      if (c.id === rid) { c.name = name; c.zone = zone || '-'; found = true; }
    });
    if (!found) reg.custom.push({ id: rid, name: name, zone: zone || '-', color: REGION_COLORS[rid] || pickRegionColor() });
  }
  saveRegionRegistry(reg);
  applyRegionRegistry();
  closeRegionFormModal();
  refreshAllRegionUI();
  log('✏️ 已更新地区：' + name + '（' + rid + '）', 'info');
}

// 启用 / 禁用切换：写现有 wb_region_disabled_v1 名单，下游立即少/多该地区
function toggleRegionEnabled(rid) {
  if (!REGION_INFO[rid]) return;
  var disabled = getDisabledRegions();
  var idx = disabled.indexOf(rid);
  if (idx === -1) {
    if (activeRegionIds().length <= 1) { alert('至少要保留一个启用地区'); return; }
    disabled.push(rid);
    saveDisabledRegions(disabled);
    log('⛔ 已禁用地区「' + REGION_INFO[rid] + '」，已从分配池移除', 'info');
  } else {
    disabled.splice(idx, 1);
    saveDisabledRegions(disabled);
    log('✅ 已启用地区「' + REGION_INFO[rid] + '」', 'info');
  }
  refreshAllRegionUI();
}

// 删除：自定义真删；内置摘出注册表（「恢复默认」可一键找回），confirm 二次确认
function deleteRegion(rid) {
  if (!REGION_INFO[rid]) return;
  var isBuiltin = !!REGION_INFO_DEFAULT[rid];
  var nameBefore = REGION_INFO[rid] || rid;
  if (isBuiltin) {
    if (!confirm('确定删除内置地区「' + nameBefore + '」（' + rid + '）？\n\n可通过「恢复默认」按钮一键找回。')) return;
  } else {
    if (!confirm('确定删除自定义地区「' + nameBefore + '」（' + rid + '）？此操作不可恢复。')) return;
  }
  var reg = loadRegionRegistry();
  if (isBuiltin) {
    if (reg.removed.indexOf(rid) === -1) reg.removed.push(rid);
    delete reg.overrides[rid];
  } else {
    reg.custom = reg.custom.filter(function (c) { return c.id !== rid; });
  }
  saveRegionRegistry(reg);
  applyRegionRegistry();
  // 同步清出禁用名单，避免残留脏数据
  saveDisabledRegions(getDisabledRegions().filter(function (r) { return r !== rid; }));
  refreshAllRegionUI();
  log('🗑️ 已删除地区「' + nameBefore + '」（' + rid + '）', 'info');
}

// 恢复默认：清空自定义注册表 + 清空禁用名单，回到内置 9 地区全启用
function resetRegionRegistry() {
  var total = Object.keys(REGION_INFO_DEFAULT).length;
  if (!confirm('确定恢复默认？\n\n将清除所有自定义地区与改名，并重新启用全部内置地区（' + total + ' 个）。')) return;
  try { localStorage.removeItem(REGION_REGISTRY_KEY); } catch (e) {}
  applyRegionRegistry();
  try { localStorage.removeItem(REGION_DISABLED_KEY); } catch (e) {}
  if (typeof state !== 'undefined' && state && state.selectedRegions) state.selectedRegions.clear();
  refreshAllRegionUI();
  log('↩️ 已恢复默认：' + Object.keys(REGION_INFO).length + ' 个内置地区，全部启用', 'info');
}

// 超时设置的 fetch 封装（用于直接调用阿里云 API 的防超时）
function safeApiCall(promiseFn, timeoutMs) {
  var tm = timeoutMs || 300000;
  return new Promise(function(resolve, reject) {
    var timer = setTimeout(function() { reject(new Error('请求超时')); }, tm);
    promiseFn().then(function(v) { clearTimeout(timer); resolve(v); })
              .catch(function(e) { clearTimeout(timer); reject(e); });
  });
}

// 带超时的 fetch（AbortController），单个请求不会无限挂起
async function fetchWithTimeout(url, options, timeoutMs) {
  timeoutMs = timeoutMs || 60000;
  var controller = new AbortController();
  var timer = setTimeout(function() {
    try { controller.abort(); } catch(e) {}
  }, timeoutMs);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// ====== 日志 ======
function log(msg, level) {
  level = level || 'info';
  var area = document.getElementById('logArea');
  var time = new Date().toLocaleTimeString('zh-CN');
  area.innerHTML += '<div class="log-entry log-' + level + '">[' + time + '] ' + msg + '</div>';
  area.scrollTop = area.scrollHeight;
}

function clearLogs() {
  document.getElementById('logArea').innerHTML = '<div class="log-entry log-info">日志已清空。</div>';
}

// ====== 凭证管理 ======
function renderCredentialProfiles() {
  var list = document.getElementById('credProfileList');
  var cur = document.getElementById('credCurrentValue');
  var hint = document.getElementById('credCurrentHint');
  var bar = document.getElementById('credCurrentBar');
  if (!list) return;

  var profiles = AliyunClient.listProfiles();
  var active = AliyunClient.getActiveProfile();

  if (active) {
    cur.textContent = '🎯 ' + active.name + ' · ' + active.ak_id_hint;
    hint.textContent = '(' + profiles.length + ' 个凭证)';
    bar.classList.add('active');
  } else {
    cur.textContent = '未选择';
    hint.textContent = '(' + profiles.length + ' 个凭证)';
    bar.classList.remove('active');
  }

  if (!profiles.length) {
    list.innerHTML = '<div class="cred-profile-empty">尚未保存任何凭证 · 下方填表保存第一条</div>';
    return;
  }
  function esc(s) {
    return String(s).replace(/[<>&"]/g, function(c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; });
  }
  list.innerHTML = profiles.map(function(p) {
    var radio = p.active ? '✓' : '○';
    var safeName = esc(p.name);
    return ''
      + '<div class="cred-profile-item' + (p.active ? ' active' : '') + '" data-name="' + safeName + '">'
      + '  <div class="cred-profile-radio">' + radio + '</div>'
      + '  <div class="cred-profile-name">'
      + '    <div class="cred-profile-name-text">' + safeName + '</div>'
      + '    <div class="cred-profile-meta">'
      + '      <span class="cred-profile-ak">' + p.ak_id_hint + '</span>'
      + (p.note ? '      <span>' + esc(p.note) + '</span>' : '')
      + '    </div>'
      + '  </div>'
      + '  <div class="cred-profile-actions">'
      + (p.active
          ? '    <button class="btn-use" disabled style="opacity:0.55;cursor:default;">使用中</button>'
          : '    <button class="btn-use" data-action="use" data-name="' + safeName + '">使用</button>')
      + '    <button class="btn-delete" data-action="delete" data-name="' + safeName + '">删除</button>'
      + '  </div>'
      + '</div>';
  }).join('');

  Array.prototype.forEach.call(list.querySelectorAll('button[data-action]'), function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var action = btn.getAttribute('data-action');
      var name = btn.getAttribute('data-name');
      if (action === 'use') useCredentialProfile(name);
      else if (action === 'delete') deleteCredentialProfile(name);
    });
  });
  Array.prototype.forEach.call(list.querySelectorAll('.cred-profile-item'), function(row) {
    row.addEventListener('click', function() {
      var name = row.getAttribute('data-name');
      var active = AliyunClient.getActiveProfile();
      if (active && active.name === name) return;
      useCredentialProfile(name);
    });
  });

  renderBatchCredSelect();
  // 凭证列表变化后，同步刷新「参与退订的凭证」勾选区（保留用户已有勾选，自动剔除已删除凭证）
  if (typeof renderCancelCredSelect === 'function' && document.getElementById('cancelCredList')) {
    renderCancelCredSelect(getCancelCredSelection());
  }
}

function escAttr(s) {
  return String(s).replace(/[<>&"]/g, function(c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; });
}
function escHtml(s) {
  return String(s).replace(/[<>&]/g, function(c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]; });
}

// 批量操作凭证下拉（重启 / 重置 / 退订 三按钮共用）：多选下拉，列出全部已保存凭证，
// 用户勾选 N 个账号后，批量操作会对这 N 个账号**并发**执行（每个账号走"重列该账号地域实例 + 重启/重置/退订"）。
var _batchCredSelected = [];  // 持久化在 window 范围内：当前勾选的凭证名数组

function renderBatchCredSelect() {
  var btn = document.getElementById('batchCredBtn');
  var dd = document.getElementById('batchCredDropdown');
  if (!btn || !dd) return;
  if (!window.AliyunClient || !AliyunClient.listProfiles) {
    btn.textContent = '凭证模块未加载';
    btn.disabled = true;
    dd.innerHTML = '';
    return;
  }
  var profiles = AliyunClient.listProfiles();
  var active = AliyunClient.getActiveProfile();
  var existingNames = new Set(profiles.map(function(p){ return p.name; }));
  // 清理已删除的凭证
  _batchCredSelected = (_batchCredSelected || []).filter(function(n){ return existingNames.has(n); });
  // 首次渲染且 active 存在：默认勾上当前凭证（避免用户每次都得手动勾）
  if (_batchCredSelected.length === 0 && active) _batchCredSelected = [active.name];

  var html = '';
  profiles.forEach(function(p) {
    var checked = _batchCredSelected.indexOf(p.name) >= 0;
    var label = escHtml(p.name) + (p.ak_id_hint ? ' · ' + escHtml(p.ak_id_hint) : '') + (p.note ? ' · ' + escHtml(p.note) : '');
    html += '<label class="cred-multi-item' + (checked ? ' checked' : '') + '" data-name="' + escAttr(p.name) + '">' +
              '<input type="checkbox"' + (checked ? ' checked' : '') + ' data-credname="' + escAttr(p.name) + '">' +
              '<span class="cred-multi-name">' + label + '</span>' +
            '</label>';
  });
  dd.innerHTML = html;

  // ★ 关键修复：给每个 checkbox 单独绑定 change 事件，否则浏览器原生 toggle 后 _batchCredSelected 不更新
  Array.prototype.forEach.call(dd.querySelectorAll('input[type=checkbox][data-credname]'), function(cb) {
    cb.addEventListener('change', function() { onBatchCredToggle(cb); });
  });

  // 点击行也能 toggle（点 label 空白处也能翻），但点 input 本体时让浏览器原生 + change 监听处理
  Array.prototype.forEach.call(dd.querySelectorAll('.cred-multi-item'), function(item) {
    item.addEventListener('click', function(e) {
      e.stopPropagation();
      if (e.target.tagName === 'INPUT') return; // input 自己走 change 监听
      var cb = item.querySelector('input[type=checkbox]');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
    });
  });

  var n = _batchCredSelected.length;
  btn.textContent = n === 0 ? '— 选择凭证（多选）—' : '✓ 凭证（已选 ' + n + '）';
  btn.disabled = profiles.length === 0;
  btn.title = n > 0
    ? '本次批量操作将使用所选 ' + n + ' 个阿里云账号：\n' + _batchCredSelected.join('\n')
    : '选择本次批量操作使用的阿里云凭证（可多选，多账号并发执行）';
}

function toggleBatchCredDropdown() {
  var dd = document.getElementById('batchCredDropdown');
  if (!dd) return;
  dd.style.display = dd.style.display === 'block' ? 'none' : 'block';
  if (dd.style.display === 'block') {
    // 自动调整下拉位置（避免超出右边屏幕）
    setTimeout(function() {
      var wrap = dd.parentElement;
      if (!wrap) return;
      var rect = wrap.getBoundingClientRect();
      var ddRect = dd.getBoundingClientRect();
      if (rect.right + ddRect.width > window.innerWidth - 8) {
        dd.style.left = 'auto';
        dd.style.right = '0';
      }
    }, 0);
  }
}

function onBatchCredToggle(cb) {
  var name = cb.getAttribute('data-credname');
  if (!name) return;
  if (!_batchCredSelected) _batchCredSelected = [];
  if (cb.checked) {
    if (_batchCredSelected.indexOf(name) < 0) _batchCredSelected.push(name);
  } else {
    _batchCredSelected = _batchCredSelected.filter(function(n){ return n !== name; });
  }
  // 只更新按钮文字和 label 样式，避免重建 DOM 抹掉用户当前焦点
  var btn = document.getElementById('batchCredBtn');
  if (btn) {
    var n = _batchCredSelected.length;
    btn.textContent = n === 0 ? '— 选择凭证（多选）—' : '✓ 凭证（已选 ' + n + '）';
    btn.title = n > 0 ? ('本次批量操作将使用所选 ' + n + ' 个阿里云账号：\n' + _batchCredSelected.join('\n')) : '选择本次批量操作使用的阿里云凭证';
  }
  var dd = document.getElementById('batchCredDropdown');
  if (dd) {
    var lbl = dd.querySelector('.cred-multi-item[data-name="' + cssEscape(name) + '"]');
    if (lbl) lbl.classList.toggle('checked', cb.checked);
  }
}

function cssEscape(s) {
  return String(s).replace(/(["\\\\\.])/g, '\\\\$1');
}

function getSelectedBatchCreds() {
  return (_batchCredSelected || []).slice();
}

// ====== 凭证多选通用组件工厂（自定义命令弹窗 / 防火墙批量执行弹窗复用） ======
// 与上面的 batchCred* 同款交互，但按实例隔离选中状态，互不影响
function makeCredMultiSelect(btnId, ddId) {
  return { btnId: btnId, ddId: ddId, selected: [] };
}

function credMultiSyncBtn(inst) {
  var btn = document.getElementById(inst.btnId);
  if (!btn) return;
  var profiles = (window.AliyunClient && AliyunClient.listProfiles) ? AliyunClient.listProfiles() : [];
  btn.disabled = profiles.length === 0;
  var n = (inst.selected || []).length;
  btn.textContent = n === 0 ? '— 选择凭证（多选）—' : '✓ 凭证（已选 ' + n + '）';
  btn.title = n > 0 ? '本次将对所选 ' + n + ' 个阿里云账号逐账号执行：\n' + inst.selected.join('\n') : '选择阿里云凭证（可多选，逐账号执行）';
}

function renderCredMultiFor(inst) {
  var btn = document.getElementById(inst.btnId);
  var dd = document.getElementById(inst.ddId);
  if (!btn || !dd) return;
  if (!window.AliyunClient || !AliyunClient.listProfiles) {
    btn.textContent = '凭证模块未加载';
    btn.disabled = true;
    dd.innerHTML = '';
    return;
  }
  var profiles = AliyunClient.listProfiles();
  var active = AliyunClient.getActiveProfile();
  var existingNames = {};
  profiles.forEach(function(p) { existingNames[p.name] = true; });
  inst.selected = (inst.selected || []).filter(function(n) { return existingNames[n]; });
  // 默认勾上当前凭证（避免每次手动勾）
  if (inst.selected.length === 0 && active) inst.selected = [active.name];

  var html = '';
  profiles.forEach(function(p) {
    var checked = inst.selected.indexOf(p.name) >= 0;
    var label = escHtml(p.name) + (p.ak_id_hint ? ' · ' + escHtml(p.ak_id_hint) : '') + (p.note ? ' · ' + escHtml(p.note) : '');
    html += '<label class="cred-multi-item' + (checked ? ' checked' : '') + '" data-name="' + escAttr(p.name) + '">' +
              '<input type="checkbox"' + (checked ? ' checked' : '') + ' data-credname="' + escAttr(p.name) + '">' +
              '<span class="cred-multi-name">' + label + '</span>' +
            '</label>';
  });
  dd.innerHTML = html;

  Array.prototype.forEach.call(dd.querySelectorAll('input[type=checkbox][data-credname]'), function(cb) {
    cb.addEventListener('change', function() { credMultiToggle(inst, cb); });
  });
  Array.prototype.forEach.call(dd.querySelectorAll('.cred-multi-item'), function(item) {
    item.addEventListener('click', function(e) {
      e.stopPropagation();
      if (e.target.tagName === 'INPUT') return;
      var cb = item.querySelector('input[type=checkbox]');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
    });
  });
  credMultiSyncBtn(inst);
}

function credMultiToggle(inst, cb) {
  var name = cb.getAttribute('data-credname');
  if (!name) return;
  if (!inst.selected) inst.selected = [];
  if (cb.checked) {
    if (inst.selected.indexOf(name) < 0) inst.selected.push(name);
  } else {
    inst.selected = inst.selected.filter(function(n) { return n !== name; });
  }
  credMultiSyncBtn(inst);
  var dd = document.getElementById(inst.ddId);
  if (dd) {
    var lbl = dd.querySelector('.cred-multi-item[data-name="' + cssEscape(name) + '"]');
    if (lbl) lbl.classList.toggle('checked', cb.checked);
  }
  if (typeof inst.onChange === 'function') { try { inst.onChange(inst); } catch(e) { console.warn('[credMulti] onChange', e); } }
}

function toggleCredMultiDropdown(inst) {
  var dd = document.getElementById(inst.ddId);
  if (!dd) return;
  dd.style.display = dd.style.display === 'block' ? 'none' : 'block';
  if (dd.style.display === 'block') renderCredMultiFor(inst);  // 每次打开重渲染（凭证列表可能变化）
}

function credMultiGetSelected(inst) {
  return (inst.selected || []).slice();
}

// 自定义命令弹窗 / 防火墙批量执行弹窗 / 防火墙应用面板 各自的实例与入口
var ccCredMulti = makeCredMultiSelect('ccCredBtn', 'ccCredDropdown');
var fwCredMulti = makeCredMultiSelect('fwCredBtn', 'fwCredDropdown');
var fwApplyCredMulti = makeCredMultiSelect('fwApplyCredBtn', 'fwApplyCredDropdown');
var orderCredMulti = makeCredMultiSelect('orderCredBtn', 'orderCredDropdown');
function toggleOrderCredDropdown() { toggleCredMultiDropdown(orderCredMulti); }
orderCredMulti.onChange = function(){ if (typeof updateOrderSummary === 'function') updateOrderSummary(); };
function toggleCcCredDropdown() { toggleCredMultiDropdown(ccCredMulti); }
function toggleFwCredDropdown() { toggleCredMultiDropdown(fwCredMulti); }
function toggleFwApplyCredDropdown() { toggleCredMultiDropdown(fwApplyCredMulti); }

// 点击下拉外区域关闭（批量按钮 + 自定义命令弹窗 + 防火墙弹窗 共用）
document.addEventListener('click', function(e) {
  var dds = [
    document.getElementById('batchCredDropdown'),
    document.getElementById(ccCredMulti.ddId),
    document.getElementById(fwCredMulti.ddId),
    document.getElementById(fwApplyCredMulti.ddId),
    document.getElementById(orderCredMulti.ddId)
  ];
  dds.forEach(function(dd) {
    if (!dd || dd.style.display !== 'block') return;
    var wrap = dd.parentElement;
    if (!wrap) return;
    if (!wrap.contains(e.target)) dd.style.display = 'none';
  });
});

function showCredentialDialog() {
  if (window.AliyunClient && AliyunClient.pullProfilesFromCloud) {
    Promise.resolve(AliyunClient.pullProfilesFromCloud()).then(function() {
      renderCredentialProfiles();
    }).catch(function() { renderCredentialProfiles(); });
  } else {
    renderCredentialProfiles();
  }

  var akInput = document.getElementById('accessKeyId');
  var skInput = document.getElementById('accessKeySecret');
  var nameInput = document.getElementById('credProfileName');
  if (akInput) { akInput.value = ''; akInput.placeholder = '输入 AccessKey ID'; }
  if (skInput) skInput.value = '';
  if (nameInput) { nameInput.value = ''; }

  document.getElementById('credentialModal').style.display = 'flex';
}

function hideCredentialDialog() {
  document.getElementById('credentialModal').style.display = 'none';
}

async function saveCredentials() {
  var nameInput = document.getElementById('credProfileName');
  var name = (nameInput && nameInput.value || '').trim() || '默认';
  var ak = (document.getElementById('accessKeyId').value || '').trim();
  var sk = (document.getElementById('accessKeySecret').value || '').trim();

  // 没填 AK/SK 但填了名字 → 视为「切换到现有凭证」
  if (!ak && !sk) {
    var profiles = AliyunClient.listProfiles();
    var matched = profiles.find(function(p) { return p.name === name; });
    if (matched) {
      await useCredentialProfile(name);
      hideCredentialDialog();
      return;
    }
    alert('请填写完整的 AccessKey ID 和 Secret；或者填入一个已存在的凭证名称来切换。');
    return;
  }
  if (!ak || !sk) { alert('请填写完整的 AccessKey ID 和 Secret'); return; }

  try {
    await AliyunClient.saveProfile({
      name: name,
      ak_id: ak,
      ak_secret: sk,
      setActive: true
    });
  } catch (e) {
    alert('保存失败：' + e.message);
    return;
  }

  state.hasCredentials = true;
  updateCredentialBar();
  hideCredentialDialog();
  document.getElementById('accessKeyId').value = '';
  document.getElementById('accessKeySecret').value = '';
  if (nameInput) nameInput.value = '';

  log('✅ 凭证「' + name + '」已保存并切换为当前凭证', 'success');

  // 🔍 自动检测 BSS 权限
  try {
    log('🔍 正在检测 AK 的 BSS 权限...', 'info');
    var permCheck = await AliyunClient.checkBssPermission();
    if (permCheck.ok && permCheck.hasBssAccess) {
      log('✅ AliyunBSSFullAccess 权限正常，退订功能可用', 'success');
    } else {
      log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
      log('⚠️ 未检测到 AliyunBSSFullAccess 权限！', 'warn');
      log('   ' + (permCheck.error || '权限不足'), 'warn');
      log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
      var ramUrl = 'https://ram.console.aliyun.com/users/';
      var opened = window.open(ramUrl, '_blank');
      log('👉 已自动打开 RAM 控制台，请为当前子账号添加 AliyunBSSFullAccess 权限：', 'info');
      log('   操作步骤：找到对应 RAM 用户 → 添加权限 → 搜索 AliyunBSSFullAccess → 勾选确定', 'info');
      if (!opened) {
        log('⚠️ 浏览器阻止了弹窗，请手动打开：' + ramUrl, 'warn');
      }
    }
  } catch (e) {
    log('⚠️ 权限检测失败: ' + e.message, 'warn');
  }

  // 刷新所有地域
  await refreshAllRegions();
}

async function useCredentialProfile(name) {
  try {
    await AliyunClient.useProfile(name);
    state.hasCredentials = true;
    updateCredentialBar();
    renderCredentialProfiles();
    log('🔁 已切换凭证到「' + name + '」', 'info');
    await refreshAllRegions();
  } catch (e) {
    alert('切换失败：' + e.message);
  }
}

async function deleteCredentialProfile(name) {
  if (!confirm('确定删除凭证「' + name + '」？删除后无法恢复。')) return;
  try {
    await AliyunClient.deleteProfile(name);
    var profiles = AliyunClient.listProfiles();
    if (!profiles.length) {
      state.hasCredentials = false;
    }
    updateCredentialBar();
    renderCredentialProfiles();
    log('🗑️ 已删除凭证「' + name + '」', 'warn');
  } catch (e) {
    alert('删除失败：' + e.message);
  }
}

function updateCredentialBar() {
  var bar = document.getElementById('credStatus');
  if (!bar) return;
  if (state.hasCredentials) {
    var info = AliyunClient.getCredentialsInfo();
    var active = AliyunClient.getActiveProfile();
    var nameLabel = active ? '「' + active.name + '」' : '';
    var akHint = info.accessKeyId ? (' · ' + info.accessKeyId.substring(0, 6) + '...') : '';
    var count = info.profileCount ? ' · 共 ' + info.profileCount + ' 个' : '';
    bar.innerHTML = '🟢 ' + currentUser.user + nameLabel + akHint + count;
    bar.style.color = '#52c41a';
  } else {
    bar.innerHTML = '🔴 未配置凭证';
    bar.style.color = '#ff4d4f';
  }
}

// ====== 退出登录 ======
function logout() {
  AliyunClient.clearCredentials();
  if (window.CloudStore) CloudStore.clearCache();
  try { sessionStorage.removeItem('wb_logged_in_v2'); } catch(e) {}
  try { sessionStorage.removeItem('wb_logged_in'); } catch(e) {}
  try { localStorage.removeItem('wb_logged_in_v2'); } catch(e) {}
  window.location.replace('login.html');
}

// ====== 地域概览 ======
async function refreshAllRegions() {
  if (!state.hasCredentials) {
    log('⚠️ 请先设置凭证', 'warn');
    return;
  }

  try {
    log('🌍 正在加载地域概览...', 'info');
    var regionIds = activeRegionIds();
    var results = await Promise.all(regionIds.map(function(rid) {
      return AliyunClient.listInstances(rid, { pageSize: 1 }).then(function(r) {
        return { regionId: rid, name: REGION_INFO[rid], totalCount: r.TotalCount || 0, error: null };
      }).catch(function(err) {
        return { regionId: rid, name: REGION_INFO[rid], totalCount: 0, error: err.message };
      });
    }));

    results.forEach(function(r) {
      state.regionData[r.regionId] = { name: r.name, totalCount: r.totalCount, error: r.error, instances: [] };
    });

    renderRegionCards();
    log('✅ 地域概览加载完成', 'success');
  } catch (err) {
    log('❌ 加载地域概览失败: ' + err.message, 'error');
  }
}

function renderRegionCards() {
  var container = document.getElementById('regionCards');
  var regionIds = activeRegionIds();

  container.innerHTML = regionIds.map(function(rid) {
    var rd = state.regionData[rid] || { name: REGION_INFO[rid], totalCount: 0, error: null };
    var isSelected = state.selectedRegions.has(rid);
    var cardClass = isSelected ? 'region-card selected' : 'region-card';

    if (rd.error) {
      return '<div class="' + cardClass + '" onclick="toggleRegion(\'' + rid + '\')">' +
        '<div class="region-check"></div>' +
        '<div class="region-name">' + rd.name + '</div>' +
        '<div class="region-error">⚠ ' + (rd.error || '').substring(0, 30) + '</div>' +
        '</div>';
    }
    return '<div class="' + cardClass + '" onclick="toggleRegion(\'' + rid + '\')">' +
      '<div class="region-check"></div>' +
      '<div class="region-name">' + rd.name + '</div>' +
      '<div class="region-count">共 <strong>' + rd.totalCount + '</strong> 台</div>' +
      '</div>';
  }).join('');

  document.getElementById('regionSummary').style.display = 'block';
  document.getElementById('selectedRegionCount').textContent = state.selectedRegions.size;
  updateSelectAllBtn();
  updateBatchUnsubBtn();
}

function toggleRegion(regionId) {
  if (!state.regionData[regionId]) return;

  if (state.selectedRegions.has(regionId)) {
    state.selectedRegions.delete(regionId);
    var toRemove = [];
    for (var _i = 0, _entries = state.selectedInstances.entries();;) {
      var _n = _entries.next(); if (_n.done) break;
      var _kv = _n.value;
      if (_kv[1].regionId === regionId) toRemove.push(_kv[0]);
    }
    toRemove.forEach(function(id) { state.selectedInstances.delete(id); });
  } else {
    state.selectedRegions.add(regionId);
  }
  renderRegionCards();

  if (state.selectedRegions.size > 0) {
    loadAllSelectedRegionInstances();
  } else {
    state.selectedInstances.clear();
    renderInstances();
    updateSelectedList();
  }
}

function selectAllRegions() {
  activeRegionIds().forEach(function(rid) {
    if (state.regionData[rid] && !state.regionData[rid].error) {
      state.selectedRegions.add(rid);
    }
  });
  renderRegionCards();
  loadAllSelectedRegionInstances();
}

function deselectAllRegions() {
  state.selectedRegions.clear();
  state.selectedInstances.clear();
  renderRegionCards();
  renderInstances();
  updateSelectedList();
}

function updateSelectAllBtn() {
  var btn = document.getElementById('regionSelectAllBtn');
  var total = activeRegionIds().length;
  if (state.selectedRegions.size === total) {
    btn.textContent = '取消全选';
    btn.onclick = deselectAllRegions;
  } else {
    btn.textContent = '全选地域';
    btn.onclick = selectAllRegions;
  }
}

// ====== 实例加载 ======
async function loadAllSelectedRegionInstances() {
  if (state.selectedRegions.size === 0) return;

  log('🔄 加载实例...', 'info');
  var regionIds = Array.from(state.selectedRegions);

  var results = await Promise.all(regionIds.map(async function(rid) {
    try {
      var allInsts = [];
      var pageNum = 1;
      var totalCount = 0;
      do {
        var data = await AliyunClient.listInstances(rid, { pageSize: 100, pageNumber: pageNum });
        var insts = (data && data.Instances) || [];
        allInsts = allInsts.concat(insts);
        totalCount = data.TotalCount || allInsts.length;
        pageNum++;
      } while (allInsts.length < totalCount);
      state.regionData[rid].instances = allInsts;
      state.regionData[rid].totalCount = totalCount;
      log('  ' + REGION_INFO[rid] + ': ' + allInsts.length + ' 台', 'info');
    } catch (err) {
      log('  ' + REGION_INFO[rid] + ': 加载失败 - ' + err.message, 'error');
      if (!state.regionData[rid].instances) state.regionData[rid].instances = [];
    }
  }));

  renderInstances();
  log('✅ 实例加载完成', 'success');
  loadAllRegionTemplatesSilent();
}

async function loadAllRegionTemplatesSilent() {
  var regionIds = activeRegionIds();
  try {
    var results = await Promise.all(regionIds.map(function(rid) {
      return AliyunClient.listFirewallTemplates(rid).then(function(data) {
        return { regionId: rid, success: true, templates: data.FirewallTemplates || [] };
      }).catch(function(err) {
        return { regionId: rid, success: false, templates: [], error: err.message };
      });
    }));

    var nameMap = {};
    results.forEach(function(r) {
      if (!r.success) return;
      r.templates.forEach(function(t) {
        if (!nameMap[t.Name]) nameMap[t.Name] = { name: t.Name, description: t.Description, regionTemplates: {}, rulesByRegion: {} };
        nameMap[t.Name].regionTemplates[r.regionId] = t.FirewallTemplateId;
        // 顺手记下规则：其它账号缺同名模板时用这份规则自动创建（DescribeFirewallTemplates 会带回 FirewallTemplateRules）
        nameMap[t.Name].rulesByRegion[r.regionId] = t.FirewallTemplateRules || [];
      });
    });
    state.allTemplates = Object.values(nameMap);
    updateStep2TemplateName();
  } catch (err) { /* 静默 */ }
}

function renderInstances() {
  var container = document.getElementById('instanceList');
  var allInstances = [];

  var _sids = Array.from(state.selectedRegions);
  for (var i = 0; i < _sids.length; i++) {
    var rid = _sids[i];
    var rd = state.regionData[rid];
    if (!rd || !rd.instances) continue;
    for (var j = 0; j < rd.instances.length; j++) {
      var inst = rd.instances[j];
      allInstances.push({
        InstanceId: inst.InstanceId,
        InstanceName: inst.InstanceName,
        Status: inst.Status,
        BusinessStatus: inst.BusinessStatus,
        PublicIpAddress: inst.PublicIpAddress,
        InnerIpAddress: inst.InnerIpAddress,
        ResourceSpec: inst.ResourceSpec,
        _regionId: rid,
        _regionName: REGION_INFO[rid]
      });
    }
  }

  if (state.selectedRegions.size === 0) {
    container.innerHTML = '<div class="empty-state">请在「地域概览」中选择地域以加载实例</div>';
    document.getElementById('instanceCount').textContent = '先选择地域';
    return;
  }

  if (allInstances.length === 0) {
    container.innerHTML = '<div class="empty-state">所选地域暂无实例</div>';
    document.getElementById('instanceCount').textContent = '共 0 台';
    return;
  }

  document.getElementById('instanceCount').textContent = '共 ' + allInstances.length + ' 台（' + state.selectedRegions.size + ' 个地域）';

  container.innerHTML = allInstances.map(function(inst) {
    var isChecked = state.selectedInstances.has(inst.InstanceId);
    var status = inst.Status || 'Unknown';
    var statusClass = 'other', statusText = status;
    if (status === 'Running') { statusClass = 'running'; statusText = '运行中'; }
    else if (status === 'Stopped') { statusClass = 'stopped'; statusText = '已停止'; }
    else if (status === 'Pending') statusText = '准备中';
    else if (status === 'Starting') statusText = '启动中';
    else if (status === 'Stopping') statusText = '停止中';

    var bizStatus = inst.BusinessStatus === 'Expired' ? 'expired' : '';
    var expClass = bizStatus || statusClass;

    return '<div class="instance-item" onclick="toggleInstance(\'' + inst.InstanceId + '\',\'' + inst._regionId + '\',\'' + inst._regionName + '\', this)" data-id="' + inst.InstanceId + '">' +
      '<input type="checkbox" ' + (isChecked ? 'checked' : '') + ' id="cb-' + inst.InstanceId + '" onclick="event.stopPropagation(); toggleInstanceCheck(\'' + inst.InstanceId + '\',\'' + inst._regionId + '\',\'' + inst._regionName + '\')" />' +
      '<div class="instance-info">' +
        '<div class="instance-name"><span class="instance-tag">' + inst._regionName + '</span> ' + escapeHtml(inst.InstanceName || inst.InstanceId) + '</div>' +
        '<div class="instance-meta">' + (inst.PublicIpAddress || inst.InnerIpAddress || '无IP') + ' · ' + (inst.ResourceSpec ? inst.ResourceSpec.Cpu + '核' + inst.ResourceSpec.Memory + 'G' : '') +
          '<span class="status-badge ' + expClass + '">' + (inst.BusinessStatus === 'Expired' ? '已过期' : statusText) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="instance-actions">' +
        '<button class="btn btn-xs btn-unsub" onclick="event.stopPropagation(); unsubscribeSingleInstance(\'' + inst._regionId + '\',\'' + inst.InstanceId + '\')" title="退订该实例（调用阿里云 DeleteInstance 释放，不可逆）">退订</button>' +
      '</div></div>';
  }).join('');

  // 实例列表渲染后同步"批量退订"按钮状态
  updateBatchUnsubBtn();
}

function escapeHtml(text) {
  var div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function toggleInstance(instanceId, regionId, regionName, rowEl) {
  var cb = rowEl.querySelector('input[type="checkbox"]');
  cb.checked = !cb.checked;
  toggleInstanceCheck(instanceId, regionId, regionName);
}

function toggleInstanceCheck(instanceId, regionId, regionName) {
  if (state.selectedInstances.has(instanceId)) {
    state.selectedInstances.delete(instanceId);
  } else {
    state.selectedInstances.set(instanceId, { regionId: regionId, name: regionName });
  }
  updateSelectedList();
}

function selectAllInstances() {
  var _sids = Array.from(state.selectedRegions);
  for (var i = 0; i < _sids.length; i++) {
    var rid = _sids[i];
    var rd = state.regionData[rid];
    if (!rd || !rd.instances) continue;
    for (var j = 0; j < rd.instances.length; j++) {
      state.selectedInstances.set(rd.instances[j].InstanceId, { regionId: rid, name: REGION_INFO[rid] });
    }
  }
  renderInstances();
  updateSelectedList();
}

function deselectAllInstances() {
  state.selectedInstances.clear();
  renderInstances();
  updateSelectedList();
}

function updateSelectedList() {
  var count = state.selectedInstances.size;
  document.getElementById('selectedCount').textContent = count + ' 台';
  var container = document.getElementById('selectedList');

  if (count === 0) {
    container.innerHTML = '<div class="empty-state">未选择实例</div>';
    return;
  }

  var items = [];
  for (var _i2 = 0, _entries2 = state.selectedInstances.entries();;) {
    var _n2 = _entries2.next(); if (_n2.done) break;
    var kv = _n2.value;
    var iid = kv[0], info = kv[1];
    var instName = iid.substring(0, 8) + '...';
    for (var ri = 0, _sids2 = Array.from(state.selectedRegions); ri < _sids2.length; ri++) {
      var rid2 = _sids2[ri];
      var rd2 = state.regionData[rid2];
      if (!rd2 || !rd2.instances) continue;
      var found = null;
      for (var k = 0; k < rd2.instances.length; k++) {
        if (rd2.instances[k].InstanceId === iid) { found = rd2.instances[k]; break; }
      }
      if (found) { instName = found.InstanceName || instName; break; }
    }
    items.push('<div class="selected-item"><span>' + instName + '<span class="region-tag">' + info.name + '</span></span>' +
      '<button class="remove-btn" onclick="removeSelected(\'' + iid + '\')" title="取消选择">✕</button></div>');
  }
  container.innerHTML = items.join('');
}

function removeSelected(instanceId) {
  state.selectedInstances.delete(instanceId);
  renderInstances();
  updateSelectedList();
}

function getSelectedByRegion() {
  var groups = {};
  for (var _i3 = 0, _entries3 = state.selectedInstances.entries();;) {
    var _n3 = _entries3.next(); if (_n3.done) break;
    var kv2 = _n3.value;
    var iid2 = kv2[0], info2 = kv2[1];
    if (!groups[info2.regionId]) groups[info2.regionId] = [];
    groups[info2.regionId].push(iid2);
  }
  return groups;
}

// ====== 标签页 ======
function switchTab(tabName) {
  var tabs = document.querySelectorAll('.tab');
  for (var i = 0; i < tabs.length; i++) tabs[i].classList.remove('active');
  var contents = document.querySelectorAll('.tab-content');
  for (var j = 0; j < contents.length; j++) contents[j].classList.remove('active');
  document.querySelector('.tab[data-tab="' + tabName + '"]').classList.add('active');
  document.getElementById('tab-' + tabName).classList.add('active');
  if (tabName === 'firewall') renderCredMultiFor(fwApplyCredMulti);  // 进入防火墙面板渲染凭证多选
  if (tabName === 'order') { renderCredMultiFor(orderCredMulti); updateOrderSummary(); }  // 进入批量下单面板渲染凭证多选并刷新汇总
  if (tabName === 'regionmgmt') renderRegionMgmtTable();  // 进入地区管理页重绘表格（页面加载时不渲染，避免空白）
  if (tabName === 'cancel') { renderCancelCredSelect(); }  // 进入退订面板时渲染「参与退订的凭证」（每个凭证行内含各自的地区选择）
}

// ====== 防火墙 ======

async function loadAllRegionTemplates() {
  var regionIds = activeRegionIds();
  log('🔄 正在从阿里云同步防火墙模板...', 'info');
  try {
    var results = await Promise.all(regionIds.map(function(rid) {
      return AliyunClient.listFirewallTemplates(rid).then(function(data) {
        return { regionId: rid, success: true, templates: data.FirewallTemplates || [] };
      }).catch(function(err) {
        return { regionId: rid, success: false, templates: [], error: err.message };
      });
    }));

    var nameMap = {};
    results.forEach(function(r) {
      if (!r.success) return;
      r.templates.forEach(function(t) {
        if (!nameMap[t.Name]) nameMap[t.Name] = { name: t.Name, description: t.Description, regionTemplates: {}, rulesByRegion: {} };
        nameMap[t.Name].regionTemplates[r.regionId] = t.FirewallTemplateId;
        // 顺手记下规则：其它账号缺同名模板时用这份规则自动创建（DescribeFirewallTemplates 会带回 FirewallTemplateRules）
        nameMap[t.Name].rulesByRegion[r.regionId] = t.FirewallTemplateRules || [];
      });
    });
    state.allTemplates = Object.values(nameMap);
    updateStep2TemplateName();
    renderCredMultiFor(fwApplyCredMulti);  // 同步渲染「应用到所有云主机」的凭证多选
    log('✅ 加载了 ' + state.allTemplates.length + ' 个模板（跨 ' + regionIds.length + ' 个地域）', 'success');
  } catch (err) {
    log('❌ 加载模板失败: ' + err.message, 'error');
  }
}

function updateStep2TemplateName() {
  var container = document.getElementById('fwRegionGrid');
  if (!container) return;

  var regionIds = activeRegionIds();

  if (state.allTemplates.length === 0) {
    container.innerHTML = '<p style="grid-column:1/-1; text-align:center; color:#999; padding:20px;">暂无模板，请先在步骤一中创建</p>';
    return;
  }

  container.innerHTML = regionIds.map(function(rid) {
    var regionName = REGION_INFO[rid];
    var color = REGION_COLORS[rid];
    var available = state.allTemplates.filter(function(t) { return t.regionTemplates[rid]; });

    // 没有可用模板时显示占位
    if (available.length === 0) {
      return '<div class="fw-region-item">' +
        '<div class="fw-region-label"><span class="region-dot" style="background:' + color + ';"></span>' + regionName + '</div>' +
        '<select class="select" disabled><option value="">暂无可用模板</option></select>' +
        '<div class="fw-region-hint" style="color:#e74c3c;">请先创建模板</div>' +
        '</div>';
    }

    // 构造选项，默认选中第一个
    var opts = available.map(function(t, idx) {
      return '<option value="' + t.name + '"' + (idx === 0 ? ' selected' : '') + '>' + t.name + '</option>';
    }).join('');

    // 如果用户之前选过别的模板，保留用户的选择
    var savedValue = state._fwRegionSelections && state._fwRegionSelections[rid];
    if (savedValue) {
      opts = opts.replace(/ selected/g, '');
      opts = opts.replace('value="' + savedValue + '"', 'value="' + savedValue + '" selected');
    }

    return '<div class="fw-region-item">' +
      '<div class="fw-region-label"><span class="region-dot" style="background:' + color + ';"></span>' + regionName + '</div>' +
      '<select class="select" data-region="' + rid + '" onchange="onFwRegionTemplateChange(\'' + rid + '\')">' +
        opts +
      '</select>' +
      '<div class="fw-region-hint">' + available.length + ' 个模板可用</div>' +
      '</div>';
  }).join('');
}

function onFwRegionTemplateChange(regionId) {
  var sel = document.querySelector('select[data-region="' + regionId + '"]');
  if (!sel) return;
  if (!state._fwRegionSelections) state._fwRegionSelections = {};
  state._fwRegionSelections[regionId] = sel.value || null;
}

async function batchApplyAllTemplates() {
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🛡️ 开始批量执行防火墙模板（目标账号缺模板 → 按锁定规则自动创建，不跳过）...', 'info');

  try {
    if (!state.allTemplates || state.allTemplates.length === 0) {
      log('❌ 暂无可用模板，请先点击「🔄 同步阿里云模板」', 'error');
      return;
    }

    var regionSelections = {};
    var regionIds = activeRegionIds();
    var anySelected = false;

    for (var i = 0; i < regionIds.length; i++) {
      var rid = regionIds[i];
      var sel = document.querySelector('select[data-region="' + rid + '"]');
      if (sel && sel.value) { regionSelections[rid] = sel.value; anySelected = true; }
    }

    if (!anySelected) {
      log('❌ 请至少为1个地域选择防火墙模板', 'error');
      return;
    }

    // 凭证多选：勾 N 个账号 → 逐账号 × 所选地域全部云主机
    renderCredMultiFor(fwApplyCredMulti);  // 确保按钮状态最新（首次进入面板未同步模板时也能看到当前凭证）
    var credList = credMultiGetSelected(fwApplyCredMulti);
    if (credList.length === 0) {
      log('❌ 请先在右上角「选择凭证」下拉勾选至少一个阿里云账号', 'error');
      return;
    }

    log('📋 已选择模板的地域：' + Object.keys(regionSelections).map(function(r) { return REGION_INFO[r]; }).join('、'), 'info');
    log('👥 凭证（' + credList.length + ' 个，逐账号串行执行）：' + credList.join('、'), 'info');

    // 🔒 锁定所选模板的「名称+描述+规则」：切换凭证后某账号没有同名模板时，用这份规则自动创建，不再跳过
    //    规则来源：点击「同步阿里云模板」时缓存的 FirewallTemplateRules（DescribeFirewallTemplates 自带）
    var lockedSpecs = captureLockedFwSpecs(regionSelections);
    var lockedNames = Object.keys(lockedSpecs);
    if (lockedNames.length === 0) {
      log('⚠️ 没能读到所选模板的规则 —— 若目标账号缺模板将无法自动创建。请先用「有该模板的账号」点一次「🔄 同步阿里云模板」再执行', 'warn');
    } else {
      lockedNames.forEach(function(nm) {
        log('🔒 已锁定模板「' + nm + '」的规则（' + lockedSpecs[nm].rules.length + ' 条）：' +
          lockedSpecs[nm].rules.map(function(r) { return (r.RuleProtocol || '?') + ' ' + (r.Port || '?'); }).join('、'), 'info');
      });
      log('✅ 目标账号缺模板时，将按上述规则自动创建后再应用（不会再跳过）', 'success');
    }

    var btn = document.getElementById('fwApplyBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 应用中...'; }

    // 多账号串行执行（单例客户端签名实时读 active 凭证，并行会密钥错配）
    var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
    var grand = { ok: 0, fail: 0, tplCreated: 0 };
    for (var ci = 0; ci < credList.length; ci++) {
      var pname = credList[ci];
      log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
      log('▶ [凭证 ' + (ci + 1) + '/' + credList.length + ' ' + pname + '] 开始应用防火墙模板（缺模板自动创建）…', 'warn');
      try {
        AliyunClient.useProfile(pname);
        var st = await runFwApplyForProfile(pname, regionSelections, regionIds, lockedSpecs);
        grand.ok += st.ok;
        grand.fail += st.fail;
        grand.tplCreated += (st.tplCreated || 0);
      } catch (e) {
        log('❌ [凭证 ' + pname + '] 执行异常: ' + (e && e.message || e), 'error');
      }
    }

    // 切回原 active 凭证
    if (originalActive) AliyunClient.useProfile(originalActive);
    renderCredMultiFor(fwApplyCredMulti);

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('🏆 防火墙模板批量执行全部完成（' + credList.length + ' 个凭证）: 自动创建模板 ' + grand.tplCreated + ' 个, 成功 ' + grand.ok + ' 批, 失败 ' + grand.fail + ' 批', grand.fail === 0 ? 'success' : 'warn');
    if (btn) { btn.disabled = false; btn.textContent = '🚀 应用到所有云主机（缺模板自动创建）'; }
  } catch (err) {
    log('❌ 严重错误: ' + err.message, 'error');
    console.error(err);
  }
}

// 单凭证：模板「有则复用、缺则按锁定规则自动创建」→ 加载全部实例 → 3 遍应用（10台/批）
async function runFwApplyForProfile(pname, regionSelections, regionIds, lockedSpecs) {
  var selectedRegionIds = regionIds.filter(function(r) { return regionSelections[r]; });
  lockedSpecs = lockedSpecs || {};

  // 🔄 模板ID是账号级的：切换凭证后必须用当前账号重新同步模板，否则拿别的账号的
  //    TemplateId 去应用会报 "The specified parameter FirewallTemplateId value is not valid"
  //    tplMap[regionId][模板名] = { id, description, rules }
  var tplMap = {};
  await Promise.all(selectedRegionIds.map(async function(rid) {
    try {
      var lst = await AliyunClient.listFirewallTemplates(rid);
      var m = {};
      ((lst && lst.FirewallTemplates) || []).forEach(function(t) {
        m[t.Name] = { id: t.FirewallTemplateId, description: t.Description || '', rules: (t.FirewallTemplateRules || []).map(fwRuleLite) };
      });
      tplMap[rid] = m;
    } catch (e) {
      tplMap[rid] = {};
      log('⚠️ [' + REGION_INFO[rid] + '] 同步模板失败: ' + (e.message || e), 'warn');
    }
  }));

  // ✅ 缺模板 → 自动创建（不再跳过）。规则优先用「锁定规则」，其次用本账号/其它账号已采到的规则。
  var tplCreated = 0;
  for (var ei = 0; ei < selectedRegionIds.length; ei++) {
    var erid = selectedRegionIds[ei];
    var want = regionSelections[erid];
    if (!want) continue;
    if (!tplMap[erid]) tplMap[erid] = {};
    var mine = tplMap[erid][want];

    // 1) 本账号已有 → 直接复用，并把它的规则采集进 lockedSpecs，供后续缺模板的账号复制
    if (mine && mine.id) {
      var needSpec = !lockedSpecs[want] || !lockedSpecs[want].rules || lockedSpecs[want].rules.length === 0;
      if (needSpec) {
        var gotRules = (mine.rules && mine.rules.length) ? mine.rules : fwRulesAcrossRegions(tplMap, want);
        if (gotRules && gotRules.length) {
          lockedSpecs[want] = { description: mine.description || '', rules: gotRules };
          log('  📌 [凭证 ' + pname + '] 采集到模板「' + want + '」规则 ' + gotRules.length + ' 条，供缺模板的账号复用', 'info');
        }
      }
      continue;
    }

    // 2) 缺模板 → 自动创建（这一步就是原来「跳过该地域」的位置）
    var spec = lockedSpecs[want];
    if (!spec || !spec.rules || spec.rules.length === 0) {
      log('❌ [凭证 ' + pname + '] [' + REGION_INFO[erid] + '] 无模板「' + want + '」且没有可复制的规则 → 无法自动创建。请先用「有该模板的账号」点一次「🔄 同步阿里云模板」后重试', 'error');
      continue;
    }
    try {
      var cr = await AliyunClient.createFirewallTemplate(erid, want, spec.description || '', spec.rules);
      var nid = cr && cr.FirewallTemplateId;
      if (nid) {
        tplMap[erid][want] = { id: nid, description: spec.description || '', rules: spec.rules };
        tplCreated++;
        log('  🆕 [凭证 ' + pname + '] [' + REGION_INFO[erid] + '] 该账号无模板「' + want + '」→ 已按锁定规则自动创建（' +
          spec.rules.length + ' 条）：' + spec.rules.map(function(r) { return (r.RuleProtocol || '?') + ' ' + (r.Port || '?'); }).join('、') + ' → ' + nid, 'success');
      } else {
        log('❌ [凭证 ' + pname + '] [' + REGION_INFO[erid] + '] 创建模板「' + want + '」未返回模板ID', 'error');
      }
    } catch (ce) {
      log('❌ [凭证 ' + pname + '] [' + REGION_INFO[erid] + '] 自动创建模板「' + want + '」失败: ' + (ce && ce.message || ce), 'error');
    }
    await new Promise(function(r) { setTimeout(r, 200); });
  }

  // 加载所有地域的全部实例（带翻页，不限 100 台上限）
  log('🔄 [凭证 ' + pname + '] 加载全部实例...', 'info');
  await Promise.all(selectedRegionIds.map(async function(rid2) {
    try {
      var allInsts = [];
      var pageNum = 1;
      var pageSize = 100;
      while (true) {
        var data = await AliyunClient.listInstances(rid2, { pageSize: pageSize, pageNumber: pageNum });
        var insts = data.Instances || [];
        allInsts = allInsts.concat(insts);
        var total = data.TotalCount || 0;
        if (pageNum * pageSize >= total || insts.length === 0) break;
        pageNum++;
      }
      if (!state.regionData[rid2]) state.regionData[rid2] = { name: REGION_INFO[rid2], totalCount: 0, error: null, instances: [] };
      state.regionData[rid2].instances = allInsts;
      state.regionData[rid2].totalCount = allInsts.length;
    } catch(err) {
      if (!state.regionData[rid2]) state.regionData[rid2] = { name: REGION_INFO[rid2], totalCount: 0, error: null, instances: [] };
      state.regionData[rid2].instances = [];
      log('⚠️ [' + REGION_INFO[rid2] + '] 加载实例失败: ' + err.message, 'warn');
    }
  }));

  var totalSuccess = 0, totalFail = 0;
  var ROUNDS = 3;            // 总共执行 3 遍
  var ROUND_DELAY_MS = 2000; // 每遍之间间隔 2 秒

  // 地域之间并行执行，每个地域内部按 10 台分批（阿里云 ApplyFirewallTemplate 单次上限 10 个 InstanceId）
  for (var round = 1; round <= ROUNDS; round++) {
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('🛡️ [凭证 ' + pname + '] 第 ' + round + '/' + ROUNDS + ' 遍应用防火墙模板...', 'info');

    await Promise.all(selectedRegionIds.map(async function(rid3) {
      var templateName = regionSelections[rid3];
      if (!templateName) return;

      // 用当前凭证的模板映射按名取ID（跨账号旧ID无效，必须用刚同步/刚自动创建的 tplMap）
      var td = tplMap[rid3] ? tplMap[rid3][templateName] : null;
      var templateId = td && td.id;
      if (!templateId) { log('⚠️ [' + REGION_INFO[rid3] + '] 无模板「' + templateName + '」（自动创建也失败），跳过', 'warn'); return; }

      var rd = state.regionData[rid3];
      var instanceIds = (rd && rd.instances || []).map(function(inst) { return inst.InstanceId; });

      if (instanceIds.length === 0) { log('⚠️ [' + REGION_INFO[rid3] + '] 无实例，跳过', 'warn'); return; }

      var BATCH_SIZE = 10;     // 阿里云 ApplyFirewallTemplate 单次最多 10 个 InstanceId
      var BATCH_DELAY = 300;   // 批间间隔 ms
      var batchCount = Math.ceil(instanceIds.length / BATCH_SIZE);
      log('🛡️ [' + REGION_INFO[rid3] + '] ' + instanceIds.length + ' 台分 ' + batchCount + ' 批执行（每批最多10台）', 'info');

      for (var b = 0; b < instanceIds.length; b += BATCH_SIZE) {
        var batch = instanceIds.slice(b, b + BATCH_SIZE);
        var batchNum = Math.floor(b / BATCH_SIZE) + 1;
        try {
          var result = await AliyunClient.applyFirewallTemplate(rid3, templateId, batch);
          totalSuccess++;
          log('  ✅ [' + REGION_INFO[rid3] + '] 第' + batchNum + '/' + batchCount + '批 (' + batch.length + '台): TaskId=' + (result.TaskId || 'OK'), 'success');
        } catch (err) {
          totalFail++;
          log('  ❌ [' + REGION_INFO[rid3] + '] 第' + batchNum + '/' + batchCount + '批 (' + batch.length + '台): ' + (err.message || err), 'error');
        }
        // 批间停顿避免限流
        if (b + BATCH_SIZE < instanceIds.length) {
          await new Promise(function(r) { setTimeout(r, BATCH_DELAY); });
        }
      }
    }));

    // 每遍之间停顿 2 秒（最后一遍后不需要）
    if (round < ROUNDS) {
      log('⏱️ 第 ' + round + ' 遍完成，等待 2 秒后继续...', 'info');
      await new Promise(function(r) { setTimeout(r, ROUND_DELAY_MS); });
    }
  }

  log('🏁 [凭证 ' + pname + '] 完成: 自动创建模板 ' + tplCreated + ' 个, 应用成功 ' + totalSuccess + ' 批, 失败 ' + totalFail + ' 批', totalFail === 0 ? 'success' : 'warn');
  return { ok: totalSuccess, fail: totalFail, tplCreated: tplCreated };
}

// 规则精简：只保留创建模板需要的字段（DescribeFirewallTemplates 与创建接口的字段名一致）
function fwRuleLite(r) {
  return {
    RuleProtocol: r.RuleProtocol || '',
    Port: r.Port || '',
    SourceCidrIp: r.SourceCidrIp || '0.0.0.0/0',
    Remark: r.Remark || ''
  };
}

// 从「已同步的模板列表」里取出所选模板的规则，作为跨账号自动创建的依据。
// 返回 { 模板名: { description, rules: [...] } }
// 规则查找优先用「同地域」那份；同地域没有就回退用同名模板在其它地域的规则
// （同名模板的定义本来就一致，只是每个地域各存一份，跨地域回退能显著提高锁定成功率）
function captureLockedFwSpecs(regionSelections) {
  var specs = {};
  var tpls = state.allTemplates || [];
  Object.keys(regionSelections).forEach(function(rid) {
    var want = regionSelections[rid];
    if (!want || specs[want]) return;   // 同名模板规则一致，取一次即可
    for (var i = 0; i < tpls.length; i++) {
      var t = tpls[i];
      if (t.name !== want) continue;
      var rb = t.rulesByRegion || {};
      var rules = (rb[rid] && rb[rid].length ? rb[rid] : fwFirstNonEmptyRules(rb)).map(fwRuleLite);
      if (rules.length > 0) { specs[want] = { description: t.description || '', rules: rules }; break; }
    }
  });
  return specs;
}

// 从 { regionId: rules[] } 里取第一份非空规则
function fwFirstNonEmptyRules(rb) {
  var keys = Object.keys(rb || {});
  for (var i = 0; i < keys.length; i++) {
    if (rb[keys[i]] && rb[keys[i]].length) return rb[keys[i]];
  }
  return [];
}

// 从当前凭证的 tplMap({regionId:{name:{id,rules}}}) 里，跨地域找同名模板的规则
function fwRulesAcrossRegions(tplMap, name) {
  var rids = Object.keys(tplMap || {});
  for (var i = 0; i < rids.length; i++) {
    var m = tplMap[rids[i]] || {};
    if (m[name] && m[name].rules && m[name].rules.length) return m[name].rules;
  }
  return null;
}

// ====== 命令助手 ======

async function loadAllRegionCommands() {
  var regionIds = activeRegionIds();
  log('🔄 正在从阿里云同步命令列表...', 'info');
  try {
    var results = await Promise.all(regionIds.map(function(rid) {
      return AliyunClient.listCommands(rid).then(function(data) {
        state.regionCommands[rid] = (data.Commands || []).map(function(c) {
          return { commandId: c.CommandId, name: c.Name || c.CommandId, type: c.Type || 'RunShellScript', description: c.Description || '' };
        });
        return { regionId: rid, success: true, totalCount: data.TotalCount || 0 };
      }).catch(function(err) {
        state.regionCommands[rid] = [];
        return { regionId: rid, success: false, error: err.message };
      });
    }));

    updateCmdRegionGrid();
    updateCmdBatchTemplateSelect();
    var totalCmds = 0;
    for (var i = 0; i < results.length; i++) { totalCmds += (results[i].totalCount || 0); }
    log('✅ 加载了 ' + totalCmds + ' 条命令（跨 ' + regionIds.length + ' 个地域）', 'success');
  } catch (err) {
    log('❌ 加载命令失败: ' + err.message, 'error');
  }
}

function updateCmdBatchTemplateSelect() {
  var sel = document.getElementById('cmdBatchTemplateSelect');
  var hint = document.getElementById('cmdBatchTemplateHint');
  if (!sel) return;

  // 收集所有地域都存在的命令模板（按 commandId 去重）
  var regionIds = activeRegionIds();
  var commandMap = {};
  regionIds.forEach(function(rid) {
    var cmds = state.regionCommands[rid] || [];
    cmds.forEach(function(c) {
      if (!commandMap[c.commandId]) {
        commandMap[c.commandId] = { commandId: c.commandId, name: c.name, type: c.type, regionCount: 0 };
      }
      commandMap[c.commandId].regionCount++;
    });
  });

  var allCommands = Object.values(commandMap).sort(function(a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });

  if (allCommands.length === 0) {
    sel.innerHTML = '<option value="">暂无命令，请先同步</option>';
    sel.disabled = true;
    if (hint) hint.textContent = '同步后此处会列出所有可用命令模板';
    return;
  }

  var html = '<option value="">选择模板一键应用到全部地域</option>';
  allCommands.forEach(function(c) {
    html += '<option value="' + c.commandId + '">' + c.name + ' (' + (c.type || 'Shell') + ') — ' + c.regionCount + ' 个地域可用</option>';
  });
  sel.innerHTML = html;
  sel.disabled = false;
  if (hint) hint.textContent = '一键应用到9个地域（已有选择的地域会被覆盖；想跳过请选“不执行”）';
}

function applyBatchCommandTemplate() {
  var sel = document.getElementById('cmdBatchTemplateSelect');
  if (!sel) return;
  var commandId = sel.value;
  if (!commandId) return;

  var regionIds = activeRegionIds();
  var applied = 0, skipped = 0;
  regionIds.forEach(function(rid) {
    var regionSel = document.querySelector('#cmdRegionGrid select[data-region="' + rid + '"]');
    if (!regionSel) return;
    var cmds = state.regionCommands[rid] || [];
    var hasCmd = cmds.some(function(c) { return c.commandId === commandId; });
    if (hasCmd) {
      regionSel.value = commandId;
      onCmdRegionChange(rid);
      applied++;
    } else {
      skipped++;
    }
  });

  log('📋 批量选择模板「' + (sel.options[sel.selectedIndex].text || commandId) + '」：已应用 ' + applied + ' 个地域' + (skipped > 0 ? '，' + skipped + ' 个地域无该模板已跳过' : ''), 'info');
}

function updateCmdRegionGrid() {
  var container = document.getElementById('cmdRegionGrid');
  if (!container) return;
  var regionIds = activeRegionIds();

  container.innerHTML = regionIds.map(function(rid) {
    var regionName = REGION_INFO[rid];
    var color = REGION_COLORS[rid];
    var commands = state.regionCommands[rid] || [];

    var selectHtml;
    if (commands.length === 0) {
      selectHtml = '<select class="select" data-region="' + rid + '" disabled><option value="">暂无命令</option></select>';
    } else {
      // 默认第一项为“不执行”，允许用户显式跳过该地域
      var opts = '<option value="__SKIP__">— 不执行 —</option>';
      opts += commands.map(function(c, i) {
        return '<option value="' + c.commandId + '"' + (i === 0 ? ' selected' : '') + '>' + c.name + ' (' + (c.type || 'Shell') + ')' + '</option>';
      }).join('');
      selectHtml = '<select class="select" data-region="' + rid + '" onchange="onCmdRegionChange(\'' + rid + '\')">' + opts + '</select>';
    }

    var isSkip = false;
    if (state._cmdRegionSelections && state._cmdRegionSelections[rid] && commands.length > 0) {
      var saved = state._cmdRegionSelections[rid];
      selectHtml = selectHtml.replace('value="' + saved + '"', 'value="' + saved + '" selected');
      isSkip = (saved === '__SKIP__');
    }

    return '<div class="fw-region-item' + (isSkip ? ' skip-region' : '') + '">' +
      '<div class="fw-region-label"><span class="region-dot" style="background:' + color + ';"></span>' + regionName + '</div>' +
      selectHtml +
      (commands.length > 0 ? '<div class="fw-region-hint">' + commands.length + ' 条命令可用 · 选“不执行”可跳过</div>' : '<div class="fw-region-hint" style="color:#e74c3c;">暂无命令</div>') +
      '</div>';
  }).join('');
}

function onCmdRegionChange(regionId) {
  var sel = document.querySelector('#cmdRegionGrid select[data-region="' + regionId + '"]');
  if (!sel) return;
  if (!state._cmdRegionSelections) state._cmdRegionSelections = {};
  state._cmdRegionSelections[regionId] = sel.value || null;

  // 视觉提示：选“不执行”时降低该卡片透明度
  var item = sel.closest('.fw-region-item');
  if (item) {
    item.classList.toggle('skip-region', sel.value === '__SKIP__');
  }
}

// 解析「排除实例」文本框 → 返回 Set（批量命令执行时跳过这些实例）
function getCmdExcludeIds() {
  var ta = document.getElementById('cmdExcludeIds');
  var set = new Set();
  if (!ta || !ta.value) return set;
  var raw = ta.value.split(/[\s,;，；]+/);
  for (var i = 0; i < raw.length; i++) {
    var id = (raw[i] || '').trim();
    if (id) set.add(id);
  }
  return set;
}

// 实时更新「排除实例」识别数量，并把当前内容写入 localStorage 草稿（执行后/刷新后仍在）
function updateCmdExcludeCount() {
  var el = document.getElementById('cmdExcludeCount');
  saveCmdExcludeDraft();
  if (el) el.textContent = '已识别 ' + getCmdExcludeIds().size + ' 个';
}

// 把「排除实例」文本框内容存到 localStorage（执行后自动保留，下次打开页面仍在）
function saveCmdExcludeDraft() {
  try {
    var ta = document.getElementById('cmdExcludeIds');
    if (ta) localStorage.setItem('swas_cmd_exclude_draft', ta.value || '');
  } catch (e) { /* localStorage 不可用时静默忽略 */ }
}

// 页面加载时恢复上一次保存的「排除实例」内容
function loadCmdExcludeDraft() {
  try {
    var saved = localStorage.getItem('swas_cmd_exclude_draft');
    var ta = document.getElementById('cmdExcludeIds');
    if (ta && saved !== null) ta.value = saved;
  } catch (e) { /* 忽略 */ }
  updateCmdExcludeCount();
}

async function batchExecuteAllCommands() {
  saveCmdExcludeDraft(); // 执行时先把「排除实例」内容落盘，确保刷新后仍在
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('💻 开始批量执行命令...（每批最多 100 台，超出自动分批）', 'info');

  try {
    if (!state.regionCommands || Object.keys(state.regionCommands).length === 0) {
      log('❌ 暂无可用命令，请先点击「🔄 同步阿里云命令」', 'error');
      return;
    }

    var regionIds = activeRegionIds();
    var regionSelections = {};

    for (var i = 0; i < regionIds.length; i++) {
      var rid = regionIds[i];
      var commands = state.regionCommands[rid] || [];
      var sel = document.querySelector('#cmdRegionGrid select[data-region="' + rid + '"]');
      if (commands.length > 0 && sel && sel.value && sel.value !== '__SKIP__') { regionSelections[rid] = sel.value; }
    }

    if (Object.keys(regionSelections).length === 0) {
      log('❌ 没有选中任何要执行的地域（全部被设为“不执行”或未同步命令）', 'error');
      return;
    }

    // 排除实例：这些 ID 在批量命令执行时会被跳过
    var excludeSet = getCmdExcludeIds();
    if (excludeSet.size > 0) {
      log('🚫 排除实例已设置 ' + excludeSet.size + ' 个，这些实例将跳过批量命令', 'warn');
    }

    // 全选地域 + 完整加载实例（自动翻页）
    state.selectedRegions.clear();
    for (var j = 0; j < regionIds.length; j++) { state.selectedRegions.add(regionIds[j]); }
    renderRegionCards();

    if (!state.regionData) state.regionData = {};

    log('🔄 加载全部实例（含翻页）...', 'info');
    await Promise.all(regionIds.map(function(rid2) {
      return (async function() {
        if (!state.regionData[rid2]) state.regionData[rid2] = { name: REGION_INFO[rid2], totalCount: 0, error: null, instances: [] };
        try {
          var first = await AliyunClient.listInstances(rid2, { pageSize: 100 });
          var all = (first.Instances || []).slice();
          var total = first.TotalCount || all.length;
          var pages = Math.ceil(total / 100);
          if (pages > 1) {
            // 多页：按顺序拉取剩余页（避免触发并发 QPS 限流）
            for (var p = 2; p <= pages; p++) {
              var d2 = await AliyunClient.listInstances(rid2, { pageSize: 100, pageNumber: p });
              all = all.concat(d2.Instances || []);
              // 页间间隔，避免翻页 QPS 限流
              if (p < pages) await new Promise(function(r) { setTimeout(r, 200); });
            }
          }
          state.regionData[rid2].instances = all;
          state.regionData[rid2].totalCount = total;
        } catch (err) {
          state.regionData[rid2].instances = [];
          log('⚠️ 加载 [' + REGION_INFO[rid2] + '] 实例失败: ' + (err.message || err), 'warn');
        }
      })();
    }));
    renderInstances();

    // 📊 统计待执行（扣除被排除的实例）
    var grandTotal = 0;
    var summaryLines = [];
    var selRids = Object.keys(regionSelections);
    for (var gi = 0; gi < selRids.length; gi++) {
      var gRid = selRids[gi];
      var insts = ((state.regionData[gRid] || {}).instances || []);
      var total = insts.length;
      var execN = insts.filter(function(inst) { return !excludeSet.has(inst.InstanceId); }).length;
      var exN = total - execN;
      grandTotal += execN;
      if (exN > 0) summaryLines.push('  🚫 ' + REGION_INFO[gRid] + ': 排除 ' + exN + ' 台');
      if (execN > 0) summaryLines.push('  ✅ ' + REGION_INFO[gRid] + ': 执行 ' + execN + ' 台');
    }
    log('📊 待执行: ' + grandTotal + ' 台', 'info');
    summaryLines.forEach(function(l) { log(l, 'info'); });

    if (grandTotal === 0) {
      log('⚠️ 没有可执行的实例' + (excludeSet.size > 0 ? '（可能全部被「排除实例」过滤了）' : ''), 'warn');
      return;
    }

    var ROUNDS = 1;            // 只执行 1 遍（2026-11-07 用户要求，原为 3 遍）
    var ROUND_DELAY_MS = 2000;
    var BATCH_SIZE = 100;      // 阿里云 InvokeCommand 硬上限：单次 ≤100 台
    var BATCH_DELAY = 400;     // 批间间隔 ms（每批之间的串行等待，避免触发 QPS 限流）

    var totalSuccess = 0, totalFail = 0;

    for (var round = 1; round <= ROUNDS; round++) {
      log('🔄 第 ' + round + '/' + ROUNDS + ' 遍开始执行命令...', 'info');
      var roundSuccess = 0, roundFail = 0;

      // 地域之间并行；每个地域内部按 100 台分批循环
      await Promise.all(selRids.map(async function(rid3) {
        var cmdId = regionSelections[rid3];
        var rd = state.regionData[rid3];
        var instances = (rd && rd.instances) || [];
        if (instances.length === 0) { log('⚠️ [' + REGION_INFO[rid3] + '] 无实例，跳过', 'warn'); return; }

        var instanceIds = instances.map(function(inst) { return inst.InstanceId; })
          .filter(function(id) { return !excludeSet.has(id); });
        if (instanceIds.length === 0) {
          log('⚠️ [' + REGION_INFO[rid3] + '] 排除后无实例可执行，跳过', 'warn');
          return;
        }
        var regionSuccess = 0, regionFail = 0;
        var batchCount = Math.ceil(instanceIds.length / BATCH_SIZE);
        if (batchCount > 1) {
          log('🔄 [第' + round + '遍][' + REGION_INFO[rid3] + '] ' + instanceIds.length + ' 台 → 自动分 ' + batchCount + ' 批（每批最多 ' + BATCH_SIZE + ' 台）', 'info');
        }

        // 每个地域内部：按 100 台顺序循环（保证 QPS 安全）
        for (var bi = 0; bi < instanceIds.length; bi += BATCH_SIZE) {
          var batchIdx = Math.floor(bi / BATCH_SIZE) + 1;
          var slice = instanceIds.slice(bi, bi + BATCH_SIZE);
          if (batchCount > 1) {
            log('   📦 [第' + round + '遍][' + REGION_INFO[rid3] + '] 第 ' + batchIdx + '/' + batchCount + ' 批：' + slice.length + ' 台…', 'info');
          }
          try {
            var result = await AliyunClient.invokeCommand(rid3, cmdId, slice);
            regionSuccess += slice.length;
            var lastInvoke = result && (result.InvokeId || result.InvokeId === '' ? result.InvokeId : '');
            if (batchCount > 1) {
              log('   ✅ [第' + round + '遍][' + REGION_INFO[rid3] + '] 第 ' + batchIdx + ' 批完成 → InvokeId=' + (lastInvoke || 'OK'), 'success');
            } else {
              log('✅ [第' + round + '遍][' + REGION_INFO[rid3] + '] ' + slice.length + ' 台 → InvokeId=' + (lastInvoke || 'OK'), 'success');
            }
          } catch (err) {
            regionFail += slice.length;
            log('   ❌ [第' + round + '遍][' + REGION_INFO[rid3] + '] 第 ' + batchIdx + ' 批 (' + slice.length + ' 台) 失败: ' + (err.message || err), 'error');
          }
          // 批间间隔（最后一批不等待）
          if (bi + BATCH_SIZE < instanceIds.length) await new Promise(function(r) { setTimeout(r, BATCH_DELAY); });
        }

        roundSuccess += regionSuccess;
        roundFail += regionFail;
      }));

      totalSuccess += roundSuccess;
      totalFail += roundFail;
      log('🏁 第 ' + round + '/' + ROUNDS + ' 遍完成：成功 ' + roundSuccess + ' 台，失败 ' + roundFail + ' 台', roundFail === 0 ? 'success' : 'warn');

      if (round < ROUNDS) {
        log('⏳ 等待 2 秒后继续下一遍...', 'info');
        await new Promise(function(r) { setTimeout(r, ROUND_DELAY_MS); });
      }
    }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('🏁 批量执行完成（共 ' + ROUNDS + ' 遍）: 成功 ' + totalSuccess + ' 台, 失败 ' + totalFail + ' 台', totalFail === 0 ? 'success' : 'warn');
    log('💡 提示：执行结果可在阿里云控制台「服务器运维 → 命令助手 → 执行历史」查看每台机器的输出', 'info');
  } catch (err) {
    log('❌ 严重错误: ' + err.message, 'error');
    console.error(err);
  }
}

// ====== 定时退订 ======
function initScheduleTimePicker() {
  var hourSel = document.getElementById('scheduleHour');
  var minuteSel = document.getElementById('scheduleMinute');
  if (!hourSel || !minuteSel) return;
  // 定时时间仅允许 23:35–23:59
  var optH = document.createElement('option');
  optH.value = '23';
  optH.textContent = '23';
  hourSel.appendChild(optH);
  for (var m = 35; m <= 59; m++) {
    var opt2 = document.createElement('option');
    opt2.value = String(m).padStart(2, '0');
    opt2.textContent = String(m).padStart(2, '0');
    minuteSel.appendChild(opt2);
  }
}

// ====== 退订凭证勾选区（多凭证定时/立即退订共用） ======
// 设计要点：
//  -勾选项以「凭证名」为标识持久化到 user_data.schedule_ak_ids（字符串数组），
//    与 scheduled_refund.py 的匹配逻辑一致（那边同时兼容 profile.id 与 profile.name）。
//  - 绝不在任何日志里输出明文 SK，只用脱敏 AK 提示。
//  - 未勾选任何凭证时一律「拒绝并提示」，绝不静默扩大退订范围（退订不可逆）。

// 当前勾选的凭证名数组（页面内状态；保存时写入云端）
var _cancelCredSelected = [];

/** 读取当前勾选的凭证名（去重、剔除空值） */
function getCancelCredSelection() {
  return (_cancelCredSelected || []).filter(function (n) { return !!n; });
}

/**
 * 渲染凭证勾选列表。
 * @param {Array<string>} [preselect] 需要预先勾选的凭证名；不传则回显云端已保存的 schedule_ak_ids
 */
function renderCancelCredSelect(preselect) {
  var listEl = document.getElementById('cancelCredList');
  if (!listEl) return;
  var profiles = [];
  try {
    profiles = (window.AliyunClient && AliyunClient.listProfiles) ? (AliyunClient.listProfiles() || []) : [];
  } catch (e) {
    profiles = [];
  }

  if (!profiles.length) {
    listEl.innerHTML = '<div style="color:#c0392b; font-size:12px; padding:6px;">'
      + '⚠️ 尚未保存任何阿里云凭证。请先点右上角「凭证」按钮添加 AK/SK，再回来勾选。</div>';
    _cancelCredSelected = [];
    updateCancelCredCount();
    return;
  }

  var names = profiles.map(function (p) { return p.name; });

  // 未显式传入preselect 时，尝试回显云端已保存的选择
  if (!preselect) {
    preselect = [];
    try {
      var d = (window.CloudStore && currentUser && currentUser.user)
        ? CloudStore.getUserDataSync(currentUser.user) : null;
      var saved = d && d.schedule_ak_ids;
      if (Array.isArray(saved)) {
        preselect = saved.filter(function (n) { return names.indexOf(n) >= 0; });
      }
    } catch (e) { /* 云端未就绪则退化为空选 */ }
    // 老数据无 schedule_ak_ids：默认勾上「当前凭证」，保持旧行为最接近
    if (!preselect.length) {
      var ap = null;
      try { ap = AliyunClient.getActiveProfile(); } catch (e2) {}
      preselect = ap && names.indexOf(ap.name) >= 0 ? [ap.name] : [names[0]];
    }
  }

  _cancelCredSelected = (preselect || []).filter(function (n) { return names.indexOf(n) >= 0; });

  // 地区选择已移除（v116）：退订范围 = 勾选凭证 × 全部启用地区。
  // 「排除实例」文本框在 executeCancel 时读取，用于跳过特定实例。
  var _activeRids = activeRegionIds();

  if (!_activeRids.length) {
    listEl.innerHTML = '<div style="color:#c0392b; font-size:12px; padding:6px;">⚠️ 当前没有启用中的地区，请先到「⚙️ 地区管理」启用至少 1 个地区，否则无法选择退订地区。</div>';
    updateCancelCredCount();
    return;
  }

  var html = '';
  for (var i = 0; i < profiles.length; i++) {
    var p = profiles[i];
    var checked = _cancelCredSelected.indexOf(p.name) >= 0;
    var hint = p.ak_id_hint || '';
    var label = escHtml(p.name) + (hint ? ' · <span style="color:#888">' + escHtml(hint) + '</span>' : '');
    html += '<div class="cred-row" data-name="' + escAttr(p.name) + '" style="border-bottom:1px dashed #eef0f2; padding:4px 0;">'
      + '<label class="cred-multi-item' + (checked ? ' checked' : '') + '" data-name="' + escAttr(p.name) + '" '
      +   'style="display:flex; align-items:center; gap:6px; padding:2px 4px; cursor:pointer; font-size:13px;">'
      +   '<input type="checkbox" data-credname="' + escAttr(p.name) + '"' + (checked ? ' checked' : '') + '>'
      +   '<span class="cred-multi-name">' + label + '</span></label>'
      + '</div>';
  }
  listEl.innerHTML = html;

  // 凭证 checkbox 绑定
  Array.prototype.forEach.call(listEl.querySelectorAll('input[type=checkbox][data-credname]'), function (cb) {
    cb.addEventListener('change', function () { onCancelCredToggle(cb); });
  });
  // 点凭证名区域 toggle 凭证勾选
  Array.prototype.forEach.call(listEl.querySelectorAll('.cred-multi-item'), function (item) {
    item.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target.tagName === 'INPUT') return;
      var cb = item.querySelector('input[type=checkbox][data-credname]');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
    });
  });
  updateCancelCredCount();
}

/** 单个勾选变化 */
function onCancelCredToggle(cb) {
  var name = cb.getAttribute('data-credname');
  if (!name) return;
  if (!_cancelCredSelected) _cancelCredSelected = [];
  if (cb.checked) {
    if (_cancelCredSelected.indexOf(name) < 0) _cancelCredSelected.push(name);
  } else {
    _cancelCredSelected = _cancelCredSelected.filter(function (n) { return n !== name; });
  }
  // 手动改单个勾选时，取消「全选/全不选」的选中态，避免状态互相矛盾
  var allBox = document.getElementById('cancelCredSelectAll');
  var noneBox = document.getElementById('cancelCredSelectNone');
  if (allBox) allBox.checked = false;
  if (noneBox) noneBox.checked = false;
  var item = cb.closest ? cb.closest('.cred-multi-item') : null;
  if (item) item.classList.toggle('checked', cb.checked);
  updateCancelCredCount();
}

/** 全选 */
function toggleCancelCredAll(checked) {
  var listEl = document.getElementById('cancelCredList');
  if (!listEl) return;
  if (checked) {
    var boxes = listEl.querySelectorAll('input[type=checkbox][data-credname]');
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].checked = true;
      var nm = boxes[i].getAttribute('data-credname');
      if (nm && _cancelCredSelected.indexOf(nm) < 0) _cancelCredSelected.push(nm);
      var it = boxes[i].closest ? boxes[i].closest('.cred-multi-item') : null;
      if (it) it.classList.add('checked');
    }
  } else {
    _cancelCredSelected = [];
    Array.prototype.forEach.call(listEl.querySelectorAll('.cred-multi-item'), function (it) {
      it.classList.remove('checked');
    });
    Array.prototype.forEach.call(listEl.querySelectorAll('input[type=checkbox]'), function (cb) {
      cb.checked = false;
    });
  }
  var noneBox = document.getElementById('cancelCredSelectNone');
  if (noneBox) noneBox.checked = false;
  updateCancelCredCount();
}

/** 全不选 */
function toggleCancelCredNone() {
  toggleCancelCredAll(false);
  var allBox = document.getElementById('cancelCredSelectAll');
  if (allBox) allBox.checked = false;
  var noneBox = document.getElementById('cancelCredSelectNone');
  if (noneBox) noneBox.checked = true;
}

/** 更新「已选 N 个」文案 */
function updateCancelCredCount() {
  var el = document.getElementById('cancelCredCount');
  if (!el) return;
  var n = getCancelCredSelection().length;
  el.textContent = n === 0 ? '⚠️ 已选 0 个（不勾选无法保存/退订）' : '已选 ' + n + ' 个凭证';
  el.style.color = n === 0 ? '#c0392b' : '#16a34a';
}

/** 解析「排除实例」文本框 → 去重后的实例ID数组（支持每行一个，或逗号/空格/分号分隔） */
function getCancelExcludeIds() {
  var el = document.getElementById('cancelExcludeIds');
  if (!el) return [];
  var raw = (el.value || '').trim();
  if (!raw) return [];
  var parts = raw.split(/[\s,;，；]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
  var seen = {}, out = [];
  for (var i = 0; i < parts.length; i++) {
    if (!seen[parts[i]]) { seen[parts[i]] = true; out.push(parts[i]); }
  }
  return out;
}

/** 把排除实例数组转成 { id: true } 查找表（O(1) 跳过） */
function toExcludeMap(ids) {
  var m = {};
  if (Array.isArray(ids)) { for (var i = 0; i < ids.length; i++) m[ids[i]] = true; }
  return m;
}

/** 把「定时退订·排除实例」文本框内容存到 localStorage（输入即存，刷新/重开页面仍在） */
function saveCancelExcludeDraft() {
  try {
    var ta = document.getElementById('cancelExcludeIds');
    if (ta) localStorage.setItem('swas_cancel_exclude_draft', ta.value || '');
  } catch (e) { /* localStorage 不可用时静默忽略 */ }
}

/** 页面加载时恢复定时退订「排除实例」上一次输入的内容 */
function loadCancelExcludeDraft() {
  try {
    var saved = localStorage.getItem('swas_cancel_exclude_draft');
    var ta = document.getElementById('cancelExcludeIds');
    if (ta && saved !== null) ta.value = saved;
  } catch (e) { /* 忽略 */ }
  updateCancelExcludeCount();
}

/** 更新「排除实例」文本框的计数（同时落盘草稿） */
function updateCancelExcludeCount() {
  saveCancelExcludeDraft();
  var el = document.getElementById('cancelExcludeCount');
  if (!el) return;
  var n = getCancelExcludeIds().length;
  // 可见反馈：让用户确认输入已被自动保存，避免误以为丢了
  el.textContent = n > 0 ? ('已识别 ' + n + ' 个 · ✅ 已自动保存') : '已识别 0 个';
  el.style.color = n > 0 ? '#c0392b' : '#888';
}

/** 多重兜底：键盘输入 / 粘贴 / 失焦 / 离开页面，任何方式都落盘草稿 */
function bindCancelExcludeDraft() {
  try {
    var ta = document.getElementById('cancelExcludeIds');
    if (!ta) return;
    var save = function () { try { saveCancelExcludeDraft(); } catch (e) {} };
    ['input', 'change', 'blur'].forEach(function (evt) { ta.addEventListener(evt, save); });
    ta.addEventListener('paste', function () { setTimeout(save, 0); });
    window.addEventListener('beforeunload', save);
  } catch (e) { /* 忽略 */ }
}

// 地区选择已移除（v116）：每个勾选凭证的退订范围 = 全部启用地区
function getCredRegionIds(name) {
  return activeRegionIds();
}


/**
 * 校验：当前必须至少有 1 个启用地区，否则无法退订。
 * ⚠️ 安全边界：地区选择已移除（v116），退订范围 = 勾选凭证 × 全部启用地区；
 * 若没有启用地区则拒绝执行（避免空范围退化为不可预期行为）。
 */
function requireCancelCredRegions() {
  if (activeRegionIds().length === 0) {
    log('❌ 当前没有启用中的地区，无法退订。请先到「⚙️ 地区管理」启用至少 1 个地区。', 'error');
    alert('当前没有启用中的地区，请先到「⚙️ 地区管理」启用至少 1 个地区，否则无法退订。');
    return false;
  }
  return true;
}

/** 某凭证退订地区的展示文案（用于定时任务卡片） */
function describeCredRegions(data, credName) {
  var map = data && data.schedule_cred_regions;
  var arr = (map && Array.isArray(map[credName])) ? map[credName] : null;
  if (arr && arr.length) return arr.map(function (r) { return REGION_INFO[r] || r; }).join('、');
  var legacy = data && data.schedule_region_ids;
  if (Array.isArray(legacy) && legacy.length) return legacy.map(function (r) { return REGION_INFO[r] || r; }).join('、');
  return '全部启用地区';
}

/** 全局退订地区的展示文案（仅用于老数据：未配置 schedule_ak_ids 时的兜底展示） */
function describeCancelRegionSelection(data) {
  var saved = data && data.schedule_region_ids;
  if (Array.isArray(saved) && saved.length) return saved.map(function (r) { return REGION_INFO[r] || r; }).join('、');
  return '全部启用地区';
}

/**
 * 读取某凭证在定时任务里应执行的地区 id 列表（执行用，与云端 build_cred_regions 同语义）：
 *   1) schedule_cred_regions[name] 存在（即使为空数组，也视为「显式指定」）→ 取其∩已启用；空=该凭证跳过
 *   2) 否则回退 schedule_region_ids（v114 老数据全局地区）∩ 已启用
 *   3) 否则（完全没有地区配置）回退全部启用地区（老数据旧行为）
 */
function getScheduledCredRegionIds(data, credName) {
  var active = activeRegionIds();
  var map = data && data.schedule_cred_regions;
  if (map && Object.prototype.hasOwnProperty.call(map, credName)) {
    var arr = Array.isArray(map[credName]) ? map[credName] : [];
    return arr.filter(function (r) { return active.indexOf(r) >= 0; });
  }
  var legacy = data && data.schedule_region_ids;
  if (Array.isArray(legacy) && legacy.length) {
    return legacy.filter(function (r) { return active.indexOf(r) >= 0; });
  }
  return active.slice();
}

/**
 * 校验至少勾选了一个凭证。
 *
 * ⚠️ 本函数是**安全边界**，不只是体验校验，请勿为了「体验优化」放宽它：
 * 云端 scheduled_refund.py 把 schedule_ak_ids 为空/缺失视为「未配置勾选」→会退**全部**档案。
 * 若这里放行空选并写入 schedule_ak_ids: []，就会立刻打开「空选 → 退全部账号」的口子。
 * 修改前请先确认云端 build_credentials() 的空值语义。
 *
 * @returns {boolean} 是否通过
 */
function requireCancelCredSelection() {
  if (getCancelCredSelection().length === 0) {
    log('❌ 请先在「参与退订的凭证」中至少勾选 1 个凭证。未勾选时不会执行任何退订（避免误退其他账号）', 'error');
    alert('请先勾选至少 1 个参与退订的凭证。\n\n未勾选任何凭证时，为避免误退其他账号，退订不会执行。');
    return false;
  }
  return true;
}

/**
 * 取出勾选的凭证对象列表（用于前端立即退订 / 补跑）。
 * 若未勾选，则返回null 表示「未指定」，由调用方决定是否走主凭证。
 */
function getCancelCredProfiles() {
  var sel = getCancelCredSelection();
  if (!sel.length) return null;
  var profiles = [];
  try {
    profiles = (window.AliyunClient && AliyunClient.listProfiles) ? (AliyunClient.listProfiles() || []) : [];
  } catch (e) {
    profiles = [];
  }
  return profiles.filter(function (p) { return sel.indexOf(p.name) >= 0; });
}

/** 勾选凭证名列表的展示文案（用于定时任务卡片） */
function describeCancelCredSelection(data) {
  var saved = data && data.schedule_ak_ids;
  if (Array.isArray(saved) && saved.length) return saved.join('、');
  return '全部凭证（未配置勾选）';
}

function toggleCancelMode() {
  var mode = document.querySelector('input[name="cancelMode"]:checked').value;
  document.getElementById('scheduledTimeGroup').style.display = mode === 'scheduled' ? 'block' : 'none';
  // 凭证勾选区两种模式都要用（立即退订同样只退勾选的凭证），故始终显示；地区选择挂在每个凭证行内
  var credGroup = document.getElementById('cancelCredGroup');
  if (credGroup) credGroup.style.display = 'block';
  // 首次切入时渲染凭证列表（延后一帧，确保 DOM 可见）
  var listEl = document.getElementById('cancelCredList');
  if (listEl && (listEl.innerHTML.indexOf('凭证加载中') >= 0 || !listEl.querySelector('.cred-row'))) {
    setTimeout(function () { renderCancelCredSelect(); }, 0);
  }
  var btn = document.getElementById('cancelBtn');
  if (btn) {
    btn.textContent = mode === 'scheduled' ? '⏰ 保存定时任务' : '🗑️ 立即退订';
  }
  checkConfirm();
}

function checkConfirm() {
  var radio = document.querySelector('input[name="cancelMode"]:checked');
  var mode = radio ? radio.value : 'immediate';
  var btn = document.getElementById('cancelBtn');
  if (!btn) return;
  if (mode === 'scheduled') {
    var hEl = document.getElementById('scheduleHour');
    var mEl = document.getElementById('scheduleMinute');
    btn.disabled = !(hEl && mEl && hEl.value !== '' && mEl.value !== '');
  } else {
    btn.disabled = false;
  }
}

async function executeCancel() {
  var radio = document.querySelector('input[name="cancelMode"]:checked');
  var mode = radio ? radio.value : 'immediate';

  if (mode === 'scheduled') {
    // 定时退订：保存到云端 + 设置前端定时器
    var hEl = document.getElementById('scheduleHour');
    var mEl = document.getElementById('scheduleMinute');
    var hourStr = hEl ? hEl.value : '';
    var minuteStr = mEl ? mEl.value : '';
    
    if (!hourStr || hourStr === '' || !minuteStr || minuteStr === '') {
      alert('请选择执行时间');
      return;
    }

    log('⏰ 正在保存定时退订任务...', 'info');

    var hourNum = parseInt(hourStr, 10);
    var minuteNum = parseInt(minuteStr, 10);

    // 定时退订时间仅允许 23:35–23:59
    if (!(hourNum === 23 && minuteNum >= 35 && minuteNum <= 59)) {
      alert('定时退订时间只能设置在 23:35 到 23:59 之间');
      return;
    }

    // 【必选】参与退订的凭证：未勾选任何凭证 → 拒绝保存（绝不静默退掉全部账号）
    if (!requireCancelCredSelection()) return;
    var selNames = getCancelCredSelection();

    // 【必选】每个勾选凭证都必须至少选 1 个地区（每凭证独立，v115）
    if (!requireCancelCredRegions()) return;

    // 组装每凭证地区 + 并集（并集写入 schedule_region_ids 供旧读法兼容）
    var credRegionsPayload = {};
    var _unionSet = {};
    for (var _si = 0; _si < selNames.length; _si++) {
      var _sn = selNames[_si];
      var _rids = getCredRegionIds(_sn);
      if (!_rids.length) {
        log('❌ 凭证「' + _sn + '」没有可用的退订地区（可能被地区管理禁用），请重新选择', 'error');
        alert('凭证「' + _sn + '」没有可用的退订地区，请重新选择后再保存。');
        return;
      }
      credRegionsPayload[_sn] = _rids.slice();
      for (var _rj = 0; _rj < _rids.length; _rj++) _unionSet[_rids[_rj]] = true;
    }
    var selRegionIds = Object.keys(_unionSet);

    // 【关键】定时退订由 Supabase 云端定时(pg_cron)执行，与电脑/浏览器开关无关。
    // 必须保证云端配置完整：时间 + 开关 + AK/SK + 勾选凭证都要落地到 Supabase，否则云端到点无凭证可退。
    if (!(window.AliyunClient && AliyunClient.hasCredentials && AliyunClient.hasCredentials())) {
      log('❌ 请先在「设置凭证」里填写并保存 AccessKey，否则云端到点无凭证可退订', 'error');
      alert('请先设置并保存阿里云 AccessKey 凭证，再保存定时任务');
      return;
    }
    var ak = AliyunClient.getAccessKeyId();
    var sk = AliyunClient.getAccessKeySecret();

    try {
      if (window.CloudStore && currentUser && currentUser.user) {
        // 原子写入：时间 + 开关 + 凭证 + 勾选范围，确保云端配置完整（GitHub Actions 每10分钟读取并执行）
        await CloudStore.updateUserData(currentUser.user, {
          schedule_hour: hourNum,
          schedule_minute: minuteNum,
          schedule_enabled: true,
          ak_id: ak,
          ak_secret: sk,
          schedule_ak_ids: selNames,
          schedule_cred_regions: credRegionsPayload,
          schedule_region_ids: selRegionIds,
          schedule_exclude_instance_ids: getCancelExcludeIds(),
        });
        // 回读云端确认已落库
        var saved = await CloudStore.getUserData(currentUser.user, true);
        var ok = saved && saved.schedule_enabled && saved.ak_id && saved.ak_secret;
        if (!ok) {
          log('⚠️ 云端未确认到完整配置（时间或凭证缺失），请检查网络后重新保存', 'warn');
        } else {
          // 回读勾选范围（老数据可能为空数组 → 以实际落库为准展示）
          var savedIds = (saved.schedule_ak_ids && saved.schedule_ak_ids.length) ? saved.schedule_ak_ids : selNames;
          var _perCredLines = [];
          for (var _ci = 0; _ci < savedIds.length; _ci++) {
            var _cn = savedIds[_ci];
            _perCredLines.push(_cn + '→' + describeCredRegions(saved, _cn));
          }
          log('✅ 配置已保存到云端：每晚 ' + hourStr + ':' + minuteStr + '（23:35–23:59 窗口）自动退订'
            + '【' + savedIds.length + ' 个凭证 × 全部启用地区】' + _perCredLines.join('；')
            + '（关电脑/关浏览器也会按时执行）', 'success');
          var _exN = (saved.schedule_exclude_instance_ids && saved.schedule_exclude_instance_ids.length) || 0;
          if (_exN > 0) {
            log('🚫 已保存「排除实例」' + _exN + ' 个（立即退订 + 云端三套定时执行器均已生效；保护名单读取失败时定时任务会拒绝退订而不是误退）', 'success');
          }
        }
      } else {
        log('⚠️ 未登录云端账号，配置仅本地生效；请登录后再保存，云端调度才会接管', 'warn');
      }

      renderScheduledTasks();
    } catch(e) {
      log('❌ 保存失败: ' + e.message, 'error');
    }
    return;
  }

  // 立即退订
  // 【必选】未勾选任何凭证 → 拒绝执行（避免误退未勾选账号）
  if (!requireCancelCredSelection()) return;
  // 【必选】每个勾选的凭证都必须至少选 1 个地区 → 拒绝执行（避免误退未选地区的凭证）
  if (!requireCancelCredRegions()) return;

  var credProfiles = getCancelCredProfiles() || [];
  if (!credProfiles.length) {
    log('❌ 勾选的凭证在凭证列表中不存在（可能已被删除），请重新勾选', 'error');
    alert('勾选的凭证已不存在，请重新勾选后再试。');
    return;
  }

  // 构建「凭证 → 地区」清单（用于确认框与日志）
  var planLines = [];
  var allRegionNames = [];
  for (var pi = 0; pi < credProfiles.length; pi++) {
    var pname = credProfiles[pi].name;
    var rids = getCredRegionIds(pname);
    var rnames = rids.map(function (r) { return REGION_INFO[r] || r; });
    allRegionNames = allRegionNames.concat(rnames);
    planLines.push('· ' + pname + ' → ' + (rnames.length ? rnames.join('、') : '（无地区，将跳过）'));
  }
  var credLabel = credProfiles.map(function (p) { return p.name; }).join('、');
  var regionSummary = allRegionNames.length ? ('涉及地区（并集）：' + allRegionNames.join('、')) : '（未选择任何地区）';

  // 「排除实例」列表：这些实例不执行退订
  var excludeIds = getCancelExcludeIds();
  var excludeMap = toExcludeMap(excludeIds);
  var excludeSummary = excludeIds.length ? ('\n\n🚫 排除实例（不执行退订）：' + excludeIds.length + ' 个') : '';

  if (!confirm('确认现在退订吗？\n\n⚠️ 将对以下 ' + credProfiles.length + ' 个凭证执行退订（真正退款，不可逆）：\n' + planLines.join('\n')
    + '\n\n' + regionSummary
    + '\n\n每个凭证退其全部启用地区内的云主机；未勾选的账号一律不动。'
    + excludeSummary)) return;

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
  log('🗑️ 开始【退订退款】—— 仅对勾选的 ' + credProfiles.length + ' 个凭证：' + credLabel, 'warn');
  log('⏳ 正在按凭证逐一查询实例列表...', 'warn');

  try {
    // 逐个勾选凭证退订：把主凭证逻辑抽成函数，对每个勾选凭证切换后执行一次
    var agg = { success: 0, skipped: 0, locked: 0, fail: 0 };
    for (var ci = 0; ci < credProfiles.length; ci++) {
      var prof = credProfiles[ci];
      var _credRegionIds = getCredRegionIds(prof.name);
      if (!_credRegionIds.length) {
        log('  ⏭️ 凭证「' + prof.name + '」未选择任何退订地区，跳过', 'warn');
        continue;
      }
      // 切换到该凭证（切换失败则跳过，绝不用错误凭证退订）
      try {
        await AliyunClient.useProfile(prof.name);
      } catch (e) {
        log('  ⚠️ 切换到凭证「' + prof.name + '」失败: ' + (e && e.message ? e.message : e) + '，跳过该凭证', 'warn');
        agg.fail++;
        continue;
      }
      var _credRegionNames = _credRegionIds.map(function (r) { return REGION_INFO[r] || r; }).join('、');
      log('──── 凭证「' + prof.name + '」────', 'warn');
      log('📍 退订地区（' + _credRegionIds.length + ' 个，全部启用地区）：' + _credRegionNames, 'warn');
      var one = await refundCurrentCredInstances(prof.name, excludeMap);
      agg.success += one.success; agg.skipped += one.skipped;
      agg.locked += one.locked; agg.fail += one.fail;
    }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
    log('🏁 退订（退款）完成: 成功 ' + agg.success + ' 台, 跳过 ' + agg.skipped + ' 台, 锁定 ' + agg.locked + ' 台, 失败 ' + agg.fail + ' 台',
      agg.fail === 0 ? 'success' : 'warn');
    if (agg.fail > 0 || agg.locked > 0) {
      log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
      log('⚠️ 有 ' + (agg.fail + agg.locked) + ' 台没能自动退订。可能原因：', 'warn');
      log('   • BSS API 仅支持【直销客户】，分销账号无法调用', 'warn');
      log('   • AK/SK 没勾选 AliyunBSSFullAccess 权限', 'warn');
      log('   • 该实例为活动订单/无剩余金额/已到退款期限', 'warn');
    }

    await refreshAllRegions();
    deselectAllRegions();
  } catch (err) {
    log('❌ 退订失败: ' + err.message, 'error');
    console.error(err);
  }
}

/**
 * 对「当前已生效的凭证」执行一次完整退订（列出全部启用地区实例 → 有界并发退订 → 复查）。
 * 供 executeCancel() 立即分支逐凭证调用。
 * @returns {Promise<{success:number, skipped:number, locked:number, fail:number}>}
 */
async function refundCurrentCredInstances(credName, excludeMap) {
  var totals = { success: 0, skipped: 0, locked: 0, fail: 0 };
  var excludedCount = 0;

  // 第1步：遍历【该凭证全部启用】的地域获取实例（getCredRegionIds 返回全部启用地区）
  var regionIds = credName ? getCredRegionIds(credName) : [];
  var allInstances = [];
  var byRegion = {};

  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    try {
      var pageData = await AliyunClient.listInstances(rid, { pageSize: 100 });
      var instances = pageData.Instances || [];
      var totalCount = pageData.TotalCount || 0;

      // 如果超过100条，翻页获取
      if (totalCount > 100) {
        var totalPages = Math.ceil(totalCount / 100);
        for (var p = 2; p <= totalPages; p++) {
          var nextPage = await AliyunClient.listInstances(rid, { pageNumber: p, pageSize: 100 });
          instances = instances.concat(nextPage.Instances || []);
        }
      }

      // ★修复(v119)：byRegion 必须只放【过滤后】的实例。
      // 原实现先 byRegion[rid]=instances(全量)，排除判断只 continue 掉 allInstances，
      // 而第2步退订传的是 byRegion → 被排除实例照样进入退订队列（历史误退根因）。
      byRegion[rid] = [];
      for (var j = 0; j < instances.length; j++) {
        var _iid = instances[j].InstanceId;
        if (excludeMap && excludeMap[_iid]) { excludedCount++; continue; } // 排除实例：不进退订队列
        byRegion[rid].push(instances[j]);                                  // ★只把非排除实例交给退订执行器
        allInstances.push({ regionId: rid, instanceId: _iid, name: instances[j].InstanceName, status: instances[j].Status });
      }
    } catch (err) {
      log('  ⚠️ [' + (REGION_INFO[rid] || rid) + '] 查询失败: ' + err.message, 'warn');
    }
  }

  if (excludedCount > 0) {
    log('🚫 凭证「' + credName + '」按「排除实例」列表跳过 ' + excludedCount + ' 台（不执行退订）', 'info');
  }

  if (allInstances.length === 0) {
    log(excludedCount > 0 ? '✅ 全部实例已在排除列表中，无需退订' : '✅ 未发现任何实例，无需退订', 'success');
    return totals;
  }

  log('📋 共发现 ' + allInstances.length + ' 台实例（已排除 ' + excludedCount + ' 台），分布在 ' + Object.keys(byRegion).length + ' 个地域', 'info');
  for (var _rid2 = 0, _rkeys = Object.keys(byRegion); _rid2 < _rkeys.length; _rid2++) {
    var _rk = _rkeys[_rid2];
    log('   • [' + (REGION_INFO[_rk] || _rk) + '] ' + byRegion[_rk].length + ' 台', 'info');
  }

  // 第2步：按地域并行退订（参考 scheduled-refund：全局有界并发 + 令牌桶限速，限流自动退避）
  var rt = await refundByRegionParallel(byRegion, { recordFailures: true, excludeMap: excludeMap });
  totals.success = rt.success; totals.skipped = rt.skipped;
  totals.locked = rt.locked; totals.fail = rt.fail;
  return totals;
}

/**
 * 探测哪个 ProductCode 对该实例可用（诊断工具）
 * 需要用户在控制台已经看到要退订的实例 ID
 */
async function probeProductCode() {
  var inputEl = document.getElementById('probeInstanceId');
  if (!inputEl) {
    log('❌ 找不到 #probeInstanceId 输入框', 'error');
    return;
  }
  var iid = (inputEl.value || '').trim();
  if (!iid) {
    log('⚠️ 请先输入要探测的实例 ID', 'warn');
    return;
  }
    log('🔬 正在探测实例 ' + iid + ' 的可用 ProductCode...', 'info');
  try {
    var resp = await AliyunClient.probeProductCode(iid);
    log('🔬 Edge Function 原始响应: ' + JSON.stringify(resp), 'info');
    if (!resp.success) {
      log('❌ 探测失败: ' + (resp.error || '未知错误'), 'error');
      return;
    }
    var trials = (resp.trials || []);
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('🔬 ProductCode 探测结果（按尝试顺序）:', 'info');
    for (var i = 0; i < trials.length; i++) {
      var t = trials[i];
      if (t.ok) {
        log('   ✅ "' + t.code + '" → 成功！使用此 code 即可退订', 'success');
      } else {
        var label = t.commodityError ? '⚠️ 商品不支持（试下一个）' : '❌ 不适用';
        log('   ' + label + ' "' + t.code + '" → ' + (t.error || '失败'), 'info');
      }
    }
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  } catch (err) {
    log('❌ 探测失败: ' + err.message, 'error');
  }
}

// ====== 非全额退订：搜索 + 批量退款 ======

function extractRefundAmount(data) {
  if (!data) return null;
  var d = data.Data || data;
  if (d.RefundAmount !== undefined && d.RefundAmount !== null && d.RefundAmount !== '') return Number(d.RefundAmount);
  if (d.ExpectedRefundAmount !== undefined && d.ExpectedRefundAmount !== null && d.ExpectedRefundAmount !== '') return Number(d.ExpectedRefundAmount);
  if (d.RefundFee !== undefined && d.RefundFee !== null && d.RefundFee !== '') return Number(d.RefundFee);
  if (d.refundAmount !== undefined && d.refundAmount !== null && d.refundAmount !== '') return Number(d.refundAmount);
  return null;
}

async function searchRefundableInstances() {
  if (!state.hasCredentials) { log('⚠️ 请先设置阿里云凭证', 'warn'); return; }

  var statusEl = document.getElementById('refundSearchStatus');
  var resultEl = document.getElementById('refundSearchResult');
  var btn = document.getElementById('searchRefundBtn');

  try {
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 搜索中...'; }
    if (statusEl) statusEl.textContent = '正在遍历所有地域查询实例...';
    if (resultEl) resultEl.style.display = 'none';
    state.refundItems = [];
    state.refundSelected.clear();

    // 1. 获取所有实例
    var regionIds = activeRegionIds();
    var allInstances = [];
    for (var i = 0; i < regionIds.length; i++) {
      var rid = regionIds[i];
      try {
        var pageData = await AliyunClient.listInstances(rid, { pageSize: 100 });
        var instances = pageData.Instances || [];
        var totalCount = pageData.TotalCount || 0;
        if (totalCount > 100) {
          var totalPages = Math.ceil(totalCount / 100);
          for (var p = 2; p <= totalPages; p++) {
            var nextPage = await AliyunClient.listInstances(rid, { pageNumber: p, pageSize: 100 });
            instances = instances.concat(nextPage.Instances || []);
          }
        }
        for (var j = 0; j < instances.length; j++) {
          allInstances.push({ regionId: rid, instance: instances[j] });
        }
      } catch (err) {
        log('  ⚠️ [' + (REGION_INFO[rid] || rid) + '] 查询失败: ' + err.message, 'warn');
      }
    }

    if (allInstances.length === 0) {
      if (statusEl) statusEl.textContent = '未找到任何实例。';
      return;
    }

    if (statusEl) statusEl.textContent = '已找到 ' + allInstances.length + ' 台实例，正在通过 BSS 询价探测可退订设备（直连 business.aliyuncs.com）...';

    // 2. 用 BSS InquiryPriceRefundInstance（ProductCode=ace_eweb）探测每个实例
    var items = [];
    for (var k = 0; k < allInstances.length; k++) {
      var item = allInstances[k];
      var inst = item.instance;
      var iid = inst.InstanceId;
      var regionName = REGION_INFO[item.regionId] || item.regionId;

      if (statusEl) statusEl.textContent = '探测中 ' + (k + 1) + '/' + allInstances.length + ' ...';

      var refundable = false;
      var probeError = null;
      var refundAmount = null;

      try {
        var probeResp = await AliyunClient.probeRefundable(iid);
        if (probeResp && probeResp.success) {
          var d = (probeResp.data && probeResp.data.Data) ? probeResp.data.Data : (probeResp.data || {});
          refundAmount = d.RefundAmount || d.ExpectedRefundAmount || d.RefundFee || null;
          refundable = true;
        } else {
          probeError = probeResp.message || probeResp.code || '未知错误';
        }
      } catch (err) {
        probeError = (err && (err.code || err.message)) || String(err);
      }

      items.push({
        regionId: item.regionId,
        regionName: regionName,
        instanceId: iid,
        instanceName: inst.InstanceName || iid,
        productName: '轻量应用服务器',
        creationTime: inst.CreationTime,
        expiredTime: inst.ExpiredTime,
        chargeType: inst.ChargeType,
        refundable: refundable,
        refundAmount: refundAmount,
        probeError: probeError
      });
    }

    state.refundItems = items;

    var refundableCount = items.filter(function(x) { return x.refundable; }).length;
    if (refundableCount === 0) {
      if (statusEl) statusEl.innerHTML = '未找到可通过 BSS 退订的实例。<br><small>请确认账号为直销客户且实例可非全额退订。</small>';
    } else {
      if (statusEl) statusEl.textContent = '找到 ' + refundableCount + ' 台可退订设备（共探测 ' + items.length + ' 台），已自动勾选，请核对后点击右下角「立即退订」。';
    }

    renderRefundList();
    if (resultEl) resultEl.style.display = 'block';
  } catch (err) {
    log('❌ 搜索失败: ' + err.message, 'error');
    if (statusEl) statusEl.textContent = '搜索失败：' + err.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔍 搜索非全额退订设备'; }
  }
}

function clearRefundSearch() {
  state.refundItems = [];
  state.refundSelected.clear();
  var statusEl = document.getElementById('refundSearchStatus');
  var resultEl = document.getElementById('refundSearchResult');
  var listEl = document.getElementById('refundList');
  var selectAllEl = document.getElementById('refundSelectAll');
  if (statusEl) statusEl.textContent = '';
  if (resultEl) resultEl.style.display = 'none';
  if (listEl) listEl.innerHTML = '';
  if (selectAllEl) selectAllEl.checked = false;
  updateRefundSelectedCount();
}

function renderRefundList() {
  var listEl = document.getElementById('refundList');
  var selectAllEl = document.getElementById('refundSelectAll');
  if (!listEl) return;

  if (state.refundItems.length === 0) {
    listEl.innerHTML = '<div class="refund-empty">暂无数据，点击上方按钮搜索</div>';
    if (selectAllEl) selectAllEl.checked = false;
    updateRefundSelectedCount();
    return;
  }

  var html = '';
  for (var i = 0; i < state.refundItems.length; i++) {
    var item = state.refundItems[i];
    var checked = state.refundSelected.has(item.instanceId) ? 'checked' : '';
    var timeRange = (item.creationTime || '') + ' 至 ' + (item.expiredTime || '');
    var statusHtml = '';
    if (item.refundable) {
      var amtStr = item.refundAmount !== null && item.refundAmount !== undefined
        ? '<span class="refund-amount">¥ ' + Number(item.refundAmount).toFixed(2) + '</span>'
        : '<span style="color:#16a34a;font-weight:600;font-size:13px;">✅ 可退订</span>';
      statusHtml = amtStr;
    } else if (item.probeError) {
      statusHtml = '<span style="color:#999;font-size:12px;">不可退订：' + escapeHtml(item.probeError) + '</span>';
    } else {
      statusHtml = '<span style="color:#999;font-size:12px;">未探测</span>';
    }

    html += '<div class="refund-item' + (item.refundable ? '' : ' refund-item-disabled') + '">' +
      '<input type="checkbox" ' + checked + ' onchange="toggleRefundSelect(\'' + item.instanceId + '\')" ' + (item.refundable ? '' : 'disabled') + ' />' +
      '<div class="refund-item-info">' +
        '<div class="refund-item-title">' + escapeHtml(item.productName) + ' · ' + escapeHtml(item.instanceName) + '</div>' +
        '<div class="refund-item-meta">' + escapeHtml(item.instanceId) + ' · ' + escapeHtml(item.regionName) + ' · ' + escapeHtml(timeRange) + '</div>' +
      '</div>' +
      '<div class="refund-item-amount">' + statusHtml + '</div>' +
    '</div>';
  }
  listEl.innerHTML = html;

  if (selectAllEl) selectAllEl.checked = state.refundSelected.size === state.refundItems.length && state.refundItems.length > 0;
  updateRefundSelectedCount();
}

function toggleRefundSelect(instanceId) {
  if (state.refundSelected.has(instanceId)) {
    state.refundSelected.delete(instanceId);
  } else {
    state.refundSelected.add(instanceId);
  }
  renderRefundList();
}

function toggleRefundSelectAll() {
  var selectAllEl = document.getElementById('refundSelectAll');
  if (!selectAllEl) return;
  if (selectAllEl.checked) {
    for (var i = 0; i < state.refundItems.length; i++) {
      state.refundSelected.add(state.refundItems[i].instanceId);
    }
  } else {
    state.refundSelected.clear();
  }
  renderRefundList();
}

function updateRefundSelectedCount() {
  var countEl = document.getElementById('refundSelectedCount');
  var btn = document.getElementById('refundNowBtn');
  var count = state.refundSelected.size;
  if (countEl) countEl.textContent = '已选 ' + count + ' 台';
  if (btn) btn.disabled = count === 0;
}

async function refundSelectedInstances() {
  if (state.refundSelected.size === 0) { log('⚠️ 请先勾选要退订的实例', 'warn'); return; }
  if (!state.hasCredentials) { log('⚠️ 请先设置阿里云凭证', 'warn'); return; }

  var selectedItems = [];
  for (var i = 0; i < state.refundItems.length; i++) {
    if (state.refundSelected.has(state.refundItems[i].instanceId)) {
      selectedItems.push(state.refundItems[i]);
    }
  }

  var totalAmount = selectedItems.reduce(function(sum, item) { return sum + (Number(item.refundAmount) || 0); }, 0);
  var confirmMsg = '确定要退订 ' + selectedItems.length + ' 台实例吗？\n\n' +
    '• 调用阿里云 BSS RefundInstance 真正退款（直连 business.aliyuncs.com）\n' +
    '• 预计退款总额：¥ ' + totalAmount.toFixed(2) + '\n' +
    '• 操作不可逆，实例将被释放，数据不可恢复！';
  if (!confirm(confirmMsg)) return;

  var btn = document.getElementById('refundNowBtn');
  try {
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 退订中...'; }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
    log('🗑️ 开始非全额退订：' + selectedItems.length + ' 台实例（参考 scheduled-refund：全局有界并发≤' + REFUND_CONCURRENCY + '，QPS≤' + REFUND_QPS + '/s，限流自动退避）', 'warn');

    // 按地区分组，复用 refundByRegionParallel 有界并发退订（参考 scheduled-refund v3.5 模式）
    var byRegion = {};
    for (var j = 0; j < selectedItems.length; j++) {
      var item = selectedItems[j];
      if (!byRegion[item.regionId]) byRegion[item.regionId] = [];
      byRegion[item.regionId].push({ InstanceId: item.instanceId, instanceId: item.instanceId });
    }

    var rt = await refundByRegionParallel(byRegion, { recordFailures: true });
    var success = rt.success, skip = rt.skipped, fail = rt.fail + rt.locked;

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
    log('🏁 非全额退订完成：成功 ' + success + ' 台，跳过 ' + skip + ' 台，失败 ' + fail + ' 台', fail === 0 ? 'success' : 'warn');
    if (fail > 0) {
      log('⚠️ 失败常见原因：', 'warn');
      log('   • BSS API 仅支持【直销客户】，分销账号无法调用', 'warn');
      log('   • AK/SK 未勾选 AliyunBSSFullAccess 权限', 'warn');
      log('   • 该实例为活动订单/无剩余金额/已到退款期限', 'warn');
    }

    await refreshAllRegions();
    clearRefundSearch();
  } catch (err) {
    log('❌ 批量退款执行出错: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🗑️ 立即退订'; updateRefundSelectedCount(); }
  }
}

// ====== 定时任务显示 ======
async function renderScheduledTasks() {
  var container = document.getElementById('scheduledTasksContainer');
  var listEl = document.getElementById('scheduledTaskList');
  if (!container || !listEl) return;

  if (!window.CloudStore || !currentUser || !currentUser.user) return;

  try {
    var data = await CloudStore.getUserData(currentUser.user);
    var hour = data.schedule_hour;
    var minute = data.schedule_minute;
    var enabled = data.schedule_enabled;

    if (enabled && hour !== undefined && minute !== undefined) {
      var timeStr = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
      var lastDateStr = data.schedule_last_executed_date;
      var lastInfo = '';
      if (lastDateStr) {
        lastInfo = '<small style="color:#16a34a">✅ 上次执行：' + lastDateStr + '</small><br>';
      } else {
        lastInfo = '<small style="color:#999">⏳ 尚未执行过（首次执行后会自动记录日期）</small><br>';
      }
      // 参与退订的凭证（勾选范围）；老数据无 schedule_ak_ids 时明确提示为「全部凭证」
      var credDesc = describeCancelCredSelection(data);
      var isAllCred = !(data.schedule_ak_ids && data.schedule_ak_ids.length);
      var credList = (data.schedule_ak_ids && data.schedule_ak_ids.length) ? data.schedule_ak_ids : null;
      var excludeCardCount = (data.schedule_exclude_instance_ids && Array.isArray(data.schedule_exclude_instance_ids)) ? data.schedule_exclude_instance_ids.length : 0;
      // 参与退订的地区（v116 起：去掉每凭证地区选择，默认 = 全部启用地区）
      var regionHtml;
      if (credList && credList.length) {
        regionHtml = '<div style="margin-top:2px;">';
        for (var _cdi = 0; _cdi < credList.length; _cdi++) {
          var _cn = credList[_cdi];
          regionHtml += '<small style="color:#0e7490">📍 ' + escHtml(_cn) + '：' + escHtml(describeCredRegions(data, _cn)) + '</small><br>';
        }
        regionHtml += '</div>';
      } else {
        var regionDesc = describeCancelRegionSelection(data);
        var isAllRegion = !(data.schedule_region_ids && data.schedule_region_ids.length);
        regionHtml = '<small style="color:#0e7490">📍 参与退订的地区：' + escHtml(regionDesc)
          + (isAllRegion ? '（未配置勾选）' : '（共 ' + data.schedule_region_ids.length + ' 个，其余地区不会被退订）') + '</small><br>';
      }
      listEl.innerHTML =
        '<div class="task-item" style="padding:12px; background:#f0f9ff; border:1px solid #bae6fd; border-radius:6px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center;">' +
        '<div>' +
        '<strong>⏰ 每天 ' + timeStr + ' 自动退订</strong><br>' +
        '<small style="color:#c0392b">🔑 参与退订的凭证：' + escHtml(credDesc)
          + (isAllCred ? '（未配置勾选=全部凭证）' : '（共 ' + data.schedule_ak_ids.length + ' 个，其余凭证不会被退订）') + '</small><br>' +
        regionHtml +
        (excludeCardCount > 0 ? '<small style="color:#16a34a">🚫 排除实例：' + excludeCardCount + ' 个（立即退订与云端定时退订均会跳过）</small><br>' : '') +
        lastInfo +
        '<small style="color:#666">执行窗口：每晚 23:35–23:59（其余时间不执行）。① 服务端调度器（cron/Edge Function）到点自动退订；② 浏览器打开/切回本页时若处于窗口且到点，会立即补跑。仅对上述勾选凭证 × 全部启用地区执行，退订=真正退款，不可逆。</small>' +
        '</div>' +
        '<div style="display:flex; flex-direction:column; gap:6px;">' +
        '<button class="btn btn-danger" style="padding:4px 12px; font-size:12px;" onclick="runScheduledCancelNow()">🚀 立即执行</button>' +
        '<button class="btn btn-outline" style="padding:4px 12px; font-size:12px;" onclick="removeScheduledTask()">取消定时</button>' +
        '</div>' +
        '</div>' +
        '</div>';
      container.style.display = 'block';
    } else {
      container.style.display = 'none';
    }
  } catch(e) {
    console.warn('renderScheduledTasks error', e);
  }
  // 每次渲染后尝试自动触发 / 布防定时退订
  checkAndRunScheduledRefund();
}

// ====== 前端定时退订自动触发（补跑 + 到点触发）======
// 注意：浏览器关闭后无法运行 JS。真正的“关浏览器也执行”必须由服务端调度器
// （GitHub Actions / Supabase Cron）完成。本函数只让「打开网页 / 切回前台 / 恢复联网」
// 时自动触发，使设计文档中声称的 ② 补跑 真正生效。
function getBeijingDate() {
  var now = new Date();
  var utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  return new Date(utcMs + 8 * 3600000); // 中国无夏令时，固定 UTC+8
}

async function checkAndRunScheduledRefund() {
  if (!window.CloudStore || !currentUser || !currentUser.user) return;
  if (!state.hasCredentials) return;

  var data;
  try {
    data = await CloudStore.getUserData(currentUser.user);
  } catch (e) { return; }

  if (!data || !data.schedule_enabled) {
    if (state.scheduleTimerId) { clearTimeout(state.scheduleTimerId); state.scheduleTimerId = null; }
    return;
  }
  var hour = data.schedule_hour;
  var minute = data.schedule_minute;
  if (hour === undefined || hour === null || minute === undefined || minute === null) return;

  // 定时时间只允许 23:35–23:59，其余时间不执行
  if (!(hour === 23 && minute >= 35 && minute <= 59)) {
    if (state.scheduleTimerId) { clearTimeout(state.scheduleTimerId); state.scheduleTimerId = null; }
    log('❌ 定时时间必须在 23:35–23:59 之间，已忽略该任务', 'error');
    return;
  }

  var bj = getBeijingDate();
  var target = new Date(bj);
  target.setHours(parseInt(hour, 10), parseInt(minute, 10), 0, 0);
  var nowMs = bj.getTime();
  var targetMs = target.getTime();
  // 是否处于允许的执行窗口 23:35–23:59（北京时间）
  var inWindow = (bj.getHours() === 23 && bj.getMinutes() >= 35);

  if (nowMs < targetMs) {
    // 未到点 → 布防定时器（页面保持打开时到点自动触发）
    var delayMs = targetMs - nowMs;
    if (state.scheduleTimerId) { clearTimeout(state.scheduleTimerId); state.scheduleTimerId = null; }
    state.scheduleTimerId = setTimeout(function () {
      CloudStore.getUserData(currentUser.user).then(function (d) {
        var t = getBeijingDate();
        var win = (t.getHours() === 23 && t.getMinutes() >= 35);
        if (d && d.schedule_enabled && win) {
          log('⏰ 定时时间到，自动执行定时退订...', 'warn');
          executeScheduledRefund();
        }
      }).catch(function () {});
    }, delayMs);
    log('⏳ 已布防前端定时器：今天 ' + String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') + ' 自动退订（需保持本页打开；关闭浏览器则依赖服务端调度器）', 'info');
  } else if (inWindow) {
    // 已过点且处于执行窗口 → 立即补跑（不限制每天次数）
    log('⏰ 检测到 ' + String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') + ' 已过且处于执行窗口，立即执行定时退订...', 'warn');
    executeScheduledRefund();
  } else {
    // 已过点但不在窗口（如过了 23:59）→ 不执行，等待明天窗口
    if (state.scheduleTimerId) { clearTimeout(state.scheduleTimerId); state.scheduleTimerId = null; }
  }
}

async function removeScheduledTask() {
  if (!confirm('确定取消定时退订任务？')) return;
  if (!window.CloudStore || !currentUser || !currentUser.user) return;
  try {
    await CloudStore.updateUserData(currentUser.user, {
      schedule_enabled: false,
    });
    // 清除前端定时器
    if (state.scheduleTimerId) {
      clearTimeout(state.scheduleTimerId);
      state.scheduleTimerId = null;
    }
    log('✅ 定时退订任务已取消', 'success');
    renderScheduledTasks();
  } catch(e) {
    alert('取消失败: ' + e.message);
  }
}

// ====== 前端执行定时退款（BSS RefundInstance） ======
async function executeScheduledRefund() {
  if (!state.hasCredentials) {
    log('❌ 定时退订失败：未配置 AK/SK', 'error');
    return;
  }

  var nowStr = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  log('⏰ 北京时间 ' + nowStr + '，开始执行定时退订', 'warn');

  // 记录最后执行日期（仅用于监控，不再作为「每天只跑一次」的闸门）—— 统一用【北京时间】日期，与 cron 脚本保持一致
  try {
    if (window.CloudStore && currentUser && currentUser.user) {
      var todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' }); // YYYY-MM-DD (北京时间)
      await CloudStore.updateUserData(currentUser.user, {
        schedule_last_executed_date: todayStr,
      });
    }
  } catch(e) {}

  // 遍历参与本次退订的凭证
  // 【多凭证勾选】优先只跑云端已保存的 schedule_ak_ids（与 scheduled_refund.py 云端行为保持一致）；
  // 老数据没有该字段时沿用旧行为（全部凭证），确保线上现有任务行为不变。
  var _allProfiles = [];
  try { _allProfiles = AliyunClient.listProfiles() || []; } catch(e) { _allProfiles = []; }

  var _schedIds = null;
  var _ud = null;
  try {
    _ud = (window.CloudStore && currentUser && currentUser.user)
      ? await CloudStore.getUserData(currentUser.user, true) : null;
    if (_ud && Array.isArray(_ud.schedule_ak_ids) && _ud.schedule_ak_ids.length) {
      _schedIds = _ud.schedule_ak_ids;
    }
  } catch(e) { _schedIds = null; _ud = null; }

  var profiles;
  if (_schedIds) {
    profiles = _allProfiles.filter(function(p) { return _schedIds.indexOf(p.name) >= 0; });
    log('🔒 本次仅执行已勾选的 ' + profiles.length + ' 个凭证：' + _schedIds.join('、') + '（其余凭证不会被触碰）', 'warn');
    if (!profiles.length) {
      log('⛔ 已勾选的凭证在凭证列表中都不存在（可能已被删除），为避免误退，本次不执行任何退订', 'error');
      return;
    }
  } else {
    profiles = _allProfiles;
    log('ℹ️ 未配置凭证勾选（老数据），按旧行为对全部凭证执行退订', 'warn');
  }
  if (!profiles.length) profiles = [{ name: '默认' }];

  // 按 AK 去重：同一账号内相同 AK 视为重复凭证，只退一次（不影响不同账号）
  var _seenAk = {};
  var _dedup = 0;
  for (var _k = 0; _k < profiles.length; _k++) {
    var _a = (profiles[_k].ak_id || '').trim();
    if (_a) { if (_seenAk[_a]) continue; _seenAk[_a] = true; }
    _dedup++;
  }
  log('🔑 共扫描 ' + profiles.length + ' 个凭证，去重后 ' + _dedup + ' 个（重复凭证只退一次）', 'info');

  var originalActive = '';
  try { var ap = AliyunClient.getActiveProfile(); if (ap) originalActive = ap.name; } catch(e) {}

  var grandSuccess = 0, grandSkip = 0, grandFail = 0;
  var _seenAkRun = {};

  for (var pi = 0; pi < profiles.length; pi++) {
    var prof = profiles[pi];
    // 去重：与其他凭证 AK 相同时跳过（重复凭证只退一次）
    var _profAk = (prof.ak_id || '').trim();
    if (_profAk && _seenAkRun[_profAk]) {
      log('⚠️ 凭证「' + prof.name + '」与其他凭证 AK 相同，已跳过（重复凭证只退一次）', 'warn');
      continue;
    }
    if (_profAk) _seenAkRun[_profAk] = true;
    try {
      await AliyunClient.useProfile(prof.name);
    } catch(e) {
      log('  ⚠️ 切换到凭证「' + prof.name + '」失败: ' + (e && e.message ? e.message : e), 'warn');
      continue;
    }
    log('──── 凭证「' + prof.name + '」────', 'warn');

    // 该凭证本次要退订的地区（地区选择已移除 v116：= 全部启用地区；与云端 build_cred_regions 同语义）
    var _credRunRegionIds = getScheduledCredRegionIds(_ud, prof.name);
    if (!_credRunRegionIds.length) {
      log('  ⏭️ 凭证「' + prof.name + '」未配置任何退订地区（schedule_cred_regions 显式为空），跳过', 'warn');
      continue;
    }
    log('📍 凭证「' + prof.name + '」退订地区（' + _credRunRegionIds.length + ' 个，全部启用地区）：' + _credRunRegionIds.map(function (r) { return REGION_INFO[r] || r; }).join('、'), 'warn');

    // 「排除实例」列表（云端存于 schedule_exclude_instance_ids）：浏览器端补跑同样跳过
    var _exclMap = toExcludeMap((_ud && Array.isArray(_ud.schedule_exclude_instance_ids)) ? _ud.schedule_exclude_instance_ids : []);
    var _exclTotal = 0;

    // 逐个凭证「退干净再退下一个」：每轮「列全部实例 → 退订 → 复查」，直到该凭证名下再无实例
    var _maxRounds = 12;
    var _round = 0;
    var _profSuccess = 0, _profSkip = 0, _profFail = 0;
    while (_round < _maxRounds) {
      _round++;
      // 获取该凭证下的所有实例（仅限本次勾选的地区 _credRunRegionIds）
      var regionIds = _credRunRegionIds;
      var allInstances = [];
      for (var i = 0; i < regionIds.length; i++) {
        var rid = regionIds[i];
        try {
          var pageData = await AliyunClient.listInstances(rid, { pageSize: 100 });
          var instances = pageData.Instances || [];
          var totalCount = pageData.TotalCount || 0;
          if (totalCount > 100) {
            var totalPages = Math.ceil(totalCount / 100);
            for (var p = 2; p <= totalPages; p++) {
              var nextPage = await AliyunClient.listInstances(rid, { pageNumber: p, pageSize: 100 });
              instances = instances.concat(nextPage.Instances || []);
            }
          }
          for (var j = 0; j < instances.length; j++) {
            var _eid = instances[j].InstanceId;
            if (_exclMap[_eid]) { _exclTotal++; continue; } // 排除实例：跳过退订
            allInstances.push({ regionId: rid, instanceId: _eid, name: instances[j].InstanceName });
          }
        } catch (err) {
          log('  ⚠️ [' + (REGION_INFO[rid] || rid) + '] 查询失败: ' + err.message, 'warn');
        }
      }

      if (allInstances.length === 0) {
        log('✅ 凭证「' + prof.name + '」第 ' + _round + ' 轮复查：已无实例（退订完成）', 'success');
        break;
      }

      // 按地域聚合实例
      var byRegion = {};
      for (var ai = 0; ai < allInstances.length; ai++) {
        var a = allInstances[ai];
        (byRegion[a.regionId] = byRegion[a.regionId] || []).push(a);
      }

      log('🔄 第 ' + _round + ' 轮：退订 ' + allInstances.length + ' 台（参考 scheduled-refund：全局有界并发≤' + REFUND_CONCURRENCY + '，QPS≤' + REFUND_QPS + '/s，限流自动退避）...', 'warn');
      var rt = await refundByRegionParallel(byRegion, { recordFailures: true, excludeMap: _exclMap });
      var success = rt.success, skip = rt.skipped, fail = rt.fail + rt.locked;
      _profSuccess += success; _profSkip += skip; _profFail += fail;

      log('  🔁 凭证「' + prof.name + '」第 ' + _round + ' 轮：成功 ' + success + ' 台，累计 ' + _profSuccess + '（继续复查…）', 'info');
      await new Promise(function(r){ setTimeout(r, 2000); }); // 让阿里云侧状态刷新，避免连续查询命中缓存
    }
    if (_round >= _maxRounds) {
      log('  ⚠️ 凭证「' + prof.name + '」达到最大轮数仍有实例，停止以免死循环', 'warn');
    }
    grandSuccess += _profSuccess; grandSkip += _profSkip; grandFail += _profFail;
    log('🏁 凭证「' + prof.name + '」退订完成：成功 ' + _profSuccess + ' 台，跳过 ' + _profSkip + ' 台，失败 ' + _profFail + ' 台'
      + (_exclTotal > 0 ? '（另排除 ' + _exclTotal + ' 台未执行）' : ''), _profFail === 0 ? 'success' : 'warn');
    if (typeof rt !== 'undefined' && rt && rt.locked > 0) log('   🔒 其中 ' + rt.locked + ' 台为不可退订（已跳过，不再重试）', 'warn');
    if (_profFail > 0) {
      log('⚠️ 失败常见原因：BSS 仅支持直销客户 / 未勾选 AliyunBSSFullAccess / 实例不可退订', 'warn');
    }
  }

  // 还原用户原本选中的活跃凭证
  if (originalActive) {
    try { await AliyunClient.useProfile(originalActive); } catch(e) {}
  }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
  log('🏁 全部凭证退订完成：成功 ' + grandSuccess + ' 台，跳过 ' + grandSkip + ' 台，失败 ' + grandFail + ' 台', grandFail === 0 ? 'success' : 'warn');

  await refreshAllRegions();
}

async function runScheduledCancelNow() {
  if (!confirm('🚀 立即触发退订？\n\n这会立即调用 BSS RefundInstance 退订【已勾选凭证 × 全部启用地区】内的云主机（排除实例列表中的除外）。\n\n确认继续？')) return;

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
  log('🚀 立即触发定时退订...', 'warn');

  await executeScheduledRefund();
  renderScheduledTasks();
}

// ====== 批量下单（云端版：调用 SWAS-OPEN API 真下单） ======
var ORDER_DEFAULT_PRICE = 40;
var LOCKED_PLAN_ID = 'swas.s.c2m1s30b1.linux';
var LOCKED_IMAGE_NAME = 'CentOS-7.9';
var LOCKED_IMAGE_ID = 'bdde0344f65942f3adce35d421732c87';  // 锁定 CentOS-7.9，跳过镜像列表查询

// ====== 下单镜像选择（套餐不变，每个地域各自可选镜像） ======
// 每个地域卡片自带镜像下拉框：默认 CentOS-7.9 系统镜像，也可加载并选择该地域的自定义镜像。

// 读取某地域当前选中的镜像：'system' 走锁定 CentOS-7.9，否则取该地域自定义镜像
function getOrderImageForRegion(regionId) {
  var sel = document.getElementById('order-img-' + regionId);
  if (sel && sel.value && sel.value !== 'system' && sel.value !== '__none__' && sel.value !== '__loading__') {
    var name = (sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text.split(' (')[0] : sel.value);
    return { ImageId: sel.value, ImageName: name };
  }
  return { ImageId: LOCKED_IMAGE_ID, ImageName: LOCKED_IMAGE_NAME };
}

// 加载某地域的自定义镜像，注入到该地域卡片的下拉框（每个地域独立，互不影响）
async function loadOrderRegionCustomImages(regionId) {
  if (!AliyunClient.hasCredentials()) {
    log('❌ 未设置阿里云凭证，无法加载镜像', 'error');
    showCredentialDialog();
    return;
  }
  var sel = document.getElementById('order-img-' + regionId);
  if (!sel) return;
  var cur = sel.value;
  sel.innerHTML = '<option value="system">🐧 CentOS-7.9（系统镜像）</option><option value="__loading__">⏳ 加载中...</option>';
  try {
    var r = await AliyunClient.callCentralApi('ListImages', { RegionId: regionId });
    var imgs = [];
    if (r.Images && r.Images.Image) imgs = r.Images.Image;
    else if (Array.isArray(r.Images)) imgs = r.Images;
    else if (r.Image) imgs = r.Image;
    else if (Array.isArray(r.image)) imgs = r.image;
    // 后端若未按 ImageType 过滤，前端再兜底一次：只保留自定义镜像
    if (Array.isArray(imgs) && imgs.length) {
      imgs = imgs.filter(function (im) { return !im.ImageType || /custom/i.test(im.ImageType); });
    }
    var html = '<option value="system">🐧 CentOS-7.9（系统镜像）</option>';
    if (!imgs.length) {
      html += '<option value="__none__">（该地域暂无自定义镜像）</option>';
      log('ℹ️ ' + REGION_INFO[regionId] + ' 暂无自定义镜像，请先去「黄金镜像克隆」打镜像', 'info');
    } else {
      html += imgs.map(function (im) {
        return '<option value="' + (im.ImageId || '') + '">' + (im.ImageName || im.ImageId) + ' (' + (im.ImageId || '') + ')</option>';
      }).join('');
      log('✅ ' + REGION_INFO[regionId] + ' 找到 ' + imgs.length + ' 个自定义镜像', 'success');
    }
    sel.innerHTML = html;
    // 恢复之前选中的自定义镜像（若仍存在），否则回退系统镜像
    if (cur && cur !== 'system' && cur !== '__loading__' && cur !== '__none__' && imgs.some(function (im) { return im.ImageId === cur; })) {
      sel.value = cur;
    } else {
      sel.value = 'system';
    }
  } catch (e) {
    sel.innerHTML = '<option value="system">🐧 CentOS-7.9（系统镜像）</option><option value="__none__">加载失败，点🔄重试</option>';
    sel.value = 'system';
    log('❌ ' + REGION_INFO[regionId] + ' 加载自定义镜像失败: ' + e.message, 'error');
  }
}

// 当前订单结果（待支付的订单ID列表）
var state = state || {};
state.orderResults = [];

// 加载套餐信息（占位 - 阿里云 ListPlans API 需要特殊权限）
function loadOrderPlans() {
  log('🔄 正在加载阿里云轻量应用服务器套餐信息...', 'info');
  log('💡 当前使用默认套餐：' + LOCKED_PLAN_ID + ' (' + LOCKED_IMAGE_NAME + ', ¥' + ORDER_DEFAULT_PRICE + '/月)', 'info');
  log('⚠️ 阿里云 SWAS-OPEN ListPlans API 需要额外权限。如需自定义套餐，请联系瑞瑶', 'info');

  // 重新渲染套餐信息（从阿里云获取真实价格如果 API 可用）
  refreshOrderPlanInfo();
}

async function refreshOrderPlanInfo() {
  var planInfoBar = document.getElementById('planInfoBar');
  if (!planInfoBar) return;

  // 显示加载状态
  var html = '<div class="plan-spec">' +
    '<span class="spec-item">⚡ 2 vCPU</span>' +
    '<span class="spec-item">💾 1 GiB</span>' +
    '<span class="spec-item">💿 系统盘</span>' +
    '<span class="spec-item">🌐 200 Mbps</span>' +
    '<span class="spec-item">📡 1 IPv4</span>' +
    '<span class="spec-item price">¥' + ORDER_DEFAULT_PRICE + '/月</span>' +
    '</div>' +
    '<button class="btn btn-sm" onclick="loadOrderPlans()">🔄 刷新套餐</button>';
  planInfoBar.innerHTML = html;

  // 尝试调用 ListPlans（如果 API 可用）——通过 Edge Function 代理，避开 CORS
  if (window.AliyunClient && AliyunClient.hasCredentials()) {
    try {
      var plans = await AliyunClient.listPlans('cn-hangzhou');

      if (plans && plans.Plans && plans.Plans.length > 0) {
        var matched = plans.Plans.find(function(p) {
          return p.PlanId === LOCKED_PLAN_ID;
        });
        if (matched && matched.Price && matched.Price.MonthPrice) {
          ORDER_DEFAULT_PRICE = parseFloat(matched.Price.MonthPrice) || ORDER_DEFAULT_PRICE;
          log('✅ 已从阿里云获取最新价格：¥' + ORDER_DEFAULT_PRICE + '/月', 'success');
        }
      }
    } catch (err) {
      console.warn('ListPlans 调用失败:', err);
      // 静默失败，使用默认价格
    }
  }

  updateOrderSummary();
}

function initOrderGrid() {
  var container = document.getElementById('orderRegionGrid');
  var summary = document.getElementById('orderSummary');
  var regionIds = activeRegionIds();

  var items = regionIds.map(function(rid) {
    return '<div class="order-region-item" id="order-item-' + rid + '">' +
      '<div class="region-name">📍 ' + REGION_INFO[rid] + '</div>' +
      '<div class="region-plan" style="color:#52c41a">' +
        '<span class="plan-id">' + LOCKED_PLAN_ID + '</span> · ¥' + ORDER_DEFAULT_PRICE + '/月</div>' +
      '<div class="region-image">' +
        '<label class="ri-label">镜像:</label>' +
        '<select id="order-img-' + rid + '" class="input input-sm order-image-select" data-region="' + rid + '">' +
          '<option value="system">🐧 CentOS-7.9（系统镜像）</option>' +
        '</select>' +
        '<button type="button" class="btn btn-sm btn-ghost" title="加载该地域自定义镜像" onclick="loadOrderRegionCustomImages(\'' + rid + '\')">🔄 自定义</button>' +
      '</div>' +
      '<div class="region-input"><label>数量:</label>' +
        '<input type="number" class="input input-sm" min="0" max="100" value="0" data-region="' + rid + '" oninput="updateOrderSummary()" /></div>' +
      '</div>';
  }).join('');

  container.innerHTML = items;

  if (summary) summary.style.display = 'block';
  renderCredMultiFor(orderCredMulti);
  updateOrderSummary();
}

// 解析本次下单实际有效的凭证（过滤掉缺 AK/SK 的），供汇总与下单共用，保证两处口径一致
// 返回有效凭证数组，数组上附带 skipped（被跳过的凭证名）与 versionError 标记
function resolveSelectedCreds() {
  var creds = [];
  creds.skipped = [];
  creds.versionError = false;
  // N7 能力检测：浏览器缓存了旧版 aliyun-client-v2.js 时 getProfileSecret 会缺失
  if (!window.AliyunClient || typeof window.AliyunClient.getProfileSecret !== 'function') {
    log('❌ 凭证组件版本过旧，请强制刷新页面（Ctrl+F5）后重试', 'error');
    creds.versionError = true;
    return creds;
  }
  var names = (typeof credMultiGetSelected === 'function') ? credMultiGetSelected(orderCredMulti) : [];
  names.forEach(function (nm) {
    var s = window.AliyunClient.getProfileSecret(nm);
    if (s && s.ak_id && s.ak_secret) creds.push(s);
    else creds.skipped.push(nm);
  });
  return creds;
}

function updateOrderSummary() {
  var totalCount = 0;
  var totalPrice = 0;
  var inputs = document.querySelectorAll('#orderRegionGrid input[type="number"]');
  for (var i = 0; i < inputs.length; i++) {
    var regionId = inputs[i].dataset.region;
    var count = parseInt(inputs[i].value) || 0;
    if (count > 0) {
      totalCount += count;
      totalPrice += count * ORDER_DEFAULT_PRICE;
    }
  }
  var resolved = resolveSelectedCreds();
  var credN = resolved.length;
  var countEl = document.getElementById('orderTotalCount');
  var priceEl = document.getElementById('orderTotalPrice');
  var credCountEl = document.getElementById('orderCredCountText');
  if (countEl) countEl.textContent = totalCount * credN;
  if (priceEl) priceEl.textContent = '¥' + (totalPrice * credN).toFixed(2);
  if (credCountEl) credCountEl.textContent = credN;
  // 缺 AK/SK 被跳过的凭证：面板可见提示（不只是 log）
  var warnEl = document.getElementById('orderCredWarn');
  if (warnEl) {
    var skipped = resolved.skipped || [];
    if (resolved.versionError) {
      warnEl.textContent = '❌ 凭证组件版本过旧，请强制刷新页面（Ctrl+F5）后重试';
      warnEl.style.display = 'block';
    } else if (skipped.length > 0) {
      warnEl.textContent = '⚠️ ' + skipped.length + ' 个凭证缺少 AK/SK 已跳过：' + skipped.join('、');
      warnEl.style.display = 'block';
    } else {
      warnEl.textContent = '';
      warnEl.style.display = 'none';
    }
  }
}

// 为某个地域选出最适合下单的镜像（系统镜像锁定 CentOS-7.9；自定义镜像按所选切换）
async function resolveImageForRegion(regionId) {
  var img = getOrderImageForRegion(regionId);
  if (img) {
    log('🖼️  ' + REGION_INFO[regionId] + ' 使用镜像：' + img.ImageName + ' (' + img.ImageId + ')', 'info');
  }
  return img;
}

// ====== 浏览器直连国内端点下单（V3 签名，2026-12-16）======
// 背景：Supabase 新加坡节点→阿里云国内端点跨境链路中断（45s 超时）；海外端点库存池不同，
//       国内爆款套餐 b1 在海外端点误报售罄。故下单改为【浏览器直连国内端点】：
//       用户本机网络到国内端点 0.1s 可达，国内端点已开放 CORS（Access-Control-Allow-* 全放行，
//       且 Allow-Headers 含 x-acs-* / Authorization），浏览器可安全直连。
// CreateOrder 要求 OpenAPI V3 签名（ACS3-HMAC-SHA256），用 Web Crypto 实现，无需后端代理。
async function _sha256Hex(str) {
  var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}
async function _hmacSha256Hex(keyStr, dataStr) {
  var key = await crypto.subtle.importKey('raw', new TextEncoder().encode(keyStr), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  var sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(dataStr));
  return Array.prototype.map.call(new Uint8Array(sig), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}
function _flatObj(prefix, obj, out) {
  Object.keys(obj || {}).forEach(function (k) {
    var v = obj[k];
    if (v === undefined || v === null) return;
    if (typeof v === 'object' && !Array.isArray(v)) _flatObj(prefix + k + '.', v, out);
    else if (Array.isArray(v)) v.forEach(function (it, i) { _flatObj(prefix + k + '.' + (i + 1) + '.', it, out); });
    else out.push(prefix + k + '=' + encodeURIComponent(String(v)));
  });
}
// 浏览器直连国内端点下 CreateOrder，返回解析后的 data（含 OrderId）
async function createOrderDirect(regionId, params, akId, akSecret, timeoutMs) {
  var endpoint = 'https://swas.' + regionId + '.aliyuncs.com/';
  var flat = []; _flatObj('', params, flat);
  var form = flat.join('&');
  var formHash = await _sha256Hex(form);
  var u = new URL(endpoint);
  var headers = {
    'host': u.host,
    'x-acs-action': 'CreateOrder',
    'x-acs-content-sha256': formHash,
    'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-version': '2020-06-01'
  };
  var sortedKeys = Object.keys(headers).sort();
  var canonicalHeaders = sortedKeys.map(function (k) { return k + ':' + String(headers[k]).trim() + '\n'; }).join('');
  var canonicalRequest = 'POST\n' + u.pathname + '\n\n' + canonicalHeaders + '\n' + sortedKeys.join(';') + '\n' + formHash;
  var sts = 'ACS3-HMAC-SHA256\n' + await _sha256Hex(canonicalRequest);
  var signature = await _hmacSha256Hex(akSecret, sts);
  var reqHeaders = Object.assign({}, headers, {
    'content-type': 'application/x-www-form-urlencoded',
    'Authorization': 'ACS3-HMAC-SHA256 Credential=' + akId + ',SignedHeaders=' + sortedKeys.join(';') + ',Signature=' + signature
  });
  var resp = await fetchWithTimeout(endpoint, {
    method: 'POST', headers: reqHeaders, body: form
  }, timeoutMs || 20000);
  var text = await resp.text();
  var data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('下单响应非JSON: ' + text.substring(0, 200)); }
  if (data.Code || data.Message || data.code || data.message) {
    throw new Error(data.Message || data.message || data.Code || data.code || ('HTTP ' + resp.status));
  }
  return data;
}

// ====== 批量下单核心：调用阿里云 CreateOrder API ======
// 防重锁：按钮 onclick 无禁用，连点两次会整批重复提交 → 可能重复下单/多扣费。
// 锁放在函数内部（所有入口共用 app.js），try/finally 保证任何 return/异常都释放。
var orderSubmitting = false;
var orderTaskSeq = 0;   // 每任务唯一序号，用于生成稳定的幂等 ClientToken
async function batchCreateInstances() {
  if (orderSubmitting) {
    log('⏳ 上一批下单仍在进行中，已忽略本次重复点击（避免重复下单）', 'warn');
    return;
  }
  orderSubmitting = true;
  try {
  var inputs = document.querySelectorAll('#orderRegionGrid input[type="number"]');
  var regionOrders = [];

  for (var i = 0; i < inputs.length; i++) {
    var count = parseInt(inputs[i].value) || 0;
    var rid = inputs[i].dataset.region;
    if (count > 0) {
      regionOrders.push({ regionId: rid, count: count, regionName: REGION_INFO[rid] });
    }
  }

  if (regionOrders.length === 0) {
    log('⚠️ 请先输入至少一个地域的下单数量', 'warn');
    return;
  }

  // 凭证解析统一走共用函数 resolveSelectedCreds()，保证汇总与下单口径一致（不再只看激活凭证）
  var resolved = resolveSelectedCreds();
  if (resolved.versionError) return; // resolveSelectedCreds 已给出明确报错
  var creds = resolved;
  // 下单瞬间同步汇总与「缺 SK 已跳过」提示，保证页面数字与实际 jobs 完全一致
  updateOrderSummary();
  if (creds.skipped && creds.skipped.length) {
    log('⚠️ 已跳过缺少 AK/SK 的凭证：' + creds.skipped.join('、'), 'warn');
  }
  var selectedNames = (typeof credMultiGetSelected === 'function') ? credMultiGetSelected(orderCredMulti) : [];
  if (creds.length === 0) {
    if (selectedNames.length === 0) {
      log('❌ 请先在「选择凭证」里至少勾选 1 个凭证，无法下单', 'error');
    } else {
      log('❌ 勾选的 ' + selectedNames.length + ' 个凭证均缺少 AK/SK，无法下单', 'error');
    }
    showCredentialDialog();
    return;
  }

  // B1：自定义镜像为账号私有资源，不能被多凭证共用
  // hasCustomImage 判定排除哨兵值，避免 __none__ / __loading__ 误报
  var hasCustomImage = regionOrders.some(function (o) {
    var sel = document.getElementById('order-img-' + o.regionId);
    var v = sel ? sel.value : '';
    return v && v !== 'system' && v !== '__none__' && v !== '__loading__';
  });
  if (creds.length > 1 && hasCustomImage) {
    log('❌ 多账号同时下单仅支持系统镜像 CentOS-7.9；自定义镜像为账号私有资源，如需使用请按单个账号分别下单', 'error');
    return;
  }
  // 单凭证 + 自定义镜像 + 所选凭证不是当前激活凭证：镜像列表来自激活账号，需提示
  if (creds.length === 1 && hasCustomImage) {
    var activeProfile = null;
    try {
      activeProfile = (window.AliyunClient && AliyunClient.getActiveProfile) ? AliyunClient.getActiveProfile() : null;
    } catch (e) {}
    if (activeProfile && activeProfile.name && creds[0].name !== activeProfile.name) {
      log('⚠️ 镜像列表来自当前激活凭证账号，请确认该镜像在所选账号下可用', 'warn');
    }
  }

  var totalInstances = regionOrders.reduce(function(s, r) { return s + r.count; }, 0);
  log('🚀 开始批量下单：' + creds.length + ' 个凭证 × ' + regionOrders.length + ' 个地域 = ' + (totalInstances * creds.length) + ' 台待支付订单', 'info');
  log('🧾 本次凭证：' + creds.map(function(c){ return c.name; }).join('、'), 'info');

  var orderResultEl = document.getElementById('orderResult');
  var orderResultListEl = document.getElementById('orderResultList');
  orderResultListEl.innerHTML = '<div style="color:#666;">下单中，请稍候...</div>';
  orderResultEl.style.display = 'block';

  state.orderResults = [];

  // 🔧 v35 修复：之前 for (var j=0;...) 循环内 var j = await resp.json() 重名导致循环提前终止
  // 现在改为 map + Promise.all 并发执行 9 个地域下单（每个地域独立 try-catch，单个失败不影响其他）
  log('📦 准备下单地区列表：' + regionOrders.map(function(o){return o.regionName+'×'+o.count;}).join('、'), 'info');

  // 实际下单处理函数（独立 try-catch，单个地区失败不影响其他地区；内置 3 次重试）
  async function processOrder(order, orderIndex, cred, credIndex) {
    var orderTaskId = ++orderTaskSeq;
    log('📍 [' + cred.name + '] [' + (orderIndex+1) + '/' + regionOrders.length + '] ' + order.regionName + '：下单 ' + order.count + ' 台...', 'info');
    try {
      // 读取该地域当前选中的镜像
      var imgPick = await resolveImageForRegion(order.regionId);
      if (!imgPick) {
        throw new Error('该地域无可用镜像，跳过');
      }
      console.log('%c[app.js] 下单走 Edge Function 代理 (hardcoded URL)', 'background:#ff5722;color:white;padding:2px 6px;font-weight:bold;');
      // 🔒 硬编码 URL，不再依赖 window.WB_SUPABASE_FUNCTIONS 全局变量（避免任何缓存导致全局变量未定义）
      var PROXY_URL = 'https://opauwtkivhjxlijfqaix.supabase.co/functions/v1/aliyun-proxy';
      var akId = cred.ak_id;
      var akSecret = cred.ak_secret;
      if (!akId || !akSecret) {
        throw new Error('请先设置阿里云 AK/SK 凭证');
      }

      var commodity = {
        PlanId: LOCKED_PLAN_ID,
        ImageId: imgPick.ImageId,   // ⚠️ 必须传 hash 格式 ImageId（不是 ImageName）
        Amount: order.count,
        Period: 1,
        PeriodUnit: 'Month',
        PayType: 'Prepaid',
        CommodityType: 'Server',
        AutoPay: false,  // 不自动支付 → 生成待支付订单
        AutoRenew: false,
        DataDiskSize: 0,
      };

      // 幂等令牌：每任务生成一次，重试全程复用同一个 token（根治：token 不能放进重试循环，
      // 否则每次重试换 token → 阿里云幂等失效 → 超时重试可能重复下单/多扣费）
      var clientToken = 'wb-' + credIndex + '-' + String(cred.ak_id).replace(/[^A-Za-z0-9]/g, '').slice(0, 8) + '-' + order.regionId + '-' + order.count + '-' + String(orderTaskId) + '-' + Math.random().toString(36).slice(2, 10);

      // 🔄 重试：网络抖动 / Edge Function 偶发超时 / signal aborted 时自动重试
      // 🔧 v112：中断类错误立即重试（AbortError 多为瞬时中断，干等 2s 无收益）
      //          每次尝试记录耗时，一眼区分「服务端超时」与「网络瞬时中断」
      var maxAttempts = 2;   // 根治：4→2 次。下单是慢 API，多次重试只会滚雪球拖到 8 分钟；幂等已由固定 ClientToken 保证
      var lastError = null;
      for (var attempt = 1; attempt <= maxAttempts; attempt++) {
        var attemptStart = Date.now();
        try {
          if (attempt > 1) {
            log('⏳ [' + cred.name + '] ' + order.regionName + ' 第 ' + attempt + ' 次尝试...', 'warn');
          }
          // 🔧 2026-12-16：浏览器直连国内端点下单（绕开 Supabase→国内跨境断链 + 海外端点库存池不符）
          // V3 签名在前端用 Web Crypto 完成，国内端点已开放 CORS，用户本机网络 0.1s 可达。
          var response = await createOrderDirect(order.regionId, {
            RegionId: order.regionId,
            OrderType: 'Buy',
            Commodity: commodity,
            ClientToken: clientToken
          }, akId, akSecret, 30000);

          if (response && response.OrderId) {
            log('✅ [' + cred.name + '] ' + order.regionName + ' 订单已创建：' + response.OrderId + '（' + order.count + ' 台，已生成待支付订单）', 'success');
            state.orderResults.push({
              credName: cred.name,
              region: order.regionName,
              regionId: order.regionId,
              count: order.count,
              orderId: response.OrderId,
              status: 'pending_payment',
              price: (order.count * ORDER_DEFAULT_PRICE).toFixed(2)
            });
            return; // 成功，跳出重试循环
          } else {
            throw new Error('API 返回异常：' + JSON.stringify(response).substring(0, 200));
          }
        } catch (attemptErr) {
          lastError = attemptErr;
          var rawMsg = attemptErr.message || '';
          var costMs = Date.now() - attemptStart;
          var costStr = (costMs / 1000).toFixed(1) + 's';
          // AbortError 原文（signal is aborted without reason）对用户零信息量 → 区分「真超时」与「瞬时中断」
          var isAbort = /aborted|signal/i.test(rawMsg);
          var friendly = isAbort
            ? '请求被中断（耗时 ' + costStr + (costMs >= 115000 ? '，Edge Function 超时' : '，网络/代理瞬时中断') + '）'
            : rawMsg + '（耗时 ' + costStr + '）';
          var retryable = /aborted|timeout|failed to fetch|network|超时|fetch|signal/i.test(rawMsg);
          if (!retryable || attempt === maxAttempts) {
            throw new Error(friendly); // 不可重试或已用尽次数，抛给外层
          }
          // 中断类：首次仅等 300ms（瞬时故障，越早重试越容易命中已建好的连接）
          // 其余（限流/服务端错误）：1.5s / 3s 退避
          var waitMs = isAbort ? (attempt === 1 ? 300 : 1200) : Math.min(attempt * 1500, 3000);
          log('⚠️ [' + cred.name + '] ' + order.regionName + ' 第 ' + attempt + ' 次失败：' + friendly + '，' + (waitMs / 1000).toFixed(1) + 's 后重试...', 'warn');
          await new Promise(function(r){ setTimeout(r, waitMs); });
        }
      }
    } catch (err) {
      log('❌ [' + cred.name + '] ' + order.regionName + ' 下单失败：' + err.message, 'error');
      state.orderResults.push({
        credName: cred.name,
        region: order.regionName,
        regionId: order.regionId,
        count: order.count,
        status: 'failed',
        error: err.message
      });
    }
  }

  // ⚡ 多凭证 × 多地域扁平化并发（保持提速），但「先预热连接 + 错峰发起」
  // 🔧 v112：实测 9 地域若在同一毫秒并发，首个请求易撞上 Edge Function 冷启动/代理抖动而被中断
  var jobs = [];
  creds.forEach(function(cred, ci) {
    regionOrders.forEach(function(order, ri) {
      jobs.push({ cred: cred, credIndex: ci, order: order, orderIndex: ri });
    });
  });
  log('🚀 ' + creds.length + ' 个凭证 × ' + regionOrders.length + ' 个地域 = ' + jobs.length + ' 个下单任务（每批最多 6 个串行推进）', 'info');

  // 🔥 预热（2026-12-16 改为直连）：不再唤醒 Supabase 代理，改为预连第一个国内端点建 TLS。
  // 直连本机网络 0.1s 可达，此步纯粹建连接、失败也不阻塞下单。
  try {
    var warmT0 = Date.now();
    var warmRegion = regionOrders.length ? regionOrders[0].regionId : 'cn-hangzhou';
    await fetch('https://swas.' + warmRegion + '.aliyuncs.com/', { method: 'GET', mode: 'no-cors' });
    log('🔥 国内端点连接预热完成（' + ((Date.now() - warmT0) / 1000).toFixed(1) + 's）', 'info');
  } catch (warmErr) {
    console.warn('[app.js] 预热失败（不阻塞下单）', warmErr && warmErr.message);
  }

  // 根治③：令牌桶 + 有界并发（替代原「分批等齐」）。
  // 原逻辑每批 6 个 Promise.all 等齐才进下一批 → 最慢一个卡 45s，整批陪等；24 job 分 4 批串行。
  // 新逻辑：worker 池固定 ORDER_CONCURRENCY 个在途，谁空谁领下一个；令牌桶平滑发起速率，
  // 慢任务只占自己那个 worker，不再拖垮其它任务。
  var ORDER_CONCURRENCY = 4;   // 同时在途下单数（4 个凭证 × 多地域，压住 Edge Function 并发）
  var ORDER_QPS = 3;           // 发起速率上限（每秒≤3 单，避开阿里云 CreateOrder 频控）
  var orderBucket = makeTokenBucket(ORDER_CONCURRENCY, ORDER_QPS);
  log('🚀 共 ' + jobs.length + ' 个任务：有界并发≤' + ORDER_CONCURRENCY + '、发起≤' + ORDER_QPS + '/s（令牌桶，慢任务不阻塞其它）', 'info');
  var nextIdx = 0;
  async function orderWorker() {
    while (nextIdx < jobs.length) {
      var myIdx = nextIdx++;
      var job = jobs[myIdx];
      await orderBucket.take(1);
      await processOrder(job.order, job.orderIndex, job.cred, job.credIndex);
    }
  }
  var workers = [];
  for (var w = 0; w < Math.min(ORDER_CONCURRENCY, jobs.length); w++) workers.push(orderWorker());
  await Promise.all(workers);

  // 渲染订单结果
  renderOrderResults();

  // 阿里云控制台订单列表链接
  log('💡 所有订单已生成，可在阿里云控制台「订单管理 → 我的订单」中查看并支付', 'info');
  log('🔗 https://usercenter2.aliyun.com/order/list?orderType=UNPAID', 'info');
  } finally {
    orderSubmitting = false;   // 防重锁释放：任何 return / 异常都会走到这里
  }
}

function renderOrderResults() {
  var listEl = document.getElementById('orderResultList');
  if (!listEl || !state.orderResults || state.orderResults.length === 0) return;

  var html = state.orderResults.map(function(r, idx) {
    if (r.status === 'pending_payment') {
      return '<div style="padding:12px;background:#fff7e6;border:1px solid #ffd591;border-radius:6px;margin-bottom:8px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<div><strong>📋 ' + (r.credName ? escHtml(r.credName) + ' · ' : '') + escHtml(r.region) + ' · ' + r.count + ' 台</strong><br/>' +
          '<span style="font-size:12px;color:#666;">订单ID: ' + escHtml(r.orderId) + '</span><br/>' +
          '<span style="font-size:13px;color:#fa8c16;">💰 总价 ¥' + r.price + '/月</span></div>' +
          '<button class="btn btn-sm btn-primary" onclick="goToPay(\'' + escHtml(r.orderId) + '\')">💳 去支付</button>' +
        '</div></div>';
    } else {
      return '<div style="padding:12px;background:#fff1f0;border:1px solid #ffa39e;border-radius:6px;margin-bottom:8px;">' +
        '<strong>❌ ' + (r.credName ? escHtml(r.credName) + ' · ' : '') + escHtml(r.region) + ' · ' + r.count + ' 台</strong><br/>' +
        '<span style="font-size:12px;color:#cf1322;">错误: ' + escHtml(r.error || '未知错误') + '</span></div>';
    }
  }).join('');

  listEl.innerHTML = html;
}

function goToPay(orderId) {
  // 跳转到阿里云订单详情页
  var url = 'https://usercenter2.aliyun.com/order/detail/' + orderId;
  window.open(url, '_blank');
}

// ====== 批量提升配额 ======
async function batchApplyQuota(desireValue) {
  desireValue = desireValue || 500;
  if (!AliyunClient.hasCredentials()) {
    log('❌ 未设置阿里云凭证，无法提交配额申请', 'error');
    showCredentialDialog();
    return;
  }

  var regionIds = activeRegionIds();
  log('📈 开始批量提升配额到 ' + desireValue + '，共 ' + regionIds.length + ' 个地区', 'info');

  var successCount = 0;
  var failCount = 0;
  var results = [];

  // Quota Center CreateQuotaApplication 流控约 4/s，地区间串行+250ms 间隔，避免触发限流
  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    var rname = REGION_INFO[rid];
    log('📍 [' + (i + 1) + '/' + regionIds.length + '] ' + rname + '：提交配额申请...', 'info');
    try {
      var res = await AliyunClient.createQuotaApplication(rid, desireValue, '业务扩展，需批量创建轻量应用服务器实例');
      successCount++;
      var appId = (res && res.ApplicationId) ? res.ApplicationId : (res && res.RequestId) ? res.RequestId : '-';
      results.push({ region: rname, regionId: rid, status: 'submitted', applicationId: appId, raw: res });
      log('   ✅ ' + rname + ' 申请已提交（ID: ' + appId + '）', 'success');
    } catch (err) {
      failCount++;
      var msg = (err && err.message) ? err.message : String(err);
      results.push({ region: rname, regionId: rid, status: 'failed', error: msg });
      log('   ❌ ' + rname + ' 提交失败：' + msg, 'error');
    }
    if (i < regionIds.length - 1) {
      await new Promise(function(r) { setTimeout(r, 250); });
    }
  }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🏁 配额申请完成：成功 ' + successCount + ' 个地区，失败 ' + failCount + ' 个地区', failCount === 0 ? 'success' : 'warn');
  log('💡 审批通常约 5 分钟，可在阿里云控制台「配额中心 → 申请历史」查看结果', 'info');

  // 简单渲染结果到提额面板
  var listEl = document.getElementById('quotaRegionList');
  if (listEl) {
    var html = results.map(function(r) {
      if (r.status === 'submitted') {
        return '<div style="padding:10px;background:#f6ffed;border:1px solid #b7eb8f;border-radius:6px;margin-bottom:8px;">' +
          '<strong>✅ ' + r.region + '</strong> · 申请 ID: ' + escHtml(r.applicationId) + '</div>';
      } else {
        return '<div style="padding:10px;background:#fff1f0;border:1px solid #ffa39e;border-radius:6px;margin-bottom:8px;">' +
          '<strong>❌ ' + r.region + '</strong> · 失败: ' + escHtml(r.error) + '</div>';
      }
    }).join('');
    listEl.innerHTML = html || '<div class="empty-state">暂无结果</div>';
  }
}

// 【2026-09-19 调整】目标上限固定为 500 台（按需求撤掉「可输入 501~1000」的输入框）。
//   要改数值，只改下面这一个常量即可。
//   注意：配额 q_z3sbl5 的 ApplicableRange 是 [501, 1000] 且申请值必须高于当前值，
//   所以对「当前已是 500」的地区提交 500 会被阿里云拒绝
//   （The applied quota value is invalid.）—— 属预期行为，直接跳过即可。
var QUOTA_DESIRE_VALUE = 500;

function batchApplyQuotaFixed() {
  return batchApplyQuota(QUOTA_DESIRE_VALUE);
}

// 兼容旧页面（可能缓存着带输入框的老 index.html）：老按钮名仍可用，一律按固定值提交。
function batchApplyQuotaFromInput() {
  return batchApplyQuotaFixed();
}

function escHtml(s) {
  return String(s).replace(/[<>&"]/g, function(c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; });
}

// ====== 初始化 ======
async function init() {
  // 地区注册表合并必须最早执行（脚本加载时已跑过一次，这里兜底；幂等）
  initRegionRegistry();

  // 显示用户角色
  updateUserBadge();
  updateAdminUI();

  initOrderGrid();
  loadCmdExcludeDraft(); // 恢复上一次保存的「排除实例」内容（批量命令）
  loadCancelExcludeDraft(); // 恢复定时退订「排除实例」上一次输入内容
  bindCancelExcludeDraft(); // 多重兜底：输入/粘贴/失焦/离开页面都自动保存
  initScheduleTimePicker();
  checkConfirm();
  renderScheduledTasks();

  // 从云端预加载用户数据（凭证、AI 设置等）到本地缓存
  // 关键：换电脑时 localStorage 是空的，必须从云端拉取凭证
  if (window.CloudStore && currentUser && currentUser.user) {
    // 第一次尝试
    var cloudOK = false;
    try {
      var data = await CloudStore.preload(currentUser.user);
      cloudOK = !!(data && data.ak_id);
      console.log('[init] preload #1: cloudOK=' + cloudOK + ' has_ak=' + !!(data && data.ak_id));
    } catch(e) {
      console.warn('[init] preload #1 失败:', e.message);
    }

    // 如果第一次没拿到凭证，重试一次（forceReload 跳过缓存）
    if (!cloudOK) {
      log('🔄 正在从云端加载凭证...', 'info');
      try {
        var data2 = await CloudStore.forceReloadUserData(currentUser.user);
        cloudOK = !!(data2 && data2.ak_id);
        console.log('[init] preload #2 (force): cloudOK=' + cloudOK);
      } catch(e) {
        console.warn('[init] preload #2 失败:', e.message);
      }
    }

    // 第三次重试（延迟 1 秒）
    if (!cloudOK) {
      await new Promise(function(r) { setTimeout(r, 1000); });
      try {
        var data3 = await CloudStore.forceReloadUserData(currentUser.user);
        cloudOK = !!(data3 && data3.ak_id);
        console.log('[init] preload #3 (delayed): cloudOK=' + cloudOK);
      } catch(e) {
        console.warn('[init] preload #3 失败:', e.message);
      }
    }
  }

  // ★ 排除实例：本地草稿为空时，从云端定时任务配置回填（换电脑 / 清缓存也不丢）
  try {
    var _exTa = document.getElementById('cancelExcludeIds');
    if (_exTa && !(_exTa.value || '').trim() && window.CloudStore && currentUser && currentUser.user) {
      var _exUd = await CloudStore.getUserData(currentUser.user);
      var _exIds = (_exUd && Array.isArray(_exUd.schedule_exclude_instance_ids)) ? _exUd.schedule_exclude_instance_ids : [];
      if (_exIds.length) {
        _exTa.value = _exIds.join('\n');
        updateCancelExcludeCount();
        log('♻️ 已从云端定时任务恢复「排除实例」' + _exIds.length + ' 个', 'info');
      }
    }
  } catch (e) { console.warn('[init] 排除实例云端回填失败:', e.message); }

  // v6: 从云端拉取多凭证 profile（如果用户已经在其他设备保存过多凭证）
  try {
    if (window.AliyunClient && AliyunClient.pullProfilesFromCloud) {
      var syncRes = await AliyunClient.pullProfilesFromCloud();
      console.log('[init] pullProfilesFromCloud:', JSON.stringify(syncRes));
    }
  } catch(e) { console.warn('[init] pullProfilesFromCloud 失败:', e.message); }

  // 检查凭证（从 localStorage，已由 preload 同步；或从 CloudStore 缓存）
  state.hasCredentials = AliyunClient.hasCredentials();
  console.log('[init] hasCredentials=' + state.hasCredentials + ' user=' + (currentUser ? currentUser.user : 'null') + ' profiles=' + (AliyunClient.listProfiles ? AliyunClient.listProfiles().length : 0));
  updateCredentialBar();
  renderBatchCredSelect();

  // 凭证就绪后，再次尝试布防 / 补跑定时退订
  checkAndRunScheduledRefund();

  log('✅ 页面初始化完成（云端版 v6.0 · 多凭证管理 · 下单走 Edge Function 代理 · 任意设备可登录）', 'success');

  if (state.hasCredentials) {
    await refreshAllRegions();
  } else {
    log('⚠️ 未能从云端加载凭证，请手动设置（设置后自动同步到云端，下次换电脑自动加载）', 'warn');
    showCredentialDialog();
  }

}

document.addEventListener('DOMContentLoaded', init);

// 地区数量文案跟随「⚙️ 地区管理」的启用/禁用设置
document.addEventListener('DOMContentLoaded', function () { refreshRegionCountTexts(); });

// 监听定时退订输入
document.addEventListener('DOMContentLoaded', function() {
  var hourEl = document.getElementById('scheduleHour');
  var minuteEl = document.getElementById('scheduleMinute');
  if (hourEl) hourEl.addEventListener('change', checkConfirm);
  if (minuteEl) minuteEl.addEventListener('change', checkConfirm);
});

// 切回前台 / 恢复联网时，补跑可能漏掉的定时退订
document.addEventListener('visibilitychange', function() {
  if (document.visibilityState === 'visible') checkAndRunScheduledRefund();
});
window.addEventListener('online', function() { checkAndRunScheduledRefund(); });

// ==================== AI 助手 ====================

var aiState = {
  open: false,
  loading: false,
  useFastModel: false,
  history: [],
  abortController: null,
  totalTokens: 0,
  modelMenuOpen: false,
  apiBase: 'https://api.zhouyitoken.com/v1',
  apiKey: 'sk-oYx7JC9whjoGXe6woTFu4npX9yxDiMRl04BjFOIZuszOuzF5'
};

// 初始化：从 localStorage 加载 AI 设置（按用户隔离）
(function() {
  try {
    var pfx = getUserPrefix();
    var saved = localStorage.getItem(pfx + 'ai_settings');
    if (saved) {
      var s = JSON.parse(saved);
      if (s.apiBase) aiState.apiBase = s.apiBase;
      if (s.apiKey) aiState.apiKey = s.apiKey;
      if (s.defaultModel === 'haiku') aiState.useFastModel = true;
    }
    // 加载累计 token
    var tok = localStorage.getItem(pfx + 'ai_tokens');
    if (tok) aiState.totalTokens = parseInt(tok) || 0;
  } catch(e) {}
  updateAIModelUI();
})();

function updateAIModelUI() {
  var badge = document.getElementById('aiRelayBadge');
  var name = document.getElementById('aiModelName');
  var count = document.getElementById('aiTokenCount');
  if (name) name.textContent = aiState.useFastModel ? 'Haiku' : 'Sonnet';
  if (badge) badge.textContent = '🟢 中转站';
  if (count) {
    if (aiState.totalTokens > 0) {
      count.style.display = 'inline';
      count.textContent = formatTokens(aiState.totalTokens);
    } else {
      count.style.display = 'none';
    }
  }
}

function formatTokens(n) {
  if (n < 1000) return n + ' tokens';
  if (n < 1000000) return (n/1000).toFixed(1) + 'K tokens';
  return (n/1000000).toFixed(1) + 'M tokens';
}

function toggleAIChat() {
  aiState.open = !aiState.open;
  var panel = document.getElementById('aiChatPanel');
  var fab = document.getElementById('aiFab');
  var menu = document.getElementById('aiModelMenu');
  if (aiState.open) {
    panel.style.display = 'flex';
    fab.classList.add('ai-fab-hidden');
    document.getElementById('aiChatInput').focus();
  } else {
    panel.style.display = 'none';
    fab.classList.remove('ai-fab-hidden');
    if (menu) menu.style.display = 'none';
    aiState.modelMenuOpen = false;
  }
}

function toggleAIModelMenu() {
  aiState.modelMenuOpen = !aiState.modelMenuOpen;
  var menu = document.getElementById('aiModelMenu');
  if (menu) menu.style.display = aiState.modelMenuOpen ? 'block' : 'none';
}

function selectAIModel(model) {
  aiState.useFastModel = (model === 'haiku');
  aiState.modelMenuOpen = false;
  var menu = document.getElementById('aiModelMenu');
  if (menu) menu.style.display = 'none';

  // 更新选项状态
  var opts = menu ? menu.querySelectorAll('.ai-model-option') : [];
  opts.forEach(function(o) {
    o.classList.toggle('active', o.dataset.model === model);
  });

  updateAIModelUI();
  addAILog('info', '已切换为 ' + (model === 'haiku' ? 'Haiku（快速模式）' : 'Sonnet（智能模式）'));
}

function showAIKeyDialog() {
  var modal = document.getElementById('aiKeyModal');
  if (!modal) return;
  document.getElementById('aiApiBase').value = aiState.apiBase;
  document.getElementById('aiApiKey').value = aiState.apiKey;
  document.getElementById('aiDefaultModel').value = aiState.useFastModel
    ? 'claude-haiku-4-5-20251001'
    : 'claude-sonnet-4-5-20250929';
  modal.style.display = 'flex';
}

function hideAIKeyDialog() {
  var modal = document.getElementById('aiKeyModal');
  if (modal) modal.style.display = 'none';
}

function saveAIKey() {
  aiState.apiBase = document.getElementById('aiApiBase').value.trim();
  aiState.apiKey = document.getElementById('aiApiKey').value.trim();
  var model = document.getElementById('aiDefaultModel').value;
  aiState.useFastModel = model.includes('haiku');

  // 保存到 localStorage（按用户隔离）
  try {
    localStorage.setItem(getUserPrefix() + 'ai_settings', JSON.stringify({
      apiBase: aiState.apiBase,
      apiKey: aiState.apiKey,
      defaultModel: aiState.useFastModel ? 'haiku' : 'sonnet'
    }));
  } catch(e) {}

  // 同步到云端
  if (window.CloudStore && currentUser && currentUser.user) {
    CloudStore.updateUserData(currentUser.user, {
      ai_settings: { apiBase: aiState.apiBase, apiKey: aiState.apiKey, defaultModel: aiState.useFastModel ? 'haiku' : 'sonnet' },
      ai_tokens: aiState.totalTokens
    });
  }

  // 同步到 AIClient
  if (window.AIClient && aiState.apiKey) {
    AIClient.setKey(aiState.apiKey);
    AIClient.setBase(aiState.apiBase);
  }

  updateAIModelUI();
  hideAIKeyDialog();
  addAILog('success', '中转站设置已保存');
}

function clearAIChat() {
  aiState.history = [];
  var container = document.getElementById('aiChatMessages');
  container.innerHTML = '<div class="ai-msg ai-msg-bot"><div class="ai-msg-avatar">🤖</div><div class="ai-msg-bubble">🟢 <b>中转站模式</b> · 对话已清空<br>有什么可以帮你的？</div></div>';
}

function addAILog(type, text) {
  if (typeof addLog === 'function') {
    addLog(type, '[AI] ' + text);
  }
}

function buildAIContext() {
  var ctx = [];
  ctx.push('当前用户: ' + (currentUser && currentUser.user ? currentUser.user : '未知'));
  ctx.push('');

  var allInstances = [];
  if (state.regionData) {
    Object.keys(state.regionData).forEach(function(rid) {
      var r = state.regionData[rid];
      if (r && r.instances) {
        r.instances.forEach(function(inst) {
          allInstances.push({
            region: r.name || rid,
            name: inst.InstanceName || inst.InstanceId,
            id: inst.InstanceId,
            status: inst.Status || inst.InstanceState,
            plan: inst.PlanId,
            publicIp: inst.PublicAddress || '无',
            expired: inst.ExpiredTime || '未知'
          });
        });
      }
    });
  }

  if (allInstances.length > 0) {
    ctx.push('当前管理云主机共 ' + allInstances.length + ' 台：');
    allInstances.forEach(function(inst, i) {
      ctx.push((i+1) + '. ' + inst.name + ' [' + inst.region + '] ' + inst.status + ' IP:' + inst.publicIp + ' 到期:' + inst.expired);
    });
  } else {
    ctx.push('当前未加载实例数据（可能凭证未设置或未刷新地域）。');
  }

  ctx.push('');
  ctx.push('用户可能问的问题包括：分析实例配置、推荐防火墙规则、生成运维命令、评估退订风险、成本优化等。请用中文简洁回答。');

  return ctx.join('\n');
}

function sendAIMessage() {
  var input = document.getElementById('aiChatInput');
  var text = input.value.trim();
  if (!text || aiState.loading) return;

  input.value = '';
  input.style.height = 'auto';

  appendAIMessage('user', text);
  aiState.history.push({ role: 'user', content: text });

  aiState.loading = true;
  var loadingId = appendAILoading();

  var systemPrompt = '你是阿里云轻量应用服务器（SWAS）管理助手。你帮助用户管理云主机实例，包括：防火墙配置、命令执行、实例退订、批量下单等。\n\n以下是当前工作台状态：\n' + buildAIContext();

  var messages = [{ role: 'system', content: systemPrompt }];
  var recentHistory = aiState.history.slice(-20);
  messages = messages.concat(recentHistory);

  aiState.abortController = new AbortController();

  // 使用 AIClient，自动使用中转站 API
  var apiBase = aiState.apiBase;
  var apiKey = aiState.apiKey;
  var useFast = aiState.useFastModel;

  // 确保 AIClient 使用正确的设置
  if (window.AIClient) {
    if (apiKey) AIClient.setKey(apiKey);
  }

  window.AIClient.chatStream(messages, function(chunk) {
    if (chunk.done) {
      aiState.loading = false;
      removeAILoading(loadingId);
      if (chunk.content) {
        aiState.history.push({ role: 'assistant', content: chunk.content });
        // 累计 token（如果返回了 usage）
        if (chunk.usage && chunk.usage.total_tokens) {
          aiState.totalTokens += chunk.usage.total_tokens;
          try { localStorage.setItem(getUserPrefix() + 'ai_tokens', aiState.totalTokens); } catch(e) {}
          // 同步 token 到云端
          if (window.CloudStore && currentUser && currentUser.user) {
            CloudStore.updateUserData(currentUser.user, { ai_tokens: aiState.totalTokens });
          }
          updateAIModelUI();
        }
      }
      aiState.abortController = null;
      document.getElementById('aiChatInput').focus();
    } else {
      updateAILoading(loadingId, chunk.full);
    }
  }, {
    fast: useFast,
    signal: aiState.abortController.signal
  }).catch(function(err) {
    aiState.loading = false;
    removeAILoading(loadingId);
    aiState.abortController = null;
    if (err.name !== 'AbortError') {
      appendAIMessage('bot', '❌ 请求失败: ' + (err.message || '网络错误') + '\n\n💡 提示：请检查中转站设置（点击 ⚙️）');
      addAILog('error', '调用失败: ' + err.message);
    }
  });

  addAILog('info', '发送问题: ' + text.substring(0, 50));
}

function handleAIInputKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendAIMessage();
  }
  setTimeout(function() {
    var input = document.getElementById('aiChatInput');
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  }, 0);
}

function appendAIMessage(role, content) {
  var container = document.getElementById('aiChatMessages');
  var isBot = role === 'bot' || role === 'assistant';
  var div = document.createElement('div');
  div.className = 'ai-msg ' + (isBot ? 'ai-msg-bot' : 'ai-msg-user');
  div.innerHTML = '<div class="ai-msg-avatar">' + (isBot ? '🤖' : '👤') + '</div><div class="ai-msg-bubble">' + escapeHtml(content) + '</div>';
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function appendAILoading() {
  var container = document.getElementById('aiChatMessages');
  var id = 'ai-loading-' + Date.now();
  var div = document.createElement('div');
  div.id = id;
  div.className = 'ai-msg ai-msg-bot';
  div.innerHTML = '<div class="ai-msg-avatar">🤖</div><div class="ai-msg-bubble ai-loading"><span class="ai-dot"></span><span class="ai-dot"></span><span class="ai-dot"></span></div>';
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return id;
}

function updateAILoading(id, content) {
  var el = document.getElementById(id);
  if (!el) return;
  var bubble = el.querySelector('.ai-msg-bubble');
  if (bubble) {
    bubble.className = 'ai-msg-bubble';
    bubble.textContent = content;
  }
  var container = document.getElementById('aiChatMessages');
  container.scrollTop = container.scrollHeight;
}

function removeAILoading(id) {
  var el = document.getElementById(id);
  if (el) el.remove();
}

function escapeHtml(text) {
  var div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML.replace(/\n/g, '<br>');
}

// 点击面板外部关闭
document.addEventListener('click', function(e) {
  if (!aiState.open) return;
  var panel = document.getElementById('aiChatPanel');
  var fab = document.getElementById('aiFab');
  var menu = document.getElementById('aiModelMenu');
  if (panel && fab && !panel.contains(e.target) && !fab.contains(e.target)) {
    toggleAIChat();
  }
  // 关闭模型菜单
  if (aiState.modelMenuOpen && menu && !menu.contains(e.target) && e.target.id !== 'aiModelBtn') {
    aiState.modelMenuOpen = false;
    menu.style.display = 'none';
  }
});

// ====== 自定义命令（一次性输入，对所有地域的全部云主机执行，不保存） ======

function openCustomCommandModal() {
  var modal = document.getElementById('customCommandModal');
  if (modal) modal.style.display = 'flex';
  renderCredMultiFor(ccCredMulti);  // 渲染凭证多选（默认勾上当前凭证）
}

function closeCustomCommandModal() {
  var modal = document.getElementById('customCommandModal');
  if (modal) modal.style.display = 'none';
  // 清空命令内容（不保存命令，按需求"每次输入不一样"）
  var contentEl = document.getElementById('ccContent');
  if (contentEl) contentEl.value = '';
}

async function executeCustomCommandToAllRegions() {
  var typeEl = document.querySelector('input[name="ccType"]:checked');
  var nameEl = document.getElementById('ccName');
  var contentEl = document.getElementById('ccContent');
  var dirEl = document.getElementById('ccWorkingDir');
  var timeoutEl = document.getElementById('ccTimeout');
  var btn = document.getElementById('ccExecuteBtn');

  var type = typeEl ? typeEl.value : 'RunShellScript';
  var name = nameEl ? nameEl.value.trim() : '';
  var content = contentEl ? contentEl.value : '';
  var workingDir = dirEl ? dirEl.value.trim() : '/root';
  var timeout = timeoutEl ? parseInt(timeoutEl.value, 10) : 60;

  if (!content || !content.trim()) {
    log('❌ 命令内容不能为空', 'error');
    return;
  }
  if (isNaN(timeout) || timeout < 10 || timeout > 86400) {
    log('❌ 超时时间必须在 10~86400 秒之间', 'error');
    return;
  }

  // 命令名不填就给个默认（仅用于日志）
  var finalName = name || ('custom-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));

  // 凭证多选：勾了 N 个账号就逐账号 × 9 地域全部云主机执行
  var credList = credMultiGetSelected(ccCredMulti);
  if (credList.length === 0) {
    log('❌ 请先在弹窗「选择凭证」中勾选至少一个阿里云账号', 'error');
    return;
  }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('✏️ 开始执行自定义命令: [' + finalName + '] type=' + type + '，凭证 ' + credList.length + ' 个（逐账号）× 9个地域全部云主机', 'info');
  log('   命令内容（共 ' + content.length + ' 字符）：\n' + content, 'info');

  // 检查凭证模块
  if (!AliyunClient.hasCredentials()) {
    log('❌ 缺少阿里云 AK/SK 凭证，请先在右上角设置', 'error');
    return;
  }

  // 锁按钮，防止重复点
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 执行中…'; }

  // 立即关闭弹窗，避免挡住操作日志
  closeCustomCommandModal();

  var opts = {
    type: type,
    name: finalName,
    content: content,
    workingDir: workingDir,
    timeout: timeout
  };

  // 多账号必须串行（单例客户端签名实时读 active 凭证，并行会密钥错配）
  var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
  var grand = { success: 0, fail: 0 };
  for (var ci = 0; ci < credList.length; ci++) {
    var pname = credList[ci];
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('▶ [凭证 ' + (ci + 1) + '/' + credList.length + ' ' + pname + '] 开始执行…', 'warn');
    try {
      AliyunClient.useProfile(pname);
      var st = await runCustomCommandForAllRegions(opts, pname);
      grand.success += st.success;
      grand.fail += st.fail;
    } catch (e) {
      log('❌ [凭证 ' + pname + '] 执行异常: ' + (e && e.message || e), 'error');
    }
  }

  // 切回原 active 凭证
  if (originalActive) AliyunClient.useProfile(originalActive);
  renderCredMultiFor(ccCredMulti);

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🏆 自定义命令全部完成（' + credList.length + ' 个凭证）: 成功 ' + grand.success + ' 台，失败 ' + grand.fail + ' 台', grand.fail === 0 ? 'success' : 'warn');
  log('💡 提示：执行结果可在阿里云控制台「服务器运维 → 命令助手 → 执行历史」按账号查看每台机器的输出', 'info');

  if (btn) { btn.disabled = false; btn.textContent = '🚀 执行到全部地域'; }
  // 关掉弹窗（不清空命令内容，让用户看到刚执行的内容）
  closeCustomCommandModal();
}

// 单凭证：加载 9 个地域全部实例并批量下发命令（原 executeCustomCommandToAllRegions 主体）
async function runCustomCommandForAllRegions(opts, pname) {
  // 1) 加载 9 个地域的全部实例（只调用 listInstances，运维类 API 走地域 endpoint 不需要代理）
  var regionIds = activeRegionIds();
  log('🔄 [凭证 ' + pname + '] 加载 9 个地域的实例…', 'info');
  if (!state.regionData) state.regionData = {};

  await Promise.all(regionIds.map(function(rid) {
    return AliyunClient.listInstances(rid, { pageSize: 100 }).then(function(data) {
      if (!state.regionData[rid]) state.regionData[rid] = { name: REGION_INFO[rid], totalCount: 0, error: null, instances: [] };
      var allInsts = data.Instances || [];
      // 如果有更多页，继续翻
      var total = data.TotalCount || allInsts.length;
      var pages = Math.ceil(total / 100);
      if (pages <= 1) {
        state.regionData[rid].instances = allInsts;
        state.regionData[rid].totalCount = total;
      } else {
        // 多页：这里为简化直接拉取每页
        var chain = Promise.resolve(allInsts);
        for (var p = 2; p <= pages; p++) {
          (function(pn) {
            chain = chain.then(function(arr) {
              return AliyunClient.listInstances(rid, { pageSize: 100, pageNumber: pn }).then(function(d2) {
                return arr.concat(d2.Instances || []);
              });
            });
          })(p);
        }
        return chain.then(function(full) {
          state.regionData[rid].instances = full;
          state.regionData[rid].totalCount = total;
        });
      }
    }).catch(function(err) {
      if (!state.regionData[rid]) state.regionData[rid] = { name: REGION_INFO[rid], totalCount: 0, error: null, instances: [] };
      state.regionData[rid].instances = [];
      log('⚠️ 加载 [' + REGION_INFO[rid] + '] 实例失败: ' + (err.message || err), 'warn');
    });
  }));

  // 统计总实例
  var grandTotal = 0;
  var summaryLines = [];
  regionIds.forEach(function(rid) {
    var rd = state.regionData[rid] || {};
    var n = (rd.instances || []).length;
    grandTotal += n;
    if (n > 0) summaryLines.push('  ' + REGION_INFO[rid] + ': ' + n + ' 台');
  });
  log('📊 [凭证 ' + pname + '] 待执行: ' + grandTotal + ' 台', 'info');
  summaryLines.forEach(function(l) { log(l, 'info'); });

  if (grandTotal === 0) {
    return { success: 0, fail: 0 };
  }

  // 2) 对每个地域的实例批量执行自定义命令
  //    【优化】SWAS InvokeCommand 单次支持最多 100 台：每批 100 台只发 1 次请求，
  //    把 600 台从 600 次请求降到 ~6 次/地域，从根上规避 QPS 限流。
  var BATCH_SIZE = 100;        // SWAS InvokeCommand 单次最多 100 台（一次请求覆盖整批）
  var BATCH_DELAY = 400;       // 批间间隔 ms（保守，进一步降 QPS）
  var FALLBACK_BATCH = 20;     // 整批失败时的降级批大小（逐台重试，避免再次限流）
  var totalSuccess = 0, totalFail = 0, totalInvokeIds = [];

  await Promise.all(regionIds.map(async function(rid) {
    var rd = state.regionData[rid];
    var instances = (rd && rd.instances) || [];
    if (instances.length === 0) { log('⚠️ [' + REGION_INFO[rid] + '] 无实例，跳过', 'warn'); return; }

    var batchCount = Math.ceil(instances.length / BATCH_SIZE);
    log('🔄 [' + REGION_INFO[rid] + '] 开始执行 ' + instances.length + ' 台（自动分 ' + batchCount + ' 批，每批最多 ' + BATCH_SIZE + ' 台，单次请求下发）…', 'info');

    // 每 BATCH_SIZE 台一次批量 InvokeCommand（1 次请求覆盖整批）
    for (var i = 0; i < instances.length; i += BATCH_SIZE) {
      var batchIdx = Math.floor(i / BATCH_SIZE) + 1;
      var slice = instances.slice(i, i + BATCH_SIZE);
      var ids = slice.map(function(inst) { return inst.InstanceId; });

      try {
        var data = await AliyunClient.runCommandOnInstance(rid, ids, opts);
        totalSuccess += slice.length;
        var invId = data && data.InvokeId ? data.InvokeId : null;
        if (invId) totalInvokeIds.push(invId);
        if (batchCount > 1) log('   ✅ [' + REGION_INFO[rid] + '] 第 ' + batchIdx + '/' + batchCount + ' 批：' + slice.length + ' 台下发成功（InvokeId ' + invId + '）', 'info');
      } catch (err) {
        // 整批失败（极少数，多为个别实例 ID 异常）→ 降级逐台重试，最大限度保证成功
        log('   ⚠️ [' + REGION_INFO[rid] + '] 第 ' + batchIdx + ' 批整批失败，降级逐台重试：' + (err.message || err), 'warn');
        for (var j = 0; j < slice.length; j += FALLBACK_BATCH) {
          var sub = slice.slice(j, j + FALLBACK_BATCH);
          var subRs = await Promise.all(sub.map(function(inst) {
            return AliyunClient.runCommandOnInstance(rid, [inst.InstanceId], opts).then(function() {
              return { ok: true, instanceId: inst.InstanceId };
            }).catch(function(e) {
              return { ok: false, err: (e && e.message) || String(e), instanceId: inst.InstanceId };
            });
          }));
          subRs.forEach(function(r) {
            if (r.ok) { totalSuccess++; }
            else { totalFail++; log('  ❌ [' + REGION_INFO[rid] + '] ' + r.instanceId + ' 失败: ' + r.err, 'error'); }
          });
        }
      }
      // 批间停顿，避免限流
      if (i + BATCH_SIZE < instances.length) await new Promise(function(r) { setTimeout(r, BATCH_DELAY); });
    }
    log('✅ [' + REGION_INFO[rid] + '] ' + instances.length + ' 台下发完成', 'success');
  }));

  log('🏁 [凭证 ' + pname + '] 完成: 成功 ' + totalSuccess + ' 台，失败 ' + totalFail + ' 台', totalFail === 0 ? 'success' : 'warn');
  if (totalInvokeIds.length > 0) log('📋 InvokeId 示例: ' + totalInvokeIds.slice(0, 3).join(', ') + (totalInvokeIds.length > 3 ? ' …' : ''), 'info');
  return { success: totalSuccess, fail: totalFail };
}

// =====================================================================
// 批量创建命令模板
// =====================================================================
function openCreateCommandModal() {
  var modal = document.getElementById('createCommandModal');
  if (modal) { modal.style.display = 'flex'; initCrCmdRegionCheckboxes(); }
}
function closeCreateCommandModal() {
  var modal = document.getElementById('createCommandModal');
  if (modal) modal.style.display = 'none';
}
function initCrCmdRegionCheckboxes() {
  var container = document.getElementById('crCmdRegionCheckboxes');
  if (!container) return;
  var regionIds = activeRegionIds();
  container.innerHTML = regionIds.map(function(rid) {
    return '<label style="cursor:pointer; font-size:13px;"><input type="checkbox" name="crCmdRegion" value="' + rid + '" checked> ' + REGION_INFO[rid] + '</label>';
  }).join('');
}
function selectAllCrCmdRegions() {
  var cbs = document.querySelectorAll('input[name="crCmdRegion"]');
  for (var i = 0; i < cbs.length; i++) cbs[i].checked = true;
}
function deselectAllCrCmdRegions() {
  var cbs = document.querySelectorAll('input[name="crCmdRegion"]');
  for (var i = 0; i < cbs.length; i++) cbs[i].checked = false;
}
async function batchCreateCommands() {
  var name = document.getElementById('crCmdName').value.trim();
  var typeEl = document.querySelector('input[name="crCmdType"]:checked');
  var type = typeEl ? typeEl.value : 'RunShellScript';
  var content = document.getElementById('crCmdContent').value;
  var desc = document.getElementById('crCmdDesc').value.trim();
  var workingDir = document.getElementById('crCmdWorkingDir').value.trim() || '/root';
  var timeout = parseInt(document.getElementById('crCmdTimeout').value, 10) || 60;
  var btn = document.getElementById('crCmdExecuteBtn');

  if (!name) { log('❌ 命令名称不能为空', 'error'); return; }
  if (!content || !content.trim()) { log('❌ 命令内容不能为空', 'error'); return; }
  if (isNaN(timeout) || timeout < 10 || timeout > 86400) { log('❌ 超时时间必须在 10~86400 秒之间', 'error'); return; }

  var selectedRegions = [];
  var cbs = document.querySelectorAll('input[name="crCmdRegion"]:checked');
  for (var i = 0; i < cbs.length; i++) selectedRegions.push(cbs[i].value);
  if (selectedRegions.length === 0) { log('❌ 请至少选择一个目标地域', 'error'); return; }
  if (!AliyunClient.hasCredentials()) { log('❌ 请先设置阿里云凭证', 'error'); return; }

  if (btn) { btn.disabled = true; btn.textContent = '⏳ 创建中…'; }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📝 批量创建命令: [' + name + '] type=' + type + ' 共 ' + selectedRegions.length + ' 个地域', 'info');

  var totalSuccess = 0, totalFail = 0;
  var createParams = { name: name, type: type, content: content, description: desc, workingDir: workingDir, timeout: timeout };

  for (var j = 0; j < selectedRegions.length; j++) {
    var rid = selectedRegions[j];
    try {
      var result = await AliyunClient.createCommand(rid, createParams);
      totalSuccess++;
      log('  ✅ [' + REGION_INFO[rid] + '] 创建成功 → CommandId=' + (result.CommandId || 'OK'), 'success');
    } catch (err) {
      totalFail++;
      log('  ❌ [' + REGION_INFO[rid] + '] 创建失败: ' + (err.message || err), 'error');
    }
    if (j < selectedRegions.length - 1) await new Promise(function(r) { setTimeout(r, 200); });
  }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📊 批量创建完成: 成功 ' + totalSuccess + ', 失败 ' + totalFail, totalFail === 0 ? 'success' : 'warn');
  log('💡 提示：创建成功后请点击「同步阿里云命令」刷新列表', 'info');
  if (btn) { btn.disabled = false; btn.textContent = '🚀 批量创建命令'; }
  closeCreateCommandModal();
}

// =====================================================================
// 批量删除命令模板
// =====================================================================
var _delCmdState = { commands: {}, selected: {} };
function openDeleteCommandModal() { document.getElementById('deleteCommandModal').style.display = 'flex'; }
function closeDeleteCommandModal() { document.getElementById('deleteCommandModal').style.display = 'none'; _delCmdState = { commands: {}, selected: {} }; }

async function loadDeleteCommandList() {
  var regionIds = activeRegionIds();
  log('🔄 加载所有地域命令列表...', 'info');
  _delCmdState = { commands: {}, selected: {} };
  var container = document.getElementById('delCmdListContainer');
  container.innerHTML = '<p style="color:#999; text-align:center; padding:20px;">⏳ 加载中...</p>';

  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    try {
      var data = await AliyunClient.listCommands(rid);
      _delCmdState.commands[rid] = (data.Commands || []).map(function(c) {
        return { commandId: c.CommandId, name: c.Name || c.CommandId, type: c.Type || 'Shell' };
      });
    } catch (err) {
      _delCmdState.commands[rid] = [];
      log('⚠️ [' + REGION_INFO[rid] + '] 加载失败: ' + err.message, 'warn');
    }
    if (i < regionIds.length - 1) await new Promise(function(r) { setTimeout(r, 200); });
  }
  renderDeleteCommandList();
  log('✅ 命令列表加载完成', 'success');
}

function renderDeleteCommandList() {
  var container = document.getElementById('delCmdListContainer');
  var regionIds = activeRegionIds();
  var html = '', totalCount = 0;
  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    var cmds = _delCmdState.commands[rid] || [];
    totalCount += cmds.length;
    if (cmds.length === 0) continue;
    html += '<div style="margin-bottom:10px;"><strong style="color:' + (REGION_COLORS[rid] || '#333') + ';">' + REGION_INFO[rid] + ' (' + cmds.length + ' 条)</strong></div>';
    for (var j = 0; j < cmds.length; j++) {
      var c = cmds[j];
      var checked = _delCmdState.selected[c.commandId] ? 'checked' : '';
      html += '<label style="display:flex; align-items:center; gap:8px; padding:5px 8px; cursor:pointer; font-size:13px; border-bottom:1px solid #f0f0f0;">' +
        '<input type="checkbox" ' + checked + ' onchange="toggleDelCmdSelect(\'' + c.commandId + '\')"> ' +
        c.name + ' <span style="color:#999; font-size:11px;">(' + c.type + ')</span></label>';
    }
  }
  if (totalCount === 0) html = '<p style="color:#999; text-align:center; padding:20px;">所有地域均无命令模板</p>';
  container.innerHTML = html;
  updateDelCmdBtn();
}

function toggleDelCmdSelect(commandId) {
  if (_delCmdState.selected[commandId]) delete _delCmdState.selected[commandId];
  else _delCmdState.selected[commandId] = true;
  updateDelCmdBtn();
}

function updateDelCmdBtn() {
  var btn = document.getElementById('delCmdBtn');
  var count = Object.keys(_delCmdState.selected).length;
  if (btn) { btn.disabled = count === 0; btn.textContent = count > 0 ? ('🗑️ 删除选中命令 (' + count + ')') : '🗑️ 删除选中命令'; }
}

async function batchDeleteCommands() {
  var selectedIds = Object.keys(_delCmdState.selected);
  if (selectedIds.length === 0) return;
  if (!confirm('确定删除 ' + selectedIds.length + ' 条命令模板？此操作不可恢复！')) return;

  var byRegion = {};
  for (var rid in _delCmdState.commands) {
    var cmds = _delCmdState.commands[rid];
    for (var i = 0; i < cmds.length; i++) {
      if (_delCmdState.selected[cmds[i].commandId]) {
        if (!byRegion[rid]) byRegion[rid] = [];
        byRegion[rid].push(cmds[i].commandId);
      }
    }
  }
  var btn = document.getElementById('delCmdBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 删除中…'; }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🗑️ 批量删除命令: ' + selectedIds.length + ' 条', 'info');
  var totalSuccess = 0, totalFail = 0;
  for (var rid2 in byRegion) {
    var ids = byRegion[rid2];
    for (var j = 0; j < ids.length; j++) {
      try {
        await AliyunClient.deleteCommand(rid2, ids[j]);
        totalSuccess++;
        log('  ✅ [' + REGION_INFO[rid2] + '] 已删除: ' + ids[j], 'success');
      } catch (err) {
        totalFail++;
        log('  ❌ [' + REGION_INFO[rid2] + '] 删除失败: ' + ids[j] + ' - ' + (err.message || err), 'error');
      }
      await new Promise(function(r) { setTimeout(r, 100); });
    }
  }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📊 批量删除完成: 成功 ' + totalSuccess + ', 失败 ' + totalFail, totalFail === 0 ? 'success' : 'warn');
  await loadDeleteCommandList();
  await loadAllRegionCommands();
}

// =====================================================================
// 批量创建防火墙模板
// =====================================================================
var _fwRuleCounter = 0;
function openCreateFirewallModal() {
  var modal = document.getElementById('createFirewallModal');
  if (modal) { modal.style.display = 'flex'; _fwRuleCounter = 0; document.getElementById('createFwName').value = ''; document.getElementById('createFwDesc').value = ''; document.getElementById('createFwRulesContainer').innerHTML = ''; addFwRuleRow(); initCreateFwRegionCheckboxes(); renderCredMultiFor(fwCredMulti); }
}
function closeCreateFirewallModal() { document.getElementById('createFirewallModal').style.display = 'none'; }
function initCreateFwRegionCheckboxes() {
  var container = document.getElementById('createFwRegionCheckboxes');
  if (!container) return;
  var regionIds = activeRegionIds();
  container.innerHTML = regionIds.map(function(rid) {
    return '<label style="cursor:pointer; font-size:13px;"><input type="checkbox" name="createFwRegion" value="' + rid + '" checked> ' + REGION_INFO[rid] + '</label>';
  }).join('');
}
function selectAllCreateFwRegions() {
  var cbs = document.querySelectorAll('input[name="createFwRegion"]');
  for (var i = 0; i < cbs.length; i++) cbs[i].checked = true;
}
function deselectAllCreateFwRegions() {
  var cbs = document.querySelectorAll('input[name="createFwRegion"]');
  for (var i = 0; i < cbs.length; i++) cbs[i].checked = false;
}
function addFwRuleRow() {
  _fwRuleCounter++;
  var container = document.getElementById('createFwRulesContainer');
  var row = document.createElement('div');
  row.className = 'firewall-rule-row';
  row.id = 'fwRuleRow' + _fwRuleCounter;
  row.innerHTML =     '<select data-field="protocol" style="padding:6px; border:1px solid #ccc; border-radius:4px; min-width:80px;">' +
    '<option value="TCP">TCP</option><option value="UDP">UDP</option><option value="TCP+UDP" selected>TCP+UDP</option><option value="ICMP">ICMP</option>' +
    '</select>' +
    '<input type="text" data-field="port" placeholder="端口 (如 80 或 1-65535)" value="1/65535" style="flex:1; min-width:140px; padding:6px; border:1px solid #ccc; border-radius:4px;">' +
    '<input type="text" data-field="cidr" placeholder="来源CIDR" value="0.0.0.0/0" style="flex:1; min-width:120px; padding:6px; border:1px solid #ccc; border-radius:4px;">' +
    '<input type="text" data-field="remark" placeholder="备注" value="全部TCP+UDP" style="flex:1; min-width:80px; padding:6px; border:1px solid #ccc; border-radius:4px;">' +
    '<button class="btn btn-danger" onclick="removeFwRuleRow(\'fwRuleRow' + _fwRuleCounter + '\')" style="font-size:12px; padding:4px 8px;">✕</button>';
  row.style.display = 'flex';
  row.style.gap = '6px';
  row.style.alignItems = 'center';
  row.style.marginBottom = '6px';
  container.appendChild(row);
}
function removeFwRuleRow(rowId) { var row = document.getElementById(rowId); if (row) row.remove(); }
function collectFwRulesFromUI() {
  var rows = document.querySelectorAll('#createFwRulesContainer .firewall-rule-row');
  var rules = [];
  for (var i = 0; i < rows.length; i++) {
    var protocol = rows[i].querySelector('[data-field="protocol"]').value;
    var port = rows[i].querySelector('[data-field="port"]').value.trim();
    var cidr = rows[i].querySelector('[data-field="cidr"]').value.trim();
    var remark = rows[i].querySelector('[data-field="remark"]').value.trim();
    if (!port) continue;
    rules.push({ RuleProtocol: protocol, Port: port, SourceCidrIp: cidr || '0.0.0.0/0', Remark: remark || '' });
  }
  return rules;
}
async function batchCreateFirewallTemplates() {
  var name = document.getElementById('createFwName').value.trim();
  var desc = document.getElementById('createFwDesc').value.trim();
  var rules = collectFwRulesFromUI();
  var btn = document.getElementById('createFwExecuteBtn');

  if (!name) { log('❌ 模板名称不能为空', 'error'); return; }
  if (rules.length === 0) { log('❌ 请至少添加一条防火墙规则', 'error'); return; }

  var selectedRegions = [];
  var cbs = document.querySelectorAll('input[name="createFwRegion"]:checked');
  for (var i = 0; i < cbs.length; i++) selectedRegions.push(cbs[i].value);
  if (selectedRegions.length === 0) { log('❌ 请至少选择一个目标地域', 'error'); return; }
  if (!AliyunClient.hasCredentials()) { log('❌ 请先设置阿里云凭证', 'error'); return; }

  if (btn) { btn.disabled = true; btn.textContent = '⏳ 创建中…'; }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🛡️ 批量创建防火墙: [' + name + '] 共 ' + selectedRegions.length + ' 个地域, ' + rules.length + ' 条规则', 'info');

  var totalSuccess = 0, totalFail = 0;
  for (var j = 0; j < selectedRegions.length; j++) {
    var rid = selectedRegions[j];
    try {
      var result = await AliyunClient.createFirewallTemplate(rid, name, desc, rules);
      totalSuccess++;
      log('  ✅ [' + REGION_INFO[rid] + '] 创建成功 → TemplateId=' + (result.FirewallTemplateId || 'OK'), 'success');
    } catch (err) {
      totalFail++;
      log('  ❌ [' + REGION_INFO[rid] + '] 创建失败: ' + (err.message || err), 'error');
    }
    if (j < selectedRegions.length - 1) await new Promise(function(r) { setTimeout(r, 200); });
  }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📊 批量创建完成: 成功 ' + totalSuccess + ', 失败 ' + totalFail, totalFail === 0 ? 'success' : 'warn');
  log('💡 提示：创建成功后请点击「同步阿里云模板」刷新列表', 'info');
  if (btn) { btn.disabled = false; btn.textContent = '🚀 批量创建模板'; }
  closeCreateFirewallModal();
}

// =====================================================================
// 防火墙一键批量执行：锁定本弹窗的模板（名称+规则）→ 每个地域"有则用、缺则自动建"
// → 应用到该地域全部实例（10台/批，不限数量）。支持凭证多选（逐账号执行）。
// =====================================================================
async function batchExecuteFirewallAll() {
  var name = document.getElementById('createFwName').value.trim();
  var desc = document.getElementById('createFwDesc').value.trim();
  var rules = collectFwRulesFromUI();
  var btn = document.getElementById('createFwExecuteBtn');

  if (!name) { log('❌ 模板名称不能为空', 'error'); return; }
  if (rules.length === 0) { log('❌ 请至少添加一条防火墙规则', 'error'); return; }

  var selectedRegions = [];
  var cbs = document.querySelectorAll('input[name="createFwRegion"]:checked');
  for (var i = 0; i < cbs.length; i++) selectedRegions.push(cbs[i].value);
  if (selectedRegions.length === 0) { log('❌ 请至少选择一个目标地域', 'error'); return; }

  var credList = credMultiGetSelected(fwCredMulti);
  if (credList.length === 0) { log('❌ 请先在「选择凭证」中勾选至少一个阿里云账号', 'error'); return; }
  if (!AliyunClient.hasCredentials()) { log('❌ 请先设置阿里云凭证', 'error'); return; }

  var ok = confirm('🛡️ 防火墙模板批量执行\n\n模板「' + name + '」（' + rules.length + ' 条规则，已锁定）× ' +
    credList.length + ' 个账号 × ' + selectedRegions.length + ' 个地域：\n' +
    '1) 每个地域没有同名模板就自动创建，有则直接复用\n' +
    '2) 然后把模板应用到该地域全部云主机（10台/批，不限数量）\n' +
    '3) 凭证范围（逐账号串行执行）：\n  ' + credList.join('\n  ') + '\n\n确认执行？');
  if (!ok) return;

  if (btn) { btn.disabled = true; btn.textContent = '⏳ 执行中…'; }
  closeCreateFirewallModal();

  // 多账号串行（单例客户端签名实时读 active 凭证，并行会密钥错配）
  var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
  var grand = { tplCreated: 0, tplReused: 0, applyOk: 0, applyFail: 0 };

  for (var ci = 0; ci < credList.length; ci++) {
    var pname = credList[ci];
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('▶ [凭证 ' + (ci + 1) + '/' + credList.length + ' ' + pname + '] 防火墙批量执行开始', 'warn');
    try {
      AliyunClient.useProfile(pname);
      var st = await runFirewallEnsureAndApply(pname, name, desc, rules, selectedRegions);
      grand.tplCreated += st.tplCreated;
      grand.tplReused += st.tplReused;
      grand.applyOk += st.applyOk;
      grand.applyFail += st.applyFail;
    } catch (e) {
      log('❌ [凭证 ' + pname + '] 执行异常: ' + (e && e.message || e), 'error');
    }
  }

  // 切回原 active 凭证
  if (originalActive) AliyunClient.useProfile(originalActive);
  renderCredMultiFor(fwCredMulti);

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🏆 防火墙批量执行全部完成（' + credList.length + ' 个凭证）: 模板新建 ' + grand.tplCreated + ' / 复用 ' + grand.tplReused +
    '，应用成功 ' + grand.applyOk + ' 批，失败 ' + grand.applyFail + ' 批', grand.applyFail === 0 ? 'success' : 'warn');
  if (btn) { btn.disabled = false; btn.textContent = '🚀 批量执行（缺模板自动创建）'; }
}

// 单凭证：逐地域「有模板则复用、缺则创建」→ 加载全部实例 → 批量应用模板
async function runFirewallEnsureAndApply(pname, name, desc, rules, regionIds) {
  var st = { tplCreated: 0, tplReused: 0, applyOk: 0, applyFail: 0 };
  for (var ri = 0; ri < regionIds.length; ri++) {
    var rid = regionIds[ri];
    var rn = REGION_INFO[rid] || rid;
    try {
      // 1) 查该地域是否已有同名模板
      var templateId = null;
      try {
        var lst = await AliyunClient.listFirewallTemplates(rid);
        var templates = (lst && lst.FirewallTemplates) || [];
        for (var ti = 0; ti < templates.length; ti++) {
          if (templates[ti].Name === name) { templateId = templates[ti].FirewallTemplateId; break; }
        }
      } catch (le) {
        log('⚠️ [' + rn + '] 列模板失败（将尝试直接创建）: ' + (le.message || le), 'warn');
      }

      // 2) 缺则自动创建
      if (!templateId) {
        var cr = await AliyunClient.createFirewallTemplate(rid, name, desc, rules);
        templateId = cr && cr.FirewallTemplateId;
        st.tplCreated++;
        log('  🆕 [' + rn + '] 无同名模板，已自动创建 → ' + (templateId || 'OK'), 'success');
      } else {
        st.tplReused++;
        log('  ♻️ [' + rn + '] 已有同名模板，直接复用 → ' + templateId, 'info');
      }
      if (!templateId) { log('❌ [' + rn + '] 未取到模板ID，跳过该地域', 'error'); continue; }

      // 3) 加载该地域全部实例（带翻页，不限 100 台）
      var allInsts = [];
      var pageNum = 1;
      while (true) {
        var data = await AliyunClient.listInstances(rid, { pageSize: 100, pageNumber: pageNum });
        var insts = data.Instances || [];
        allInsts = allInsts.concat(insts);
        var total = data.TotalCount || 0;
        if (pageNum * 100 >= total || insts.length === 0) break;
        pageNum++;
      }
      if (allInsts.length === 0) { log('⚠️ [' + rn + '] 无实例，跳过应用', 'warn'); continue; }

      // 4) 应用模板（ApplyFirewallTemplate 单次上限 10 个 InstanceId）
      var BATCH_SIZE = 10, BATCH_DELAY = 300;
      var batchCount = Math.ceil(allInsts.length / BATCH_SIZE);
      log('  🛡️ [' + rn + '] ' + allInsts.length + ' 台分 ' + batchCount + ' 批应用模板…', 'info');
      for (var b = 0; b < allInsts.length; b += BATCH_SIZE) {
        var batch = allInsts.slice(b, b + BATCH_SIZE).map(function(x) { return x.InstanceId; });
        try {
          var result = await AliyunClient.applyFirewallTemplate(rid, templateId, batch);
          st.applyOk++;
          log('    ✅ 第' + (Math.floor(b / BATCH_SIZE) + 1) + '/' + batchCount + '批 (' + batch.length + '台): TaskId=' + (result.TaskId || 'OK'), 'success');
        } catch (ae) {
          st.applyFail++;
          log('    ❌ 第' + (Math.floor(b / BATCH_SIZE) + 1) + '/' + batchCount + '批 (' + batch.length + '台): ' + (ae.message || ae), 'error');
        }
        if (b + BATCH_SIZE < allInsts.length) await new Promise(function(r) { setTimeout(r, BATCH_DELAY); });
      }
    } catch (re) {
      log('❌ [' + rn + '] 地域执行失败: ' + (re.message || re), 'error');
    }
    if (ri < regionIds.length - 1) await new Promise(function(r) { setTimeout(r, 200); });
  }
  log('🏁 [凭证 ' + pname + '] 地域遍历完成: 模板新建 ' + st.tplCreated + ' / 复用 ' + st.tplReused + '，应用成功 ' + st.applyOk + ' / 失败 ' + st.applyFail, st.applyFail === 0 ? 'success' : 'warn');
  return st;
}

// =====================================================================
// 批量删除防火墙模板
// =====================================================================
var _delFwState = { templates: {}, selected: {} };
function openDeleteFirewallModal() { document.getElementById('deleteFirewallModal').style.display = 'flex'; }
function closeDeleteFirewallModal() { document.getElementById('deleteFirewallModal').style.display = 'none'; _delFwState = { templates: {}, selected: {} }; }

async function loadDeleteFirewallList() {
  var regionIds = activeRegionIds();
  log('🔄 加载所有地域防火墙模板...', 'info');
  _delFwState = { templates: {}, selected: {} };
  var container = document.getElementById('delFwListContainer');
  container.innerHTML = '<p style="color:#999; text-align:center; padding:20px;">⏳ 加载中...</p>';

  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    try {
      var data = await AliyunClient.listFirewallTemplates(rid);
      _delFwState.templates[rid] = (data.FirewallTemplates || []).map(function(t) {
        return { templateId: t.FirewallTemplateId, name: t.Name, description: t.Description || '' };
      });
    } catch (err) {
      _delFwState.templates[rid] = [];
      log('⚠️ [' + REGION_INFO[rid] + '] 加载失败: ' + err.message, 'warn');
    }
    if (i < regionIds.length - 1) await new Promise(function(r) { setTimeout(r, 200); });
  }
  renderDeleteFirewallList();
  log('✅ 防火墙模板列表加载完成', 'success');
}

function renderDeleteFirewallList() {
  var container = document.getElementById('delFwListContainer');
  var regionIds = activeRegionIds();
  var html = '', totalCount = 0;
  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    var tmpls = _delFwState.templates[rid] || [];
    totalCount += tmpls.length;
    if (tmpls.length === 0) continue;
    html += '<div style="margin-bottom:10px;"><strong style="color:' + (REGION_COLORS[rid] || '#333') + ';">' + REGION_INFO[rid] + ' (' + tmpls.length + ' 个)</strong></div>';
    for (var j = 0; j < tmpls.length; j++) {
      var t = tmpls[j];
      var checked = _delFwState.selected[t.templateId] ? 'checked' : '';
      html += '<label style="display:flex; align-items:center; gap:8px; padding:5px 8px; cursor:pointer; font-size:13px; border-bottom:1px solid #f0f0f0;">' +
        '<input type="checkbox" ' + checked + ' onchange="toggleDelFwSelect(\'' + t.templateId + '\')"> ' +
        t.name + (t.description ? ' <span style="color:#999; font-size:11px;">- ' + t.description + '</span>' : '') + '</label>';
    }
  }
  if (totalCount === 0) html = '<p style="color:#999; text-align:center; padding:20px;">所有地域均无防火墙模板</p>';
  container.innerHTML = html;
  updateDelFwBtn();
}

function toggleDelFwSelect(templateId) {
  if (_delFwState.selected[templateId]) delete _delFwState.selected[templateId];
  else _delFwState.selected[templateId] = true;
  updateDelFwBtn();
}

function updateDelFwBtn() {
  var btn = document.getElementById('delFwBtn');
  var count = Object.keys(_delFwState.selected).length;
  if (btn) { btn.disabled = count === 0; btn.textContent = count > 0 ? ('🗑️ 删除选中模板 (' + count + ')') : '🗑️ 删除选中模板'; }
}

async function batchDeleteFirewallTemplates() {
  var selectedIds = Object.keys(_delFwState.selected);
  if (selectedIds.length === 0) return;
  if (!confirm('确定删除 ' + selectedIds.length + ' 个防火墙模板？此操作不可恢复！')) return;

  var byRegion = {};
  for (var rid in _delFwState.templates) {
    var tmpls = _delFwState.templates[rid];
    for (var i = 0; i < tmpls.length; i++) {
      if (_delFwState.selected[tmpls[i].templateId]) {
        if (!byRegion[rid]) byRegion[rid] = [];
        byRegion[rid].push(tmpls[i].templateId);
      }
    }
  }
  var btn = document.getElementById('delFwBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 删除中…'; }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🗑️ 批量删除防火墙模板: ' + selectedIds.length + ' 个', 'info');
  var totalSuccess = 0, totalFail = 0;
  for (var rid2 in byRegion) {
    var ids = byRegion[rid2];
    try {
      await AliyunClient.deleteFirewallTemplates(rid2, ids);
      totalSuccess += ids.length;
      log('  ✅ [' + REGION_INFO[rid2] + '] ' + ids.length + ' 个模板已删除', 'success');
    } catch (err) {
      totalFail += ids.length;
      log('  ❌ [' + REGION_INFO[rid2] + '] 删除失败: ' + (err.message || err), 'error');
    }
    await new Promise(function(r) { setTimeout(r, 200); });
  }
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📊 批量删除完成: 成功 ' + totalSuccess + ', 失败 ' + totalFail, totalFail === 0 ? 'success' : 'warn');
  await loadDeleteFirewallList();
  await loadAllRegionTemplates();
}

// =====================================================================
// 批量重启（按所选地域的所有云主机）
// =====================================================================

/** 把所有所选地域的实例收集成 { regionId, instance }[]  */
async function collectInstancesFromSelectedRegions() {
  if (state.selectedRegions.size === 0) {
    throw new Error('请先在「地域概览」勾选地域（点地域卡片或「全选地域」）');
  }
  if (!state.hasCredentials) throw new Error('请先设置阿里云凭证');
  var regionIds = Array.from(state.selectedRegions);
  // 批量操作前强制翻页重新拉取所选地域全部实例（不依赖缓存，避免地域概览只加载首屏100台导致截断）
  var groups = [];
  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    var rd = state.regionData[rid];
    try {
      var allInsts = [];
      var pageNum = 1;
      var totalCount = 0;
      do {
        var data = await AliyunClient.listInstances(rid, { pageSize: 100, pageNumber: pageNum });
        var insts = (data && data.Instances) || [];
        allInsts = allInsts.concat(insts);
        totalCount = data.TotalCount || allInsts.length;
        pageNum++;
      } while (allInsts.length < totalCount);
      if (!state.regionData[rid]) state.regionData[rid] = { name: REGION_INFO[rid], totalCount: 0, instances: [] };
      state.regionData[rid].instances = allInsts;
      state.regionData[rid].totalCount = totalCount;
      log('  ' + REGION_INFO[rid] + '：拉取 ' + allInsts.length + ' 台', 'info');
    } catch (err) {
      // 翻页拉取失败：若已有缓存则复用缓存兜底，否则跳过该地域
      if (rd && rd.instances && rd.instances.length) {
        log('  ' + REGION_INFO[rid] + '：重新翻页失败，复用缓存 ' + rd.instances.length + ' 台 - ' + err.message, 'warn');
      } else {
        log('  ' + REGION_INFO[rid] + '：拉取失败 - ' + err.message, 'error');
        continue;
      }
    }
    rd = state.regionData[rid];
    // 过滤掉已释放/已过期/正在释放的实例，避免把它们带入退订/重启/重置等批量操作流程
    var activeInsts = [];
    var skippedStates = ['Deleted', 'Released', 'Expired', 'Deleting', 'Releasing'];
    rd.instances.forEach(function(inst) {
      var s = (inst.Status || '').toString();
      if (skippedStates.indexOf(s) >= 0) return;
      activeInsts.push(inst);
    });
    var removed = rd.instances.length - activeInsts.length;
    if (removed > 0) {
      log('  [' + REGION_INFO[rid] + '] 已过滤掉 ' + removed + ' 台（状态为 Deleted/Released/Expired/Deleting/Releasing）', 'info');
    }
    activeInsts.forEach(function(inst) { groups.push({ regionId: rid, instance: inst }); });
  }
  return groups;
}

/**
 * 轻探：每个凭证 × 每个所选地域，用 pageSize=1 拿 TotalCount，汇总真实"多凭证合计"实例数。
 * AliyunClient 单例 → 凭证切换必须串行；每个 (凭证, 地域) 仅 1 次 API 调用。
 * 返回 { totalCount, regionCount, perProfile: { profName: count } }。
 */
async function probeAllProfilesCount(selected) {
  var regionIds = Array.from(state.selectedRegions);
  if (!regionIds.length) return { totalCount: 0, regionCount: 0, perProfile: {} };
  var totalCount = 0;
  var regionHit = {};   // regionId -> true（任一凭证下有实例就算"命中"）
  var perProfile = {};
  for (var i = 0; i < selected.length; i++) {
    var pname = selected[i];
    AliyunClient.useProfile(pname);
    var pCount = 0;
    for (var j = 0; j < regionIds.length; j++) {
      var rid = regionIds[j];
      try {
        var data = await AliyunClient.listInstances(rid, { pageSize: 1, pageNumber: 1 });
        var tc = (data && (data.TotalCount || (data.Instances && data.Instances.length))) || 0;
        // 状态过滤：Deleted/Released/Expired/Deleting/Releasing 不计入"会重启的台数"
        // pageSize=1 拿不到完整列表，只能看当前这 1 台状态；保守取 TotalCount 不再细分。
        pCount += tc;
        if (tc > 0) regionHit[rid] = true;
      } catch (err) {
        log('  ⚠️ 轻探 [' + pname + ' / ' + REGION_INFO[rid] + '] 失败: ' + err.message, 'warn');
      }
    }
    perProfile[pname] = pCount;
    totalCount += pCount;
    log('  🔎 轻探 [' + pname + ']：' + pCount + ' 台', 'info');
  }
  return {
    totalCount: totalCount,
    regionCount: Object.keys(regionHit).length,
    perProfile: perProfile
  };
}

async function batchRebootSelectedRegions() {
  var btn = null;
  try {
    var selected = getSelectedBatchCreds();
    if (selected.length === 0) {
      log('⚠️ 请先在「选择凭证」下拉勾选至少一个阿里云账号', 'warn');
      return;
    }
    if (state.selectedRegions.size === 0) {
      log('⚠️ 请先在「地域概览」勾选地域（点地域卡片或「全选地域」）', 'warn');
      return;
    }

    // 准备：保存原 active 凭证（探查和执行过程中会切换凭证）
    var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;

    // 探一下：对每个所选凭证 × 所选地域，做 pageSize=1 的轻探拿 TotalCount，
    // 真实反映出"6 个凭证合计"的实例数，避免弹窗只显示单凭证的台数误导用户。
    // AliyunClient 是单例 → 凭证切换必须串行。
    var probeStats;
    try {
      probeStats = await probeAllProfilesCount(selected);
    } catch (err) {
      log('⚠️ 轻探失败: ' + err.message + '，已切换到单凭证探测降级', 'warn');
      var probeName = (originalActive && selected.indexOf(originalActive) >= 0) ? originalActive : selected[0];
      AliyunClient.useProfile(probeName);
      var probeGroupsFallback = await collectInstancesFromSelectedRegions();
      probeStats = { totalCount: probeGroupsFallback.length, regionCount: new Set(probeGroupsFallback.map(function(g){return g.regionId;})).size, perProfile: { [probeName]: probeGroupsFallback.length } };
    }
    if (probeStats.totalCount === 0) {
      log('⚠️ 所选地域全部凭证下均为空（合计 0 台），无需重启', 'warn');
      return;
    }
    // 详情字符串：按凭证分行展示实际台数
    var perProfileLines = selected.map(function(p){
      var c = probeStats.perProfile[p] || 0;
      return '  ' + p + '：' + c + ' 台';
    }).join('\n');
    var confirmMsg = '确定要重启「' + probeStats.regionCount + ' 个地域、共 ' + probeStats.totalCount + ' 台云主机」吗？\n\n' +
      '• 操作系统会重启，连接会短暂中断\n' +
      '• 数据不会丢失\n' +
      '• 凭证范围（' + selected.length + ' 个账号，逐账号串行执行）：\n' + perProfileLines + '\n' +
      '• 每账号每批 50 台并发执行（无数量限制）';
    if (!confirm(confirmMsg)) return;

    btn = event && event.target;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 重启中...'; }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('🔁 开始批量重启：' + selected.length + ' 个凭证 × ' + probeStats.regionCount + ' 个地域（合计 ' + probeStats.totalCount + ' 台，按凭证：' + Object.keys(probeStats.perProfile).map(function(p){return p+' '+probeStats.perProfile[p]+'台';}).join(' / ') + '）', 'info');

    var CONCURRENCY = 50;
    var grandTotalSuccess = 0, grandTotalFail = 0;

    // 多账号改为串行执行：AliyunClient 是单例、callAliyunApi 签名时实时读 localStorage 里的 active 凭证，
    // 并行跑多账号会互相覆盖凭证 → 实例ID和密钥错配（The specified InstanceId does not exist）。
    // 串行保证正确性；账号内部仍按地域并行、每地域 50 台/批，速度足够。
    var profileTasks = selected.map(function(pname) {
      return function() { return (async function() {
        AliyunClient.useProfile(pname);
        var groups;
        try { groups = await collectInstancesFromSelectedRegions(); }
        catch (err) { log('  ⚠️ [凭证 ' + pname + '] 拉取实例失败: ' + err.message, 'error'); return; }
        if (groups.length === 0) { log('  ⚪ [凭证 ' + pname + '] 所选地域无实例', 'info'); return; }
        var byRegion = {};
        groups.forEach(function(g){ (byRegion[g.regionId]=byRegion[g.regionId]||[]).push(g); });
        var pTotalSuccess = 0, pTotalFail = 0;
        var regionPromises = Object.keys(byRegion).map(function(rid) {
          var arr = byRegion[rid];
          return (async function() {
            log('  ▶ [' + pname + ' / ' + REGION_INFO[rid] + '] 重启 ' + arr.length + ' 台...', 'info');
            var failed = [];   // 收集失败项，整轮跑完后统一重试（此时网关压力已释放，成功率最高）
            for (var i=0; i<arr.length; i+=CONCURRENCY) {
              var slice = arr.slice(i, i+CONCURRENCY);
              var rs = await Promise.all(slice.map(function(g) {
                return AliyunClient.rebootInstance(g.regionId, g.instance.InstanceId).then(function() {
                  return { ok: true, id: g.instance.InstanceId };
                }).catch(function(err) {
                  return { ok: false, id: g.instance.InstanceId, regionId: g.regionId, err: (err && err.message) || String(err) };
                });
              }));
              rs.forEach(function(r) {
                if (r.ok) pTotalSuccess++;
                else failed.push(r);
              });
              if (i + CONCURRENCY < arr.length) await new Promise(function(r){ setTimeout(r, 200); });
            }
            // 失败项串行重试一轮：AbortError / Failed to fetch 多为并发打爆网关所致，
            // 主批跑完后单台重发几乎都能成功。
            if (failed.length > 0) {
              log('  ♻️ [' + pname + ' / ' + REGION_INFO[rid] + '] ' + failed.length + ' 台失败，冷却 3s 后重试一轮…', 'warn');
              await new Promise(function(r){ setTimeout(r, 3000); });
              var stillFailed = [];
              for (var k = 0; k < failed.length; k++) {
                try {
                  await AliyunClient.rebootInstance(failed[k].regionId, failed[k].id);
                  pTotalSuccess++;
                } catch (e2) {
                  stillFailed.push({ id: failed[k].id, err: (e2 && e2.message) || String(e2) });
                }
                await new Promise(function(r){ setTimeout(r, 250); });
              }
              stillFailed.forEach(function(f) {
                pTotalFail++;
                log('    ❌ ' + pname + ' / ' + f.id + ' 失败: ' + f.err, 'error');
              });
              if (stillFailed.length === 0) log('  ✨ [' + pname + ' / ' + REGION_INFO[rid] + '] 重试全部成功', 'success');
            }
            log('  ✅ [' + pname + ' / ' + REGION_INFO[rid] + '] 完成', 'success');
          })();
        });
        await Promise.all(regionPromises);
        grandTotalSuccess += pTotalSuccess;
        grandTotalFail += pTotalFail;
        log('  📊 [凭证 ' + pname + '] 完成：成功 ' + pTotalSuccess + ' 台，失败 ' + pTotalFail + ' 台', pTotalFail === 0 ? 'success' : 'warn');
      })();
      };
    });
    // 逐账号串行跑
    for (var _pi = 0; _pi < profileTasks.length; _pi++) await profileTasks[_pi]();

    // 切回原 active 凭证（批量过程中 active 被切换过）
    if (originalActive) AliyunClient.useProfile(originalActive);
    renderBatchCredSelect();

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('📊 批量重启总完成：成功 ' + grandTotalSuccess + ' 台，失败 ' + grandTotalFail + ' 台', grandTotalFail === 0 ? 'success' : 'warn');
  } catch (err) {
    log('❌ 批量重启出错: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔁 批量重启'; }
  }
}

// =====================================================================
// 批量退订 / 单实例退订（参考「乾亿益云主机管理平台」的退订按钮设计）
// 使用阿里云 DeleteInstance 释放实例，普通账号即可执行，不依赖 BSS RefundInstance 退款权限
// =====================================================================

// DeleteInstance 错误模式识别（不可释放的锁住，跳过；已释放的跳过）
var UNSUB_LOCKED_PATTERNS = [
  'NoApplicable', 'NotApplicable', 'ExceedRefundQuota', 'ExistUnPaidOrder', 'ExistRefundingOrder',
  'NoRestValue', 'AmbassadorOrderLimit', 'ActivityForbidden', 'CommodityNotSupported', 'ProductCheckError',
  'MissingRefundAmount', 'InvalidPayMethod', 'CannotDeleteInstance', 'RefundFailed', 'NoFullRefund',
  '非全额退款', '非全额退订', '订单未到期', '订单到期', '尚未结算', 'InstanceHasUnsettledBill',
  'PayMethodNotSupported', '请先退订订单'
];

function unsubIsLocked(msg) {
  for (var i = 0; i < UNSUB_LOCKED_PATTERNS.length; i++) {
    if (msg.indexOf(UNSUB_LOCKED_PATTERNS[i]) !== -1) return true;
  }
  return false;
}

function unsubIsSkipped(msg) {
  return msg.indexOf('NotFound') !== -1 || msg.indexOf('InvalidInstance') !== -1 ||
         msg.indexOf('ResourceNotExists') !== -1 || msg.indexOf('不存在') !== -1;
}

// 释放实例（退订）：先尝试 DeleteInstance；若实例运行中则先 StopInstance，等待 5 秒后重试
// 参考「乾亿益云主机管理平台」的释放逻辑，普通账号即可执行，不依赖 BSS RefundInstance 退款权限
async function releaseInstance(regionId, instanceId, status) {
  // 🏆 黄金机硬保护：释放/退订会连公网 IP 一起销毁，黄金机永久禁止走这条路（含批量退订、定时退订）
  try {
    if (window.AliyunClient && AliyunClient.isGoldenInstance && AliyunClient.isGoldenInstance(instanceId)) {
      var gip = (AliyunClient.GOLDEN && AliyunClient.GOLDEN.publicIp) || '118.178.193.66';
      log('  🚫 [' + (REGION_INFO[regionId] || regionId) + '] ' + instanceId + ' 是黄金机，已拒绝释放！黄金机公网 ' + gip + ' 禁止变更、机器禁止退订。', 'error');
      return { ok: false, skipped: 'golden' };
    }
  } catch (e) { /* 守卫异常不应阻断正常流程，但下面的删除仍会执行；仅记录 */ }
  var triedStop = false;
  if (status === 'Running' || status === 'Starting') {
    log('  ⏹️ [' + (REGION_INFO[regionId] || regionId) + '] ' + instanceId + ' 运行中，先停止...', 'info');
    try {
      await AliyunClient.stopInstance(regionId, instanceId);
      triedStop = true;
      await new Promise(function(r) { setTimeout(r, 5000); }); // 等待停机完成
    } catch (err) {
      log('  ⚠️ 停止失败（可能已停止）: ' + ((err && err.message) || err), 'info');
    }
  }
  try {
    await AliyunClient.deleteInstance(regionId, instanceId);
    return { ok: true };
  } catch (err) {
    var msg = (err && err.message) || String(err);
    // 若删除失败是因为未停机，且之前没停过，则补一次停止后重试
    if (!triedStop && /IncorrectInstanceStatus|not stopped|is running|must be stopped|Running|实例未停止|运行中|Stop/i.test(msg)) {
      log('  ⏹️ 删除提示需停机，尝试停止后重试...', 'info');
      await AliyunClient.stopInstance(regionId, instanceId);
      await new Promise(function(r) { setTimeout(r, 5000); });
      await AliyunClient.deleteInstance(regionId, instanceId);
      return { ok: true };
    }
    throw err;
  }
}

// 同步"批量退订"按钮：显示所选地域实例总数，无实例或未设凭证时禁用
function updateBatchUnsubBtn() {
  var btn = document.getElementById('batchUnsubBtn');
  if (!btn) return;
  var total = 0;
  Array.from(state.selectedRegions).forEach(function(rid) {
    var rd = state.regionData[rid];
    if (rd && rd.instances) total += rd.instances.length;
  });
  btn.textContent = '🗑️ 批量退订 (' + total + ')';
  btn.disabled = total === 0 || !state.hasCredentials;
}

// ===== 有界并发退订核心（与后端 scheduled_refund.py 同套方法论）=====
// 目标：提升吞吐又不触发阿里云 Throttling 限流。
//   1) 全局令牌桶：平滑到 ~REFUND_QPS 次/秒，杜绝"一批 50 并发"的突发尖峰
//   2) 并发上限：worker 池最多 REFUND_CONCURRENCY 个在途请求（有界并发）
//   3) 幂等：每个实例固定一个 clientToken，限流重试时复用，绝不会重复退款
//   4) 退避重试：Throttling/ServiceUnavailable 等瞬时错误指数退避重试，复用同一 token
var REFUND_CONCURRENCY = 8;   // 同时最多在途请求数（有界并发上限，runBoundedRefund 使用）
var REFUND_QPS = 8;           // 目标平稳速率（runBoundedRefund 令牌桶使用）

// ====== 退订参数（已对齐 scheduled-refund v3.5：全局有界并发 + 令牌桶限速）======
// 说明：主流入口已改用 refundByRegionParallel(runBoundedRefund)，全局并发≤REFUND_CONCURRENCY、QPS≤REFUND_QPS，
// 通过令牌桶平滑削峰，减少限流触发；单实例限流时短退避重试（400ms 起、封顶 5s、最多 4 次）。
// 下列旧分批参数仅作为 refundByRegionBatched 备用，主流程不再使用。
var REFUND_BATCH_SIZE = 50;        // 每地区每批退订台数（备用）
var REFUND_INTER_BATCH_MS = 3000;  // 每地区批次之间间隔（备用）
var REFUND_PER_INSTANCE_TIMEOUT = 60000; // 单实例退订超时（含重试/退避，毫秒）
var REFUND_MAX_RETRY = 4;          // 限流/瞬时错误退避最大重试次数
var REFUND_BACKOFF_BASE_MS = 400;  // 退避基数：第 1 次 400ms，之后按 2 倍递增
var REFUND_BACKOFF_MAX_MS = 5000;  // 单次退避上限（毫秒）

// 读取已持久化的「已退订 / 不可退」实例 ID 集合（避免跨轮次重复退订）
function loadPersistedRefundSkips() {
  try {
    var raw = localStorage.getItem(REFUND_SKIP_PERSIST_KEY);
    if (raw) {
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch (e) {}
  return new Set();
}

// 保存「已退订 / 不可退」实例 ID 集合到 localStorage（CloudStore 异步兜底）
function savePersistedRefundSkips(set) {
  try {
    var arr = Array.from(set || []);
    localStorage.setItem(REFUND_SKIP_PERSIST_KEY, JSON.stringify(arr));
  } catch (e) {}
}

// 清除持久化的退订跳过记录
function clearPersistedRefundSkips() {
  try { localStorage.removeItem(REFUND_SKIP_PERSIST_KEY); } catch (e) {}
}

// 暴露给 UI：清除本地记录的「已退订/不可退」实例，下一轮重新尝试全部实例
function clearRefundSkipRecords() {
  if (!confirm('🧹 清除退订记录？\n\n将删除本地记录的「已退订/不可退」实例 ID。\n清除后，下一轮退订会重新尝试所有实例（包括之前可能被误判跳过的）。')) return;
  clearPersistedRefundSkips();
  log('🧹 已清除本地退订记录，下一轮将重新尝试全部实例', 'warn');
  var st = document.getElementById('refundSearchStatus');
  if (st) st.innerHTML = '🧹 已清除退订记录';
}

// v2：v1 键名曾被「The resource status error」误持久化为跳过，导致未退订实例被永久跳过，故更换键名丢弃污染数据
var REFUND_SKIP_PERSIST_KEY = 'refunded_or_locked_instance_ids_v2'; // CloudStore 持久化：仅记录【真正成功退订】与【已确认不存在】的实例 ID

// 限流 / 服务瞬时不可用 错误模式（命中则退避重试）
// 重点：阿里云 BSS 账号级限流会返回 "Request was denied due to user flow control."
var REFUND_THROTTLE_PATTERNS = [
  'Throttling', 'Throttling.User', 'ServiceUnavailable', 'InternalError',
  'RequestLimitExceeded', 'SystemBusy', 'TryAgainLater', 'FrequencyLimit',
  'OverFlow', 'Busy', 'Timeout', 'RequestTimeout',
  'flow control', 'FlowControl', 'Too Many Requests', 'too many requests'
];
function isRefundThrottle(msg) {
  for (var i = 0; i < REFUND_THROTTLE_PATTERNS.length; i++) {
    if (msg.indexOf(REFUND_THROTTLE_PATTERNS[i]) !== -1) return true;
  }
  return false;
}

// BSS RefundInstance 不可退订（永久锁定，永不重试）错误模式
// ⚠️ 注意：'The resource status error' / 'resource status error' 已移除！
// 经验证该错误是【可重试的瞬时/状态错误】，并非「永不退订」。之前误归类为锁定并持久化跳过，
// 导致未退订实例被永久跳过（用户反馈「没退过的又跳过」）。现归类为 fail，可重试且不持久化。
var BSS_LOCKED_PATTERNS = [
  'NoApplicable', 'NotApplicable', 'ExceedRefundQuota', 'ExistUnPaidOrder',
  'ExistRefundingOrder', 'NoRestValue', 'AmbassadorOrderLimit', 'ActivityForbidden',
  'CommodityNotSupported', 'ProductCheckError', 'MissingRefundAmount', 'InvalidPayMethod',
  'CannotDeleteInstance', 'RefundFailed', 'NoFullRefund', '非全额退款', '非全额退订',
  '订单未到期', '订单到期', '尚未结算', 'InstanceHasUnsettledBill', 'PayMethodNotSupported',
  '请先退订订单'
];
function classifyRefundErr(msg) {
  for (var i = 0; i < BSS_LOCKED_PATTERNS.length; i++) {
    if (msg.indexOf(BSS_LOCKED_PATTERNS[i]) !== -1) return 'locked';
  }
  if (unsubIsSkipped(msg)) return 'skipped';
  return 'fail';
}

// 令牌桶：take() 在令牌不足时等待补足，保证整体速率 ≤ refillPerSec
function makeTokenBucket(capacity, refillPerSec) {
  var tokens = capacity;
  var last = Date.now();
  return {
    take: function (n) {
      n = n || 1;
      return new Promise(function (resolve) {
        function tick() {
          var now = Date.now();
          var dt = (now - last) / 1000;
          tokens = Math.min(capacity, tokens + dt * refillPerSec);
          last = now;
          if (tokens >= n) { tokens -= n; resolve(); }
          else {
            var wait = (n - tokens) / refillPerSec * 1000 + 5;
            setTimeout(tick, wait);
          }
        }
        tick();
      });
    }
  };
}

// 信号量：限制同时运行的异步任务总数（用于跨地区 RefundInstance 总并发控制）
function makeSemaphore(max) {
  var waiting = [];
  var count = 0;
  return {
    acquire: function () {
      return new Promise(function (resolve) {
        if (count < max) { count++; resolve(); }
        else waiting.push(resolve);
      });
    },
    release: function () {
      count = Math.max(0, count - 1);
      if (waiting.length) { count++; var next = waiting.shift(); next(); }
    }
  };
}

// 单实例退订：令牌桶限速 + 幂等 token + 限流/瞬时错误退避重试
async function refundOneBounded(rid, instanceId, bucket, hooks) {
  // 🏆 黄金机硬保护：退订会连公网 IP 一起销毁，黄金机永久禁止退订。
  //    这里是所有退款路径的收敛点（单台退订 / 批量退订 / 定时退订都走这里），必须拦住。
  try {
    if (window.AliyunClient && AliyunClient.isGoldenInstance && AliyunClient.isGoldenInstance(instanceId)) {
      var gip = (AliyunClient.GOLDEN && AliyunClient.GOLDEN.publicIp) || '118.178.193.66';
      log('  🚫 [' + (REGION_INFO[rid] || rid) + '] ' + instanceId + ' 是黄金机，已拒绝退订！黄金机公网 ' + gip + ' 禁止变更、机器禁止退订。', 'error');
      return { ok: false, id: instanceId, kind: 'locked', err: '黄金机受永久保护，禁止退订' };
    }
  } catch (e) { /* 守卫异常不阻断后续逻辑 */ }
  if (bucket) await bucket.take(1);
  var clientToken = 'wb-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9);
  var maxRetry = REFUND_MAX_RETRY, attempt = 0;
  var regionName = (REGION_INFO[rid] || rid);
  while (true) {
    try {
      var resp = await AliyunClient.refundInstance(rid, instanceId, { clientToken: clientToken });
      var data = (resp && resp.data) || {};
      // 阿里云 BSS 对已退订/不存在的实例返回 Code=ResourceNotExists，但 success=true，
      // 必须显式识别，否则会出现"实例已退完仍显示退订成功"的假成功。
      if (data.Code === 'ResourceNotExists' || data.Code === 'Instance.NotFound' || data.Code === 'InvalidInstanceId.NotFound') {
        return { ok: false, id: instanceId, kind: 'skipped', err: (data.Message || data.Code || '实例已不存在/已退订') };
      }
      return { ok: true, id: instanceId, kind: 'success' };
    } catch (err) {
      var msg = (err && err.message) || String(err);
      var kind = classifyRefundErr(msg);
      // 永久锁定/已退订：不可重试（幂等也无法改变结果），直接返回
      if (kind === 'locked' || kind === 'skipped') return { ok: false, id: instanceId, kind: kind, err: msg };
      // 限流 或 瞬时失败（含 The resource status error）：在重试次数内退避后复用同一 token 重试
      if (attempt >= maxRetry) {
        return { ok: false, id: instanceId, kind: 'fail', err: msg };
      }
      attempt++;
      // 单实例限流退避：本实例等，其他实例继续跑，不全局暂停
      var backoff = Math.min(REFUND_BACKOFF_MAX_MS, REFUND_BACKOFF_BASE_MS * Math.pow(2, attempt)) + Math.floor(Math.random() * 300);
      if (hooks && hooks.onThrottle && attempt <= 2) hooks.onThrottle(regionName, instanceId, attempt, backoff);
      await new Promise(function (r) { setTimeout(r, backoff); });
    }
  }
}

// 有界并发调度：全局令牌桶 + worker 池（并发上限），跨地域统一限速
async function runBoundedRefund(tasks, opts) {
  opts = opts || {};
  var CONCURRENCY = opts.concurrency || REFUND_CONCURRENCY;
  var QPS = opts.qps || REFUND_QPS;
  var bucket = makeTokenBucket(QPS, QPS);
  var total = { success: 0, skipped: 0, locked: 0, fail: 0 };
  if (!tasks.length) return total;
  // 持久化：已退订/不存在的实例记录到本地，避免后续轮次重复调用 API
  var persistedSkips = loadPersistedRefundSkips();
  function markSkip(iid) { persistedSkips.add(iid); }
  var idx = 0, done = 0;
  async function worker() {
    while (idx < tasks.length) {
      var task = tasks[idx++];
      var r = await refundOneBounded(task.rid, task.iid, bucket, {
        onThrottle: function (rn, iid, a, bk) {
          log('   ⏳ [' + rn + '] ' + iid + ' 触发限流，第 ' + a + ' 次退避重试 (' + bk + 'ms)', 'warn');
        }
      });
      var rn2 = REGION_INFO[task.rid] || task.rid;
      if (r.kind === 'skipped') { total.skipped++; markSkip(r.id); log('⚪ [' + rn2 + '] ' + r.id + ': 已退订/不存在，跳过', 'info'); }
      else if (r.kind === 'locked') { total.locked++; log('🔒 [' + rn2 + '] ' + r.id + ': ' + r.err + ' (跳过，不再重试)', 'warn'); }
      else if (r.ok) { total.success++; markSkip(r.id); log('   ✅ [' + rn2 + '] ' + r.id + ' 退订成功', 'success'); }
      else {
        total.fail++; log('❌ [' + rn2 + '] ' + r.id + ': ' + r.err, 'error');
        if (opts.recordFailures) {
          if (!state._failedIds) state._failedIds = [];
          state._failedIds.push({ regionId: task.rid, instanceId: r.id, error: r.err });
        }
      }
      done++;
      if (done % 10 === 0 || done === tasks.length) {
        savePersistedRefundSkips(persistedSkips);
        log('   📊 进度 ' + done + '/' + tasks.length +
          ' (累计 成功' + total.success + ' 跳过' + total.skipped + ' 锁定' + total.locked + ' 失败' + total.fail + ')', 'info');
      }
    }
  }
  var pool = [];
  var n = Math.min(CONCURRENCY, tasks.length);
  for (var w = 0; w < n; w++) pool.push(worker());
  await Promise.all(pool);
  savePersistedRefundSkips(persistedSkips);
  return total;
}

// 按地区分批并行退订（用户定制版）：每个地区独立并发，每地区每批 batchSize 台同时发请求；
// 批间间隔 interBatchMs 毫秒；地区之间并行、互不干扰（无全局信号量/全局 QPS）。
// 若触发阿里云限流，单请求自动指数退避重试（refundOneBounded 内）。
// 仅处理 REGION_INFO 内的地区；单实例带超时（safeApiCall）防卡壳。
// 每个地区独立循环分批（每批 batchSize 台并发退款），地区之间并行、互不干扰（无全局信号量/全局 QPS）。
// opts: { batchSize, interBatchMs, recordFailures, skipProbe }
async function refundByRegionBatched(byRegion, opts) {
  opts = opts || {};
  var batchSize = opts.batchSize || REFUND_BATCH_SIZE;
  var interBatchMs = opts.interBatchMs || REFUND_INTER_BATCH_MS;
  var skipProbe = opts.skipProbe === true;
  var total = { success: 0, skipped: 0, locked: 0, fail: 0 };
  if (!byRegion || !Object.keys(byRegion).length) return total;

  // 只退当前 9 个地区（REGION_INFO 内的）
  var regionIds = Object.keys(byRegion).filter(function (rid) { return REGION_INFO[rid]; });
  if (!regionIds.length) {
    log('   ⚠️ 没有命中的地区（仅处理 ' + activeRegionIds().join('/') + '），跳过', 'warn');
    return total;
  }

  // 加载持久化的「已退订 / 不可退」实例集合，避免跨轮次重复尝试
  var persistedSkips = loadPersistedRefundSkips();
  var persistedCount = persistedSkips.size;
  // 本次运行已成功退订的实例集合，避免同一运行内重复调用
  var refundedThisRun = new Set();

  function markSkip(iid) {
    refundedThisRun.add(iid);
    persistedSkips.add(iid);
  }

  // 单实例退订：互不干扰——不跨地区加锁、不限全局 QPS；仅本实例命中限流时短退避重试，不阻塞同地区其他实例
  async function doRefund(rid, iid) {
    try {
      return await safeApiCall(function () {
        return refundOneBounded(rid, iid, null, {
          onThrottle: function (rn, i, a, bk) {
            if (a <= 2) log('   ⏳ [' + rn + '] ' + i + ' 触发限流，第 ' + a + ' 次退避重试 (' + bk + 'ms)', 'warn');
          }
        });
      }, REFUND_PER_INSTANCE_TIMEOUT);
    } catch (e) {
      return { ok: false, id: iid, kind: 'fail', err: (e && e.message) ? e.message : String(e) };
    }
  }

  async function regionWorker(rid) {
    var arr = (byRegion[rid] || []).slice();
    if (!arr.length) return;
    var regionName = REGION_INFO[rid] || rid;
    var batchNo = 0;
    while (arr.length) {
      batchNo++;
      var batch = arr.splice(0, batchSize);

      var toRefund = [];
      if (skipProbe) {
        // 直接全退：跳过 InquiryPriceRefundInstance 探测，把所有实例加入退订队列
        batch.forEach(function (it) {
          var iid = it.InstanceId || it.instanceId;
          if (refundedThisRun.has(iid) || persistedSkips.has(iid)) {
            total.skipped++;
            log('⚪ [' + regionName + '] ' + iid + '：已记录为退订/不可退，跳过', 'info');
          } else {
            toRefund.push({ iid: iid, item: it });
          }
        });
        log('   🌏 [' + regionName + '] 第 ' + batchNo + ' 批：直接退订 ' + toRefund.length + ' 台（每地区 ' + batchSize + ' 台并发，地区间互不干扰）...', 'info');
      } else {
        // 先探测再退订：默认路径，避免对不可退订实例发请求
        log('   🌏 [' + regionName + '] 第 ' + batchNo + ' 批：探测 ' + batch.length + ' 台...', 'info');
        var probeResults = await Promise.all(batch.map(function (it) {
          var iid = it.InstanceId || it.instanceId;
          if (refundedThisRun.has(iid) || persistedSkips.has(iid)) {
            return { iid: iid, item: it, refundable: false, amount: null, err: '已记录为退订/不可退' };
          }
          return safeApiCall(function () {
            return AliyunClient.probeRefundable(iid);
          }, 60000).then(function (resp) {
            var d = (resp && resp.data) ? resp.data : {};
            var isGone = d.Code === 'ResourceNotExists';
            var dataObj = d.Data || {};
            var amount = dataObj.RefundAmount !== undefined && dataObj.RefundAmount !== '' ? dataObj.RefundAmount :
                         dataObj.ExpectedRefundAmount !== undefined && dataObj.ExpectedRefundAmount !== '' ? dataObj.ExpectedRefundAmount :
                         dataObj.RefundFee !== undefined && dataObj.RefundFee !== '' ? dataObj.RefundFee : null;
            return { iid: iid, item: it, refundable: !isGone && amount !== null, amount: amount, err: null };
          }).catch(function (e) {
            return { iid: iid, item: it, refundable: false, amount: null, err: (e && e.message) ? e.message : String(e) };
          });
        }));

        probeResults.forEach(function (pr) {
          if (refundedThisRun.has(pr.iid) || persistedSkips.has(pr.iid)) {
            total.skipped++;
            markSkip(pr.iid);
            log('⚪ [' + regionName + '] ' + pr.iid + '：已记录为退订/不可退，跳过', 'info');
            return;
          }
          if (!pr.refundable) {
            var kind = classifyRefundErr(pr.err);
            if (kind === 'locked') {
              total.locked++;
              markSkip(pr.iid);
              log('🔒 [' + regionName + '] ' + pr.iid + '：' + pr.err + ' (跳过)', 'warn');
            } else if (kind === 'skipped' || (pr.err && pr.err.indexOf('ResourceNotExists') !== -1)) {
              total.skipped++;
              markSkip(pr.iid);
              log('⚪ [' + regionName + '] ' + pr.iid + '：' + (pr.err || '已不存在/已退订') + ' (跳过)', 'info');
            } else {
              total.skipped++;
              markSkip(pr.iid);
              log('⚪ [' + regionName + '] ' + pr.iid + '：探测不可退订 (' + (pr.err || '无退款金额') + '，跳过)', 'info');
            }
            return;
          }
          toRefund.push(pr);
        });

        if (!toRefund.length) {
          log('   🌏 [' + regionName + '] 第 ' + batchNo + ' 批无可退订实例', 'info');
          savePersistedRefundSkips(persistedSkips);
          if (arr.length) {
            log('   🌏 [' + regionName + '] 本批完成，' + (interBatchMs / 1000) + ' 秒后继续下一批（剩余 ' + arr.length + ' 台）', 'info');
            await new Promise(function (res) { setTimeout(res, interBatchMs); });
          }
          continue;
        }
        log('   🌏 [' + regionName + '] 第 ' + batchNo + ' 批：实际退订 ' + toRefund.length + ' 台（每地区 ' + batchSize + ' 台并发，地区间互不干扰）...', 'info');
      }

      // 并发退订（受全局信号量限制）
      var results = await Promise.all(toRefund.map(function (pr) {
        return doRefund(rid, pr.iid);
      }));

      results.forEach(function (r) {
        if (r.kind === 'skipped') { total.skipped++; markSkip(r.id); log('⚪ [' + regionName + '] ' + r.id + ': 已退订/不存在，跳过', 'info'); }
        else if (r.kind === 'locked') { total.locked++; markSkip(r.id); log('🔒 [' + regionName + '] ' + r.id + ': ' + r.err + ' (跳过)', 'warn'); }
        else if (r.ok) { total.success++; markSkip(r.id); log('   ✅ [' + regionName + '] ' + r.id + ' 退订成功', 'success'); }
        else { total.fail++; log('❌ [' + regionName + '] ' + r.id + ': ' + r.err, 'error'); }
      });

      savePersistedRefundSkips(persistedSkips);

      if (arr.length) {
        log('   🌏 [' + regionName + '] 本批完成，' + (interBatchMs / 1000) + ' 秒后继续下一批（剩余 ' + arr.length + ' 台）', 'info');
        await new Promise(function (res) { setTimeout(res, interBatchMs); });
      }
    }
    log('✅ [' + regionName + '] 该地区退订完成', 'success');
  }

  log('🔄 按地区分批并行退订（互不干扰）：' + regionIds.length + ' 个地区并行，每地区每批 ' + batchSize + ' 台并发、批间 ' + (interBatchMs / 1000) + ' 秒' + (skipProbe ? '；已跳过退款金额探测，直接对所有实例执行 RefundInstance' : '；先探测 InquiryPriceRefundInstance，再执行 RefundInstance') + (persistedCount > 0 ? '；本地已记录 ' + persistedCount + ' 个已退/不可退实例，将自动跳过' : ''), 'warn');
  await Promise.all(regionIds.map(regionWorker));
  savePersistedRefundSkips(persistedSkips);
  return total;
}

// 按地域并行退订（有界并发版）：立即退订 / 定时退订（浏览器内）共用此入口
// opts: { recordFailures, concurrency, qps }
async function refundByRegionParallel(byRegion, opts) {
  opts = opts || {};
  // 加载本地持久化的「已退订/不可退」实例，避免跨轮次重复尝试
  var persistedSkips = loadPersistedRefundSkips();
  var persistedCount = persistedSkips.size;
  var skippedFromPersist = 0;
  // ★兜底(v119)：执行器层再按 excludeMap 过滤一次，防止任何调用方传入未过滤的 byRegion。
  // 立即退订与定时补跑均传 excludeMap；即便源头漏过滤，这里也不会把排除实例加入退订队列。
  var excludeMap = opts.excludeMap || null;
  var skippedFromExclude = 0;
  var tasks = [];
  Object.keys(byRegion).forEach(function (rid) {
    var arr = byRegion[rid] || [];
    if (!arr.length) { log('   🌏 [' + (REGION_INFO[rid] || rid) + '] 无实例，跳过', 'info'); return; }
    var regionName = REGION_INFO[rid] || rid;
    var regionTasks = 0;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      var iid = it.InstanceId || it.instanceId;
      if (excludeMap && excludeMap[iid]) { skippedFromExclude++; continue; } // ★排除实例：绝不退订
      if (persistedSkips.has(iid)) {
        skippedFromPersist++;
        continue;
      }
      tasks.push({ rid: rid, iid: iid });
      regionTasks++;
    }
    log('   🌏 [' + regionName + '] 共 ' + arr.length + ' 台' + (regionTasks < arr.length ? '，过滤掉 ' + (arr.length - regionTasks) + ' 台（排除/已记录）' : '') + '待退订', 'info');
  });
  if (skippedFromExclude > 0) {
    log('🚫 执行器兜底：按排除实例列表拦下 ' + skippedFromExclude + ' 台（不调用退订 API）', 'success');
  }
  if (skippedFromPersist > 0) {
    log('   🧹 本地已记录 ' + persistedCount + ' 台已退订/不可退，其中 ' + skippedFromPersist + ' 台在本轮直接跳过（不调用 API）', 'info');
  }
  if (!tasks.length) {
    if (skippedFromPersist > 0) log('✅ 本轮无新增实例需退订（剩余均已被本地记录为已退/不可退）', 'success');
    return { success: 0, skipped: skippedFromPersist, locked: 0, fail: 0 };
  }
  log('🔄 有界并发退订 ' + tasks.length + ' 台（并发≤' + (opts.concurrency || REFUND_CONCURRENCY) +
    '，速率≤' + (opts.qps || REFUND_QPS) + '/秒，限流自动退避重试）...', 'warn');
  return await runBoundedRefund(tasks, opts);
}

// 通用释放执行器：有界并发 worker-pool + 令牌桶限速 + 单实例退避重试
async function runRefund(groups) {
  var tasks = [];
  groups.forEach(function (g) {
    tasks.push({ rid: g.regionId, iid: g.instance.InstanceId || g.instance.instanceId });
  });
  log('🗑️ ' + tasks.length + ' 台（有界并发≤' + REFUND_CONCURRENCY + '，QPS≤' + REFUND_QPS + '/s，限流单实例退避，已退订自动跳过）', 'warn');
  var total = await runBoundedRefund(tasks, { recordFailures: true });

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
  log('🏁 退订（退款）完成: 成功 ' + total.success + ' 台, 跳过 ' + total.skipped + ' 台, 锁定 ' + total.locked + ' 台, 失败 ' + total.fail + ' 台',
    total.fail === 0 ? 'success' : 'warn');
  if (total.fail > 0) {
    log('⚠️ 失败常见原因：', 'warn');
    log('   • BSS API 仅支持【直销客户】，分销账号无法调用', 'warn');
    log('   • AK/SK 未勾选 AliyunBSSFullAccess 权限', 'warn');
    log('   • 该实例为活动订单/无剩余金额/已到退款期限', 'warn');
  }
  return total;
}


// 批量退订所选地域的所有云主机（按钮参考乾亿益平台的"批量退订 (N)"）
async function batchUnsubscribeSelectedRegions() {
  var btn = null;
  try {
    if (state.selectedRegions.size === 0) { log('⚠️ 请先在「地域概览」勾选地域', 'warn'); return; }
    if (!state.hasCredentials) { log('⚠️ 请先设置阿里云凭证', 'warn'); return; }
    var credList = getSelectedBatchCreds();
    if (credList.length === 0) { log('⚠️ 请先在「选择凭证」下拉勾选至少一个阿里云账号', 'warn'); return; }

    // 探一下：在 active 凭证下确认是否有实例要退订，给用户看一个真实数字
    var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
    var probeName = (originalActive && credList.indexOf(originalActive) >= 0) ? originalActive : credList[0];
    AliyunClient.useProfile(probeName);
    var probeGroups;
    try { probeGroups = await collectInstancesFromSelectedRegions(); }
    catch (err) { log('⚠️ ' + err.message, 'warn'); return; }
    if (probeGroups.length === 0 && credList.length === 1) {
      log('⚠️ 所选地域暂无云主机', 'warn');
      return;
    }
    var probeRegionCount = new Set(probeGroups.map(function(g){ return g.regionId; })).size;
    var confirmMsg = '确定要退订「' + probeRegionCount + ' 个地域、共 ' + probeGroups.length + ' 台云主机」吗？\n\n' +
      '• 退订 = 调用阿里云 BSS RefundInstance 真正退款（需直销客户 + AliyunBSSFullAccess）\n' +
      '• 退款将退回账户/原支付渠道，实例会被释放\n' +
      '• 操作不可逆，实例将被释放，数据不可恢复\n' +
      '• 凭证范围（' + credList.length + ' 个账号，逐账号执行）：\n  ' + credList.join('\n  ') + '\n' +
      '• 每账号全局有界并发≤' + REFUND_CONCURRENCY + '、QPS≤' + REFUND_QPS + '/s、限流自动退避';
    if (!confirm(confirmMsg)) return;

    btn = event && event.target;
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 退订中...'; }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
    log('🗑️ 开始批量退订：' + credList.length + ' 个凭证并发（参考 scheduled-refund：全局有界并发≤' + REFUND_CONCURRENCY + '，QPS≤' + REFUND_QPS + '/s，限流自动退避）', 'warn');

    // 每个凭证独立跑循环：直到该凭证下没有可退订实例，或单轮无任何成功/跳过（避免死循环）
    async function runUnsubscribeLoopForProfile(pname) {
      AliyunClient.useProfile(pname);
      log('▶ [凭证 ' + pname + '] 开始退订...', 'warn');
      var pStats = { success: 0, skipped: 0, locked: 0, fail: 0 };
      var loopRound = 0;
      while (true) {
        loopRound++;
        if (loopRound > 60) { log('  ⚠️ [凭证 ' + pname + '] 已达最大轮次(60)，停止', 'warn'); break; }
        state.selectedRegions.forEach(function(rid) {
          if (state.regionData[rid]) state.regionData[rid].instances = [];
        });
        var groups;
        try { groups = await collectInstancesFromSelectedRegions(); }
        catch (err) { log('  ⚠️ [凭证 ' + pname + '] 拉取失败: ' + err.message, 'warn'); break; }
        if (groups.length === 0) {
          log('  ✅ [凭证 ' + pname + '] 所选地域已无云主机', 'success');
          break;
        }
        var byRegion = {};
        groups.forEach(function(g) {
          if (!byRegion[g.regionId]) byRegion[g.regionId] = [];
          byRegion[g.regionId].push({ InstanceId: g.instance.InstanceId, instanceId: g.instance.InstanceId });
        });
        var regionCount2 = Object.keys(byRegion).length;
        var total = await refundByRegionParallel(byRegion, { recordFailures: true });
        pStats.success += total.success;
        pStats.skipped += total.skipped;
        pStats.locked += total.locked;
        pStats.fail += total.fail;
        log('  📊 [凭证 ' + pname + ' / 第 ' + loopRound + ' 轮] ' + groups.length + ' 台（' + regionCount2 + ' 个地域）→ 成功 ' + total.success + '、跳过 ' + total.skipped + '、锁定 ' + total.locked + '、失败 ' + total.fail,
          total.fail === 0 ? 'success' : 'warn');
        if (total.success === 0 && total.skipped === 0 && groups.length > 0) {
          log('  ⚠️ [凭证 ' + pname + '] 本轮无成功/跳过，停止以避免死循环', 'warn');
          break;
        }
      }
      log('  🏁 [凭证 ' + pname + '] 累计：成功 ' + pStats.success + '、跳过 ' + pStats.skipped + '、锁定 ' + pStats.locked + '、失败 ' + pStats.fail, 'success');
      return pStats;
    }

    // 多账号串行执行（单例客户端签名实时读 active 凭证，并行会密钥错配）
    var allStats = [];
    for (var _ui = 0; _ui < credList.length; _ui++) {
      var _pname = credList[_ui];
      var _st = await runUnsubscribeLoopForProfile(_pname).catch(function(err) {
        log('  ❌ [凭证 ' + _pname + '] 异常: ' + (err && err.message || err), 'error');
        return { success: 0, skipped: 0, locked: 0, fail: 0 };
      });
      allStats.push(_st);
    }
    var grand = allStats.reduce(function(a, s) {
      return { success: a.success + s.success, skipped: a.skipped + s.skipped, locked: a.locked + s.locked, fail: a.fail + s.fail };
    }, { success: 0, skipped: 0, locked: 0, fail: 0 });
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'warn');
    log('🏆 批量退订总完成：成功 ' + grand.success + '、跳过 ' + grand.skipped + '、锁定 ' + grand.locked + '、失败 ' + grand.fail, grand.fail === 0 ? 'success' : 'warn');

    // 切回原 active 凭证
    if (originalActive) AliyunClient.useProfile(originalActive);
    renderBatchCredSelect();
    await refreshAllRegions();
    deselectAllRegions();
    updateBatchUnsubBtn();
  } catch (err) {
    log('❌ 批量退订出错: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; updateBatchUnsubBtn(); }
  }
}

// 单实例退订（按钮参考乾亿益平台实例行的"退订"）
async function unsubscribeSingleInstance(regionId, instanceId) {
  if (!state.hasCredentials) { log('⚠️ 请先设置阿里云凭证', 'warn'); return; }
  // 运行时从已加载实例中查名称，避免把用户数据直接拼进 onclick 属性
  var name = instanceId;
  try {
    var rd = state.regionData[regionId];
    if (rd && rd.instances) {
      for (var k = 0; k < rd.instances.length; k++) {
        if (rd.instances[k].InstanceId === instanceId) { name = rd.instances[k].InstanceName || instanceId; break; }
      }
    }
  } catch (e) {}
  // 🏆 黄金机硬保护：直接拦在确认框之前，避免用户误以为已提交
  try {
    if (window.AliyunClient && AliyunClient.isGoldenInstance && AliyunClient.isGoldenInstance(instanceId)) {
      alert('🚫 该实例是黄金机，禁止退订！\n\n黄金机 ' + instanceId + '\n公网 ' + ((AliyunClient.GOLDEN && AliyunClient.GOLDEN.publicIp) || '118.178.193.66') +
        ' 为固定资产，受永久保护：\n• 禁止退订 / 释放（公网 IP 会一起消失）\n• 禁止重置系统\n• 身份 device_code 永不重置');
      return;
    }
  } catch (e) {}
  if (!confirm('确定要退订实例「' + name + '」(' + instanceId + ') 吗？\n\n' +
      '退订 = 调用阿里云 BSS RefundInstance 真正退款（需直销客户 + AliyunBSSFullAccess）。\n操作不可逆，实例将被释放，数据不可恢复！')) return;

  log('🗑️ 退订实例 ' + name + ' (' + instanceId + ')...', 'warn');
  try {
    var _r = await refundOneBounded(regionId, instanceId, null, {
      onThrottle: function (rn, i, a, bk) { log('   ⏳ [' + rn + '] ' + i + ' 触发限流，第 ' + a + ' 次退避重试 (' + bk + 'ms)', 'warn'); }
    });
    if (_r.kind === 'skipped') log('⚪ ' + name + ': 已退订/不存在，跳过', 'info');
    else if (_r.kind === 'locked') log('🔒 ' + name + ': ' + _r.err + ' (跳过，不可退订)', 'warn');
    else if (_r.ok) log('   ✅ ' + name + ' (' + instanceId + ') 退订成功', 'success');
    else log('❌ ' + name + ' 退订失败: ' + _r.err, 'error');
  } catch (err) {
    var msg = (err && err.message) || String(err);
    if (unsubIsSkipped(msg)) log('⚪ ' + name + ': 已退订/不存在，跳过', 'info');
    else log('❌ ' + name + ' 退订失败: ' + msg, 'error');
  }
  await refreshAllRegions();
  updateBatchUnsubBtn();
}

// =====================================================================
// 批量重置系统为 CentOS-7.9（按所选地域的所有云主机）
// =====================================================================

var RESET_SYSTEM_IMAGE_ID = 'bdde0344f65942f3adce35d421732c87';  // CentOS-7.9 hash
var RESET_SYSTEM_IMAGE_NAME = 'CentOS-7.9';

function openResetSystemModal() {
  if (state.selectedRegions.size === 0) {
    log('⚠️ 请先在「地域概览」勾选地域', 'warn');
    return;
  }
  if (!state.hasCredentials) { log('⚠️ 请先设置凭证', 'warn'); return; }
  var credList = getSelectedBatchCreds();
  if (credList.length === 0) { log('⚠️ 请先在「选择凭证」下拉勾选至少一个阿里云账号', 'warn'); return; }
  var html =
    '<div class="modal-mask" id="resetSystemMask" onclick="if(event.target===this)closeResetSystemModal()">' +
      '<div class="modal-dialog" style="max-width:560px;">' +
        '<div class="modal-header"><h3>♻️ 批量重置系统为 ' + RESET_SYSTEM_IMAGE_NAME + '</h3><button class="modal-close" onclick="closeResetSystemModal()">×</button></div>' +
        '<div class="modal-body" style="max-height:60vh;overflow-y:auto;">' +
          '<div style="background:#fff3cd;border-left:4px solid #ffc107;padding:10px 14px;margin-bottom:14px;border-radius:4px;font-size:13px;color:#856404;">' +
            '<strong>⚠️ 重置系统会清除服务器磁盘数据！</strong><br>' +
            '1. 操作系统会被重装，所有系统盘数据会丢失<br>' +
            '2. 数据盘数据保留但需要重新初始化后才能使用<br>' +
            '3. 如果实例正在运行，系统会自动停机后重置<br>' +
            '4. 完成后需要重新设置密码/SSH 密钥' +
          '</div>' +
          '<div style="background:#f0f8ff;padding:10px 14px;border-radius:4px;font-size:13px;">' +
            '<strong>目标镜像：</strong> ' + RESET_SYSTEM_IMAGE_NAME + ' （ImageId: <code>' + RESET_SYSTEM_IMAGE_ID + '</code>）<br>' +
            '<strong>操作地域：</strong> <span id="resetSystemRegions"></span><br>' +
            '<strong>凭证范围（' + credList.length + ' 个，逐账号执行）：</strong><br><span style="white-space:pre-line;color:var(--primary);">' + credList.join('\n') + '</span>' +
          '</div>' +
          '<div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">' +
            '<button class="btn btn-default" onclick="closeResetSystemModal()">取消</button>' +
            '<button class="btn" style="background:#e91e63;color:#fff;border:none;" id="resetSystemConfirmBtn" onclick="confirmResetSystem()">确认重置</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  var old = document.getElementById('resetSystemMask');
  if (old) old.remove();
  var wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap.firstChild);
  // 展示所选地域
  var sel = Array.from(state.selectedRegions).map(function(rid) { return REGION_INFO[rid] || rid; });
  document.getElementById('resetSystemRegions').textContent = sel.join('、');
  // 异步加载每个地域的实例数
  (async function() {
    var groups;
    try { groups = await collectInstancesFromSelectedRegions(); }
    catch (err) { log('⚠️ ' + err.message, 'warn'); return; }
    document.getElementById('resetSystemRegions').textContent = sel.join('、') + '（共 ' + groups.length + ' 台）';
  })();
}

function closeResetSystemModal() {
  var m = document.getElementById('resetSystemMask');
  if (m) m.remove();
}

async function confirmResetSystem() {
  var btn = document.getElementById('resetSystemConfirmBtn');
  if (!btn) return;
  btn.disabled = true; btn.textContent = '⏳ 重置中...';

  try {
    var selected = getSelectedBatchCreds();
    if (selected.length === 0) {
      log('⚠️ 请先在「选择凭证」下拉勾选至少一个阿里云账号', 'warn');
      btn.disabled = false; btn.textContent = '确认重置';
      return;
    }
    var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
    var probeName = (originalActive && selected.indexOf(originalActive) >= 0) ? originalActive : selected[0];
    AliyunClient.useProfile(probeName);
    var probeGroups;
    try { probeGroups = await collectInstancesFromSelectedRegions(); }
    catch (err) { log('⚠️ ' + err.message, 'warn'); btn.disabled = false; btn.textContent = '确认重置'; return; }
    if (probeGroups.length === 0) { log('⚠️ 所选地域暂无云主机（凭证 ' + probeName + ' 下为空，其他凭证会单独统计）', 'warn'); }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('♻️ 开始批量重置系统为 ' + RESET_SYSTEM_IMAGE_NAME + '：' + selected.length + ' 个凭证（逐账号执行）', 'info');

    var CONCURRENCY = 50;
    var grandTotalSuccess = 0, grandTotalFail = 0, grandStoppedFirst = 0;

    // 多账号串行执行（单例客户端签名实时读 active 凭证，并行会密钥错配 → InstanceId does not exist）
    var profileTasks = selected.map(function(pname) {
      return function() { return (async function() {
        AliyunClient.useProfile(pname);
        var groups;
        try { groups = await collectInstancesFromSelectedRegions(); }
        catch (err) { log('  ⚠️ [凭证 ' + pname + '] 拉取实例失败: ' + err.message, 'error'); return; }
        if (groups.length === 0) { log('  ⚪ [凭证 ' + pname + '] 所选地域无实例', 'info'); return; }
        var byRegion = {};
        groups.forEach(function(g){ (byRegion[g.regionId]=byRegion[g.regionId]||[]).push(g); });
        var pTotalSuccess = 0, pTotalFail = 0, pStoppedFirst = 0;
        var regionPromises = Object.keys(byRegion).map(function(rid) {
          var arr = byRegion[rid];
          // 🏆 黄金机硬保护：批量重置系统不得碰黄金机（会抹掉整机与业务身份）
          if (window.AliyunClient && AliyunClient.filterOutGolden) {
            var fg = AliyunClient.filterOutGolden(arr, function (g) { return g && g.instance; });
            if (fg.blocked.length) {
              log('  🚫 [' + pname + ' / ' + (REGION_INFO[rid] || rid) + '] 已跳过黄金机 ' + fg.blocked.length + ' 台（禁止重置系统）', 'error');
            }
            arr = fg.list;
            if (!arr.length) return;
          }
          return (async function() {
            log('  ▶ [' + pname + ' / ' + REGION_INFO[rid] + '] 重置 ' + arr.length + ' 台...', 'info');
            for (var i=0; i<arr.length; i+=CONCURRENCY) {
              var slice = arr.slice(i, i+CONCURRENCY);
              var rs = await Promise.all(slice.map(function(g) {
                return AliyunClient.resetSystem(g.regionId, g.instance.InstanceId, RESET_SYSTEM_IMAGE_ID).then(function(data) {
                  return { ok: true, id: g.instance.InstanceId, stoppedFirst: !!data.stoppedFirst };
                }).catch(function(err) {
                  return { ok: false, id: g.instance.InstanceId, err: (err && err.message) || String(err) };
                });
              }));
              rs.forEach(function(r) {
                if (r.ok) { pTotalSuccess++; if (r.stoppedFirst) pStoppedFirst++; }
                else { pTotalFail++; log('    ❌ ' + pname + ' / ' + r.id + ' 失败: ' + r.err, 'error'); }
              });
              if (i + CONCURRENCY < arr.length) await new Promise(function(r){ setTimeout(r, 200); });
            }
            log('  ✅ [' + pname + ' / ' + REGION_INFO[rid] + '] 完成', 'success');
          })();
        });
        await Promise.all(regionPromises);
        grandTotalSuccess += pTotalSuccess;
        grandTotalFail += pTotalFail;
        grandStoppedFirst += pStoppedFirst;
        log('  📊 [凭证 ' + pname + '] 完成：成功 ' + pTotalSuccess + ' 台，失败 ' + pTotalFail + ' 台', pTotalFail === 0 ? 'success' : 'warn');
      })();
      };
    });
    // 逐账号串行跑
    for (var _pi2 = 0; _pi2 < profileTasks.length; _pi2++) await profileTasks[_pi2]();

    if (originalActive) AliyunClient.useProfile(originalActive);
    renderBatchCredSelect();

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
    log('📊 批量重置总完成：成功 ' + grandTotalSuccess + ' 台，失败 ' + grandTotalFail + ' 台', grandTotalFail === 0 ? 'success' : 'warn');
    if (grandStoppedFirst > 0) log('  其中 ' + grandStoppedFirst + ' 台是运行中自动停机后再重置的', 'info');
    log('💡 提示：重置后实例会自动启动，可在控制台「服务器运维 → 实例」查看', 'info');
  } catch (err) {
    log('❌ 批量重置出错: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '确认重置'; }
    closeResetSystemModal();
  }
}

/* ============================================================
 * 非锁定辅助：节点抓取诊断 + token 缓存清理
 * （node-extract.js 为锁定文件不可改，这里只加新函数，不触碰锁定逻辑）
 * ============================================================ */

/* 直接打转发器，分别测试多种 token/header 传法，看哪一种能让 admin 正常返回 */
async function zyDiagProxy() {
  var ta = document.getElementById('zyToken');
  var token = (ta && ta.value || '').trim();
  if (!token) { try { token = localStorage.getItem('zy_admin_token') || ''; } catch (e) {} }
  if (!token) {
    var st0 = document.getElementById('zySearchStatus');
    if (st0) st0.innerHTML = '⚠️ 请先在上方输入框填入 admin.zhouyi.top 的 token（不必保存），再点诊断';
    return;
  }
  var ownerEl = document.getElementById('zyOwnerId');
  var ownerId = ((ownerEl && ownerEl.value || '').trim()) || '7695';
  var adv = (typeof readAdvancedFromInputs === 'function') ? readAdvancedFromInputs()
    : { method: 'GET', path: '/api/edgeNode/getEdgeNodeList', query: 'ownerId={ownerId}&isOnline=1' };
  var query = (adv.query || 'ownerId={ownerId}&isOnline=1').replace(/\{ownerId\}/g, encodeURIComponent(ownerId));
  var st = document.getElementById('zySearchStatus');
  if (st) st.innerHTML = '🔬 诊断中：分别测试 header / cookie / header+cookie 三种 token 传法…<br><small>path: ' + (adv.method || 'GET') + ' ' + (adv.path || '/api/edgeNode/getEdgeNodeList') + '?' + query + '</small>';

  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function truncate(s) { var t = String(s || ''); return t.length > 400 ? t.slice(0, 400) + '…（共' + t.length + '字符）' : t; }

  async function tryMode(name, headers) {
    try {
      var resp = await fetch(OCD_SUPABASE_FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + OCD_ANON_KEY },
        body: JSON.stringify({
          token: token,
          headers: headers,
          method: adv.method || 'GET',
          path: (function(p){return String(p||'').replace(/^(https?:\/\/[^\/]+)?\/backend\/api\//,function(m,h){return (h||'')+'/api/';});})(adv.path || '/api/edgeNode/getEdgeNodeList'),
          query: query,
          body: null
        })
      });
      var raw = await resp.text();
      return { name: name, status: resp.status, ok: resp.ok, raw: raw };
    } catch (e) {
      return { name: name, status: 0, ok: false, raw: '前端异常：' + (e.message || e) };
    }
  }

  var results = await Promise.all([
    tryMode('A. 多 header（Authorization/X-Token/x-token/Token）', { 'Authorization': token, 'X-Token': token, 'x-token': token, 'Token': token }),
    tryMode('B. 仅 Cookie（token=你的token）', { 'Cookie': 'token=' + token }),
    tryMode('C. 多 header + Cookie', { 'Authorization': token, 'X-Token': token, 'x-token': token, 'Token': token, 'Cookie': 'token=' + token })
  ]);

  var html = '🔬 <b>诊断结果（三种 token 传法对比）</b><br><small style="color:#666;">哪一种返回 200 / ok:true，就说明 admin 接受那种传法。</small><br>';
  results.forEach(function (r) {
    var color = (r.status === 200 && r.ok) ? '#52c41a' : (r.status >= 400 ? '#ff4d4f' : '#fa8c16');
    html += '<div style="margin:10px 0;border:1px solid #eee;border-radius:6px;overflow:hidden;">' +
      '<div style="background:#f6f8fa;padding:8px 10px;font-weight:600;color:' + color + ';">' + esc(r.name) + ' → HTTP ' + r.status + '</div>' +
      '<pre style="white-space:pre-wrap;word-break:break-all;font-size:12px;background:#fff;padding:8px 10px;margin:0;">' + esc(truncate(r.raw)) + '</pre>' +
      '</div>';
  });
  html += '<small style="color:#666;">解读：<br>' +
    '· 若 A/B/C 全是 500 body error → 转发器能通但 admin 接口路径不对，需要去 F12 抓真实「资源池列表」URL。<br>' +
    '· 若某一种返回 200/ok:true → 抓取按钮本身还是失败的话，说明锁定函数里传 token 的方式需要调整（目前改不了 node-extract.js），但至少我们知道正确方式，可以想别的办法。</small>';
  if (st) st.innerHTML = html;
}

/* 清掉本机缓存的旧 token，强制下次抓取用输入框里的新 token */
function zyClearTokenCache() {
  try { localStorage.removeItem('zy_admin_token'); } catch (e) {}
  var st = document.getElementById('zyTokenStatus');
  if (st) st.innerHTML = '🧹 已清除本机缓存 token（下次抓取优先用输入框中的新 token，或先点「💾 保存凭证」）';
  var ta = document.getElementById('zyToken');
  if (ta) { ta.focus(); ta.style.borderColor = '#1890ff'; }
}

/* ===== 从旧版（本地 webroot）合并回来的函数 ===== */
function _djb2hex(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return ('00000000' + h.toString(16)).slice(-8);
}

function copyExportIp(kind) {
  var id = kind === 'ip' ? 'zyExportIpOnly' : 'zyExportIpPairs';
  var ta = document.getElementById(id);
  if (!ta) return;
  copyTextToClipboardImpl(ta.value);
}

function copyTextToClipboard(btn, text) {
  copyTextToClipboardImpl(text).then(function() {
    var orig = btn.textContent;
    btn.textContent = '✅ 已复制';
    setTimeout(function() { btn.textContent = orig; }, 1500);
  }).catch(function(e) {
    alert('复制失败：' + e.message);
  });
}

function copyTextToClipboardImpl(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise(function(resolve, reject) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); resolve(); }
    catch (e) { reject(e); }
    finally { document.body.removeChild(ta); }
  });
}

async function deleteAllCommands() {
  // 如果尚未加载命令，先同步一次
  var hasLoaded = state.regionCommands && Object.keys(state.regionCommands).length > 0;
  var regionIds = activeRegionIds();
  if (!hasLoaded) {
    log('🔄 尚未加载命令列表，先同步阿里云命令...', 'info');
    await loadAllRegionCommands();
  }

  var allCommands = [];
  for (var i = 0; i < regionIds.length; i++) {
    var rid = regionIds[i];
    var cmds = (state.regionCommands && state.regionCommands[rid]) || [];
    for (var j = 0; j < cmds.length; j++) {
      allCommands.push({ regionId: rid, commandId: cmds[j].commandId, name: cmds[j].name });
    }
  }

  if (allCommands.length === 0) {
    log('❌ 当前没有任何可删除的命令模板', 'error');
    return;
  }

  if (!confirm('⚠️ 危险操作！\n\n确定要一键删除所有地域共 ' + allCommands.length + ' 条命令模板吗？\n此操作不可恢复！')) {
    return;
  }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('🗑️ 一键删除所有命令: 共 ' + allCommands.length + ' 条', 'info');

  var totalSuccess = 0, totalFail = 0;
  for (var k = 0; k < allCommands.length; k++) {
    var item = allCommands[k];
    try {
      await AliyunClient.deleteCommand(item.regionId, item.commandId);
      totalSuccess++;
      log('  ✅ [' + REGION_INFO[item.regionId] + '] 已删除: ' + (item.name || item.commandId), 'success');
    } catch (err) {
      totalFail++;
      log('  ❌ [' + REGION_INFO[item.regionId] + '] 删除失败: ' + (item.name || item.commandId) + ' - ' + (err.message || err), 'error');
    }
    if (k < allCommands.length - 1) await new Promise(function(r) { setTimeout(r, 100); });
  }

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'info');
  log('📊 一键删除完成: 成功 ' + totalSuccess + ', 失败 ' + totalFail, totalFail === 0 ? 'success' : 'warn');

  // 刷新本地命令列表与UI
  state.regionCommands = {};
  updateCmdRegionGrid();
  log('💡 已清空本地命令缓存，如需更新请重新点击「同步阿里云命令」', 'info');
}

function downloadCsv(filename, content) {
  downloadCsvImpl(filename, content);
}

function downloadCsvImpl(filename, content) {
  var blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function() { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 100);
}

function downloadExportCsv() {
  var ta = document.getElementById('zyExportCsv');
  if (!ta) return;
  downloadCsvImpl('node-ips.csv', ta.value);
}

function escapeCsv(v) {
  v = String(v == null ? '' : v);
  if (/[",\n\r]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
  return v;
}

async function exportPublicIpsFromPaste() {
  var ta = document.getElementById('zyPaste');
  var st = document.getElementById('zyIpExportResult');
  if (!ta || !st) return;
  var ids = (typeof parseNodeIds === 'function' ? parseNodeIds(ta.value) : []);
  if (!ids.length) {
    st.innerHTML = '<span style="color:#cf1322;">⚠️ 请先粘贴节点ID</span>';
    return;
  }

  st.innerHTML = '<span style="color:#1677ff;">🔄 正在查询 ' + ids.length + ' 个节点的公网IP...</span>';

  // 1) 先从页面已加载的实例缓存匹配（阿里云 InstanceId）
  var map = {}; // id -> {region, publicIp, innerIp, status, from}
  function recordAliyun(inst, rid) {
    if (!inst || !inst.InstanceId) return;
    var iid = inst.InstanceId;
    if (!map[iid]) {
      map[iid] = {
        region: REGION_INFO[rid] || rid,
        publicIp: inst.PublicIpAddress || '',
        innerIp: inst.InnerIpAddress || '',
        status: inst.Status || '',
        from: 'aliyun-cache'
      };
    }
  }
  Object.keys(state.regionData || {}).forEach(function(rid) {
    var arr = (state.regionData[rid] && state.regionData[rid].instances) || [];
    arr.forEach(function(inst) { recordAliyun(inst, rid); });
  });

  var missing = ids.filter(function(id) { return !map[id]; });
  var adminErrors = [];

  // 2) 未命中则优先调 admin.zhouyi.top 节点详情接口查 IP
  if (missing.length) {
    var concurrency = 3;
    var queue = missing.slice();
    var running = [];
    await new Promise(function(resolve) {
      function next() {
        if (queue.length === 0 && running.length === 0) { resolve(); return; }
        while (queue.length > 0 && running.length < concurrency) {
          var id = queue.shift();
          var p = queryAdminNodeDetail(id).then(function(res) {
            if (res.ok) {
              map[id] = {
                region: res.info.region || '-',
                publicIp: res.info.publicIp || '',
                innerIp: res.info.innerIp || '',
                status: res.info.status || '-',
                from: 'admin:' + res.path,
                probe: res.probe || null,
                _ipSource: res.info._ipSource || ''
              };
            } else {
              adminErrors.push(id + ': ' + res.error);
            }
          }).catch(function(err) {
            adminErrors.push(id + ': ' + (err.message || String(err)));
          });
          p.then(function() { running.splice(running.indexOf(p), 1); next(); });
          running.push(p);
        }
      }
      next();
    });
  }

  // 3) 仍未命中的 fallback 到阿里云 ListInstances（6地域，3并发）
  var stillMissing = ids.filter(function(id) { return !map[id]; });
  if (stillMissing.length) {
    var regionIds = activeRegionIds();
    var concurrency = 3;
    var queue = regionIds.slice();
    var running = [];
    await new Promise(function(resolve) {
      function next() {
        if (queue.length === 0 && running.length === 0) { resolve(); return; }
        while (queue.length > 0 && running.length < concurrency) {
          var rid = queue.shift();
          var p = AliyunClient.listInstances(rid, { pageSize: 100 }).then(function(data) {
            var insts = data.Instances || [];
            insts.forEach(function(inst) { recordAliyun(inst, rid); });
          }).catch(function(err) {
            console.warn('[' + (REGION_INFO[rid] || rid) + '] listInstances failed:', err.message);
          });
          p.then(function() { running.splice(running.indexOf(p), 1); next(); });
          running.push(p);
        }
      }
      next();
    });
  }

  // 4) 汇总结果
  var rows = ids.map(function(id) {
    var m = map[id];
    return {
      id: id,
      region: m ? (m.region || '-') : '-',
      publicIp: m ? (m.publicIp || (m._ipSource ? '(字段:' + m._ipSource + ')' : '无')) : '未查询到',
      innerIp: m ? (m.innerIp || '无') : '未查询到',
      status: m ? (m.status || '-') : '-',
      from: m ? (m.from || '') : '',
      probe: m ? (m.probe || null) : null
    };
  });

  var csvHeader = '节点ID,地域,公网IP,内网IP,状态\n';
  var csvBody = rows.map(function(r) {
    return [r.id, r.region, r.publicIp.replace(/\(字段:[^\)]+\)/g, ''), r.innerIp, r.status].map(escapeCsv).join(',');
  }).join('\n');
  var csv = csvHeader + csvBody;
  var textPairs = rows.map(function(r) { return r.id + ' -> ' + r.publicIp; }).join('\n');
  var ipOnly = rows.map(function(r) { return r.publicIp; }).join('\n');

  var hitCount = ids.length - stillMissing.length;
  var errorTip = '';
  if (adminErrors.length) {
    errorTip = '<div style="margin-top:8px;color:#cf1322;font-size:12px;">⚠️ 后台接口探测失败 ' + adminErrors.length + ' 个。如果全部未命中，请在节点详情页按 F12 抓取真实接口 URL（Method + Path + 参数）后发给我。</div>';
  }

  // 收集探测摘要（调试用，默认折叠）
  var probeDetails = rows.filter(function(r){ return r.probe; }).map(function(r) {
    var pj = r.probe.json ? JSON.stringify(r.probe.json).slice(0, 180) : '空';
    return '<li style="margin:2px 0;font-family:monospace;font-size:11px;">' + escapeHtml(r.id) + ': ' + escapeHtml(r.probe.method + ' ' + r.probe.path) + ' -> HTTP ' + r.probe.status + ' | ' + escapeHtml(pj) + '</li>';
  }).join('');
  var probeHtml = probeDetails ? '<details style="margin-top:8px;font-size:12px;"><summary style="cursor:pointer;color:#666;">查看后台接口探测详情</summary><ul style="margin:4px 0;padding-left:18px;">' + probeDetails + '</ul></details>' : '';

  // 用隐藏 textarea 保存文本；按钮使用 data-action 事件委托，避免 onclick 引号注入
  var html = '<div style="background:#f6ffed;border:1px solid #b7eb8f;padding:12px;border-radius:6px;margin-top:10px;">' +
    '<div style="font-weight:600;margin-bottom:8px;">🌐 查询完成：' + ids.length + ' 个节点，命中 ' + hitCount + ' 个</div>' +
    '<div style="margin-bottom:10px;">' +
    '<button class="btn btn-sm btn-primary zy-export-btn" data-action="copy-ip">📋 复制IP列表</button>' +
    '<button class="btn btn-sm btn-primary zy-export-btn" data-action="copy-pair" style="margin-left:8px;">📋 复制节点ID→IP</button>' +
    '<button class="btn btn-sm btn-primary zy-export-btn" data-action="download-csv" style="margin-left:8px;">⬇️ 下载CSV</button>' +
    '</div>' +
    '<textarea id="zyExportIpOnly" style="display:none;">' + escapeHtml(ipOnly) + '</textarea>' +
    '<textarea id="zyExportIpPairs" style="display:none;">' + escapeHtml(textPairs) + '</textarea>' +
    '<textarea id="zyExportCsv" style="display:none;">' + escapeHtml(csv) + '</textarea>' +
    '<div style="max-height:300px;overflow-y:auto;border:1px solid #eee;background:#fff;">' +
    '<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="background:#f0f0f0;">' +
    '<th style="padding:6px;border:1px solid #ddd;text-align:left;">节点ID</th>' +
    '<th style="padding:6px;border:1px solid #ddd;text-align:left;">地域</th>' +
    '<th style="padding:6px;border:1px solid #ddd;text-align:left;">公网IP</th>' +
    '<th style="padding:6px;border:1px solid #ddd;text-align:left;">内网IP</th>' +
    '<th style="padding:6px;border:1px solid #ddd;text-align:left;">状态</th>' +
    '</tr></thead><tbody>' +
    rows.map(function(r) {
      return '<tr>' +
        '<td style="padding:6px;border:1px solid #eee;font-family:monospace;">' + escapeHtml(r.id) + '</td>' +
        '<td style="padding:6px;border:1px solid #eee;">' + escapeHtml(r.region) + '</td>' +
        '<td style="padding:6px;border:1px solid #eee;color:#1677ff;font-weight:500;">' + escapeHtml(r.publicIp) + '</td>' +
        '<td style="padding:6px;border:1px solid #eee;color:#666;">' + escapeHtml(r.innerIp) + '</td>' +
        '<td style="padding:6px;border:1px solid #eee;">' + escapeHtml(r.status) + '</td>' +
        '</tr>';
    }).join('') +
    '</tbody></table></div>' +
    '<div style="margin-top:8px;color:#666;font-size:12px;">查询顺序：① 页面实例缓存；② admin.zhouyi.top 节点详情接口（自动探测常见路径）；③ 阿里云 ListInstances 兜底。</div>' +
    probeHtml +
    errorTip +
    '</div>';

  st.innerHTML = html;
}

function extractIpFromAdminDetail(data) {
  if (!data || typeof data !== 'object') return {};
  var publicHints = ['public','公网','wan','external','eip','elastic','公网ip','公网ip','ip'];
  var innerHints = ['inner','private','lan','内网','intranet','vpc'];

  var regionKeys = ['region','regionname','noderegion','area','zone','regionid','dc','datacenter'];
  var statusKeys = ['status','nodestatus','networkstatus','state','devicestatus','onlinestatus'];

  var publicIps = [], innerIps = [], unknownIps = [];
  var found = {};

  function isPublicIpKey(k) {
    var kl = k.toLowerCase();
    return publicHints.some(function(h){ return kl.indexOf(h) !== -1; });
  }
  function isInnerIpKey(k) {
    var kl = k.toLowerCase();
    return innerHints.some(function(h){ return kl.indexOf(h) !== -1; });
  }

  function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var v = o[k];
      if (typeof v === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(v)) {
        if (isPublicIpKey(k)) publicIps.push(v);
        else if (isInnerIpKey(k)) innerIps.push(v);
        else unknownIps.push({ key: k, ip: v });
      }
      if (typeof v === 'string') {
        var kl = k.toLowerCase();
        if (!found.region && regionKeys.some(function(pk){ return kl === pk.toLowerCase(); })) found.region = v;
        if (!found.status && statusKeys.some(function(pk){ return kl === pk.toLowerCase(); })) found.status = v;
      }
      if (typeof v === 'object') walk(v);
    }
  }
  walk(data);

  if (publicIps.length) found.publicIp = publicIps[0];
  if (innerIps.length) found.innerIp = innerIps[0];
  if (!found.publicIp && !found.innerIp && unknownIps.length) {
    // 未知字段名的 IP：通常第一个是公网（后台详情页优先展示公网）
    found.publicIp = unknownIps[0].ip;
    found._ipSource = unknownIps[0].key;
  }
  return found;
}

function markRefundedFrontend(iid) { if (iid) __refundedIds.add(iid); }


async function queryAdminNodeDetail(nodeId) {
  var token = '';
  try { token = localStorage.getItem('zy_admin_token') || ''; } catch (e) {}
  if (!token) return { ok: false, error: '未填写 admin.zhouyi.top 登录凭证（token）' };

  // 真实后台是统一网关：POST 到根路径，body 区分业务
  var OCD_SUPABASE_FN = 'https://vgddxxgjcogxcpiycsej.supabase.co/functions/v1/one-click-deploy';
  var upstreamHeaders = { Authorization: token, 'X-Token': token, 'x-token': token, Token: token };
  var userId = ((document.getElementById('zyUserId') || {}).value || '').trim();
  if (userId) upstreamHeaders['X-User-Id'] = userId;

  // 待尝试的 payload：优先用用户高级框填的真实 payload（含 {nodeId} 占位）
  var payloads = [];
  var advRaw = ((document.getElementById('zyDetailPayload') || {}).value || '').trim();
  if (advRaw) {
    var filled = advRaw.replace(/\{nodeId\}/g, nodeId);
    try { payloads.push(JSON.parse(filled)); } catch (e2) { payloads.push(filled); }
  }
  // 默认猜测（统一网关业务名）
  var guesses = [
    { type: 'getEdgeNodeDetail', nodeId: nodeId },
    { type: 'getNodeDetail', nodeId: nodeId },
    { type: 'getNodeInfo', nodeId: nodeId },
    { action: 'getEdgeNodeDetail', nodeId: nodeId },
    { type: 'getEdgeNodeDetail', id: nodeId },
    { type: 'getNodeDetail', id: nodeId }
  ];
  guesses.forEach(function (g) { payloads.push(g); });

  function tryOne(payload) {
    var bodyStr = (typeof payload === 'string') ? payload : JSON.stringify(payload);
    return fetch(OCD_SUPABASE_FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token, headers: upstreamHeaders, method: 'POST', path: '/', query: '', body: bodyStr })
    }).then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, json: j }; }); });
  }

  var lastProbe = null;
  for (var i = 0; i < payloads.length; i++) {
    var sig = (typeof payloads[i] === 'string') ? payloads[i].slice(0, 80) : JSON.stringify(payloads[i]).slice(0, 80);
    var resp = await tryOne(payloads[i]);
    lastProbe = { method: 'POST', path: '/', status: resp.status, json: resp.json, payload: sig };
    if (resp.status >= 200 && resp.status < 300 && resp.json) {
      var ipInfo = extractIpFromAdminDetail(resp.json);
      if (ipInfo.publicIp || ipInfo.innerIp) return { ok: true, path: '/ (POST ' + sig + ')', info: ipInfo, probe: lastProbe };
    }
  }
  var summary = lastProbe && lastProbe.json ? JSON.stringify(lastProbe.json).slice(0, 300) : '无响应';
  return { ok: false, error: '自动探测了 ' + payloads.length + ' 种网关业务 payload，均未返回该节点IP。最后尝试 ' + (lastProbe ? lastProbe.payload + ' -> HTTP ' + lastProbe.status : '无') + '。请在节点详情页 F12 抓取返回 IP 的请求的负载，填到上方输入框（把 nodeId 换成 {nodeId}）。', probe: lastProbe };
}

async function stableClientToken(rid, iid) {
  var key = rid + ':' + iid;
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    try {
      var buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(key));
      var arr = new Uint8Array(buf), hex = '';
      for (var i = 0; i < arr.length; i++) hex += ('0' + arr[i].toString(16)).slice(-2);
      return 'wb-' + hex.slice(0, 16);
    } catch (e) { /* 落到兜底哈希 */ }
  }
  // 兜底（非安全上下文）：稳定确定性哈希，同样保证幂等
  return 'wb-' + _djb2hex(key) + _djb2hex(key.split('').reverse().join(''));
}


/** 节点查实例专用 HTML 转义：不把换行改成 <br>（页面后面另一个 escapeHtml 会这么改，导致复制出来带 <br>） */
function nlEscapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}

/* ============================================================
 * 节点查实例：舟翼云节点ID → 阿里云实例ID（只读查询）
 * 数据链：节点ID →(平台 getEdgeNodeList)公网IP →(阿里云 ListInstances)实例ID
 * - 平台侧走 one-click-deploy 活代理（opauwtkivhjxlijfqaix），token 来自输入框或本地缓存
 * - 阿里云侧遍历所有已保存凭证（串行 useProfile，查完恢复 active），6 地域并发
 * - 不触碰锁定文件、不执行任何变更操作
 * ============================================================ */

/** 解析节点ID文本框 → 去重数组（每行/逗号/空格/分号分隔） */
function nlParseIds(raw) {
  var parts = String(raw || '').split(/[\s,;，；\r\n]+/);
  var seen = {}, out = [];
  parts.forEach(function (s) {
    s = (s || '').trim();
    if (s && !seen[s]) { seen[s] = 1; out.push(s); }
  });
  return out;
}

/** 判断是否为公网 IPv4（支持直接粘贴 IP 反查实例ID） */
function nlIsIPv4(s) {
  var m = String(s || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  return !!m && m.slice(1).every(function (n) { var v = +n; return v >= 0 && v <= 255; });
}

/** 规范化 token：去首尾空白 / Bearer 前缀 / token= 前缀 / 包裹引号（F12 复制 Authorization 头常见形态） */
function nlNormalizeToken(raw) {
  var t = String(raw == null ? '' : raw).trim();
  t = t.replace(/^Bearer\s+/i, '').replace(/^token\s*=\s*/i, '');
  t = t.replace(/^["']+|["']+$/g, '').trim();
  return t;
}

/** 本地预检 JWT：返回错误提示（空串表示格式/有效期无明显问题） */
function nlTokenDiag(token) {
  var t = nlNormalizeToken(token);
  if (!t) return '请先填写 admin.zhouyi.top Token（不必保存）';
  var parts = t.split('.');
  if (parts.length !== 3 || !/^eyJ/.test(t)) {
    return 'Token 格式不对：应是以 eyJ 开头的三段式 JWT；不要带 Bearer 前缀或引号，直接从平台 F12 复制 token 值';
  }
  try {
    var p = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    var d = JSON.parse(decodeURIComponent(escape(atob(p))));
    if (d.exp && Date.now() > d.exp * 1000) {
      var dt = new Date(d.exp * 1000);
      return 'Token 已于 ' + dt.toLocaleString('zh-CN') + ' 过期，请到舟翼云平台重新获取后粘贴';
    }
  } catch (e) { /* 解析失败交给平台判定，不拦住查询 */ }
  return '';
}

/** 从节点列表里找指定 nodeID，返回 {publicIp, innerIp, region, status, stage, matchField} */
function nlFindNode(list, id) {
  var want = String(id || '').trim();
  if (!want) return null;
  var wantL = want.toLowerCase();
  for (var i = 0; i < list.length; i++) {
    var n = list[i] || {};
    // 平台节点对象里的 nodeID 字段：nodeID / nodeId / nodeName；兼容 sn( UUID )/ business_tags.nodeId
    var ids = [n.nodeID, n.nodeId, n.nodeName];
    var bt = n.business_tags || n.businessTags || [];
    for (var b = 0; b < bt.length; b++) { ids.push(bt[b] && bt[b].nodeId); }
    for (var k = 0; k < ids.length; k++) {
      if (ids[k] != null && String(ids[k]).toLowerCase() === wantL) {
        var ip = n.publicIP || n.wan_ip || n.publicIp || '';
        var ips = n.ipInfos || [];
        if (!ip && ips.length && ips[0]) ip = ips[0].wan_ip || '';
        var ifs = n.ifaceInfos || [];
        var innerIp = n.internalIP || (ifs.length && ifs[0] ? ifs[0].iface_ip_v_4 : '') || '';
        return {
          publicIp: String(ip || '').trim(),
          innerIp: String(innerIp || '').trim(),
          region: [n.province, n.city].filter(Boolean).join('/') || '-',
          status: n.status || n.stage || '-',
          stage: n.stage || '-',
          matchField: 'nodeID'
        };
      }
    }
    // 也支持按 sn(UUID) 或 product_serial 匹配
    var serials = [n.sn, n.product_serial, n.product_uuid];
    for (var s = 0; s < serials.length; s++) {
      if (serials[s] && String(serials[s]).toLowerCase() === wantL) {
        var ip2 = n.publicIP || n.wan_ip || n.publicIp || '';
        var ips2 = n.ipInfos || [];
        if (!ip2 && ips2.length && ips2[0]) ip2 = ips2[0].wan_ip || '';
        return {
          publicIp: String(ip2 || '').trim(),
          innerIp: String(n.internalIP || '').trim(),
          region: [n.province, n.city].filter(Boolean).join('/') || '-',
          status: n.status || n.stage || '-', stage: n.stage || '-', matchField: 'sn'
        };
      }
    }
  }
  return null;
}

/** 走 one-click-deploy 活代理拉平台节点列表 */
function nlFetchNodes(ownerId, token) {
  token = nlNormalizeToken(token);
  var FN = 'https://opauwtkivhjxlijfqaix.supabase.co/functions/v1/one-click-deploy';
  var KEY = 'sb_publishable_SM9yvpcOBqvVPH2oGwTmFg_BZ1Lz9Xd';
  var headers = { 'X-Token': token, 'x-token': token, Authorization: token, Token: token };
  return fetch(FN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + KEY },
    body: JSON.stringify({
      token: token, headers: headers, method: 'GET',
      path: '/api/edgeNode/getEdgeNodeList',
      query: 'ownerId=' + encodeURIComponent(ownerId), body: null
    })
  }).then(function (r) {
    return r.text().then(function (t) {
      var j = null; try { j = JSON.parse(t); } catch (e) {}
      if (!r.ok) throw new Error('平台代理 HTTP ' + r.status + (j ? ' ' + JSON.stringify(j).slice(0, 160) : ''));
      return j;
    });
  }).then(function (j) {
    if (!j || j.code !== 0) throw new Error('平台返回异常: ' + JSON.stringify(j).slice(0, 200));
    var d = j.data || {};
    var list = d.list || d.records || d.rows || (Array.isArray(d) ? d : []);
    if (!Array.isArray(list)) throw new Error('平台节点列表格式异常');
    return list;
  });
}

/** 单地域完整翻页（SWAS ListInstances 默认只返回前 100 台，必须按 TotalCount 翻完） */
async function nlListAllInstances(rid, pname, errs) {
  var pageSize = 100;
  var first = await AliyunClient.listInstances(rid, { pageSize: pageSize, pageNumber: 1 });
  var arr = (first && first.Instances) || [];
  var total = (first && first.TotalCount) || arr.length;
  var pages = Math.ceil(total / pageSize);
  if (!isFinite(pages) || pages < 1) pages = 1;
  if (pages > 100) {
    errs && errs.push(pname + '/' + rid + ': 实例页数异常(' + pages + ')，仅扫描前100页');
    pages = 100;
  }
  for (var p = 2; p <= pages; p++) {
    var d = await AliyunClient.listInstances(rid, { pageSize: pageSize, pageNumber: p });
    arr = arr.concat((d && d.Instances) || []);
  }
  return arr;
}

/** 遍历所有已保存凭证 + 全部地域，建 公网IP → {instanceId,region,name,profile} 映射 */
async function nlBuildIpToInstance(onProgress) {
  var map = {};
  var profiles = (window.AliyunClient && typeof AliyunClient.listProfiles === 'function')
    ? AliyunClient.listProfiles() : [];
  profiles = (profiles || []).filter(function (p) { return p && p.name; });
  if (!profiles.length) throw new Error('页面未配置任何阿里云凭证（请先在凭证处添加 AK/SK）');
  // 只读反查用「全部地域」，不受批量操作里的地区启用/禁用开关影响，避免漏掉被临时禁用的地域
  var regionIds = Object.keys(REGION_INFO);
  if (!regionIds.length) regionIds = ['cn-hangzhou','cn-shanghai','cn-guangzhou','cn-shenzhen','cn-beijing','cn-chengdu'];
  var originalActive = (AliyunClient.getActiveProfile() || {}).name || null;
  var total = profiles.length * regionIds.length, done = 0, errs = [], scanned = 0;
  try {
    // 多账号必须串行（单例客户端签名实时读 active 凭证，并行会密钥错配）
    for (var ci = 0; ci < profiles.length; ci++) {
      var pname = profiles[ci].name;
      try {
        AliyunClient.useProfile(pname);
      } catch (e) {
        errs.push(pname + ': 切换凭证失败 ' + (e.message || e));
        done += regionIds.length; if (onProgress) onProgress(done, total); continue;
      }
      // 单账号内地域并发
      await Promise.all(regionIds.map(function (rid) {
        return nlListAllInstances(rid, pname, errs).then(function (arr) {
          scanned += arr.length;
          arr.forEach(function (inst) {
            var pub = inst.PublicIpAddress;
            if (Array.isArray(pub)) pub = pub[0];
            else if (pub && typeof pub === 'object') pub = pub.IpAddress && pub.IpAddress[0];
            pub = String(pub || '').trim();
            if (pub && !map[pub]) {
              map[pub] = {
                instanceId: inst.InstanceId || '',
                region: (typeof REGION_INFO !== 'undefined' && REGION_INFO[rid]) ? REGION_INFO[rid] : rid,
                regionId: rid,
                name: inst.InstanceName || '',
                status: inst.Status || '',
                profile: pname
              };
            }
          });
        }).catch(function (e) {
          errs.push(pname + '/' + rid + ': ' + ((e && e.message) || e));
        }).then(function () { done++; if (onProgress) onProgress(done, total); });
      }));
    }
  } finally {
    if (originalActive) { try { AliyunClient.useProfile(originalActive); } catch (e) {} }
  }
  map.__errs = errs;
  map.__meta = { profiles: profiles.map(function (p) { return p.name; }), regions: regionIds.length, instances: scanned };
  return map;
}

/** 主入口：节点ID → 实例ID */
async function queryNodeToInstance() {
  var btn = document.getElementById('nlQueryBtn');
  var st = document.getElementById('nlProgress');
  var out = document.getElementById('nlResult');
  if (!out) return;
  var ids = nlParseIds((document.getElementById('nlNodeIds') || {}).value || '');
  if (!ids.length) { out.innerHTML = '<span style="color:#cf1322;">⚠️ 请先粘贴舟翼云节点ID，或直接粘贴公网IP（也支持） </span>'; return; }
  var ownerId = (((document.getElementById('nlOwnerId') || {}).value || '').trim()) || '3666';
  var token = nlNormalizeToken(((document.getElementById('nlToken') || {}).value || '').trim()
    || (function () { try { return localStorage.getItem('zy_admin_token') || ''; } catch (e) { return ''; } })());
  var tokenErr = nlTokenDiag(token);
  if (tokenErr) { out.innerHTML = '<span style="color:#cf1322;">⚠️ ' + nlEscapeHtml(tokenErr) + '</span>'; return; }
  // 记住上一次成功通过本地校验的 token（仅本机 localStorage，便于下次免粘贴）
  try { localStorage.setItem('zy_admin_token', token); } catch (e) {}
  if (btn) { btn.disabled = true; btn.textContent = '查询中…'; }
  out.innerHTML = '<span style="color:#1677ff;">🔄 正在从平台拉取 ownerId=' + nlEscapeHtml(ownerId) + ' 的节点列表…</span>';

  var nodeList, ipMap;
  try {
    nodeList = await nlFetchNodes(ownerId, token);
    if (st) st.textContent = '平台节点 ' + nodeList.length + ' 个，正在匹配…';
    // 先把 Id→IP 匹配出来
    var idInfo = {};
    ids.forEach(function (id) {
      var n = nlFindNode(nodeList, id);
      // 平台没有该节点ID但输入本身是 IPv4 → 直接用这个公网IP反查实例ID
      if (!n && nlIsIPv4(id)) {
        n = { publicIp: id, innerIp: '—', region: '—', status: '直接输入IP', stage: '—', matchField: 'ip' };
      }
      idInfo[id] = n;
    });
    var ipsNeeded = ids.filter(function (id) { return idInfo[id] && idInfo[id].publicIp; }).length;
    out.innerHTML = '<span style="color:#1677ff;">✅ 平台匹配 ' + ipsNeeded + '/' + ids.length + ' 个节点有公网IP，正在遍历阿里云凭证反查实例ID（全部地域）…</span>';

    ipMap = await nlBuildIpToInstance(function (done, total) {
      if (st) st.textContent = '阿里云实例扫描 ' + done + '/' + total + '（账号×地域）…';
    });

    var rows = ids.map(function (id) {
      var n = idInfo[id];
      var m = n && n.publicIp ? ipMap[n.publicIp] : null;
      var reason = '';
      if (!n) reason = '平台未找到该节点ID';
      else if (!n.publicIp) reason = '平台节点无公网IP';
      else if (!m) reason = '阿里云实例中未找到该IP';
      return {
        id: id,
        publicIp: n ? (n.publicIp || '—') : '—',
        innerIp: n ? (n.innerIp || '—') : '—',
        region: n ? n.region : '—',
        nodeStatus: n ? n.status : '—',
        instanceId: m ? m.instanceId : '—',
        instanceName: m ? m.name : '',
        irRegion: m ? m.region : '',
        profile: m ? m.profile : '',
        matched: !!m,
        reason: reason
      };
    });

    var hit = rows.filter(function (r) { return r.matched; }).length;
    var csv = '节点ID,实例ID,公网IP,内网IP,地域,节点状态,阿里云账号,实例名称,备注\n'
      + rows.map(function (r) {
        return [r.id, r.instanceId, r.publicIp, r.innerIp, r.region, r.nodeStatus, r.profile, r.instanceName, r.reason].map(escapeCsv).join(',');
      }).join('\n');
    var pairs = rows.map(function (r) { return r.id + ' -> ' + (r.instanceId === '—' ? '未找到' : r.instanceId); }).join('\n');
    var instOnly = rows.filter(function (r) { return r.matched; }).map(function (r) { return r.instanceId; }).join('\n');

    var meta = ipMap.__meta || {};
    var scanTip = '<div style="margin-top:8px;font-size:12px;color:#666;">扫描范围：阿里云账号 ' + nlEscapeHtml((meta.profiles || []).join('、') || '—')
      + '；地域 ' + (meta.regions || 0) + ' 个；实例 ' + (meta.instances || 0) + ' 台（已按 TotalCount 翻完所有页）。</div>';
    if (!meta.profiles || !meta.profiles.length) {
      scanTip += '<div style="margin-top:4px;font-size:12px;color:#cf1322;">⚠️ 当前页面未配置任何阿里云凭证，请先在凭证管理中添加目标账号的 AK/SK。</div>';
    } else if (hit === 0 && ids.some(function (id) { return idInfo[id] && idInfo[id].publicIp; })) {
      scanTip += '<div style="margin-top:4px;font-size:12px;color:#cf1322;">⚠️ 未命中：如果目标实例所属账号不在上面「扫描范围」里，请把该账号 AK/SK 加到页面凭证后重查；也可直接粘贴公网IP单独反查。</div>';
    }
    var errTip = '';
    if (ipMap.__errs && ipMap.__errs.length) {
      errTip = '<div style="margin-top:6px;font-size:12px;color:#cf1322;">⚠️ 部分地域扫描失败 ' + ipMap.__errs.length
        + ' 项：<details style="display:inline;"><summary style="cursor:pointer;">展开明细</summary><ul style="padding-left:18px;">'
        + ipMap.__errs.slice(0, 20).map(function (e) { return '<li>' + nlEscapeHtml(e) + '</li>'; }).join('') + '</ul></details></div>';
    }

    var html = '<div style="background:#f6ffed;border:1px solid #b7eb8f;padding:12px;border-radius:6px;">'
      + '<div style="font-weight:600;margin-bottom:8px;">✅ 查询完成：' + ids.length + ' 个节点，命中实例ID ' + hit + ' 个</div>'
      + '<div style="margin-bottom:10px;">'
      + '<button class="btn btn-sm btn-primary nl-copy" data-k="pairs" style="margin-right:6px;">📋 复制 节点ID→实例ID</button>'
      + '<button class="btn btn-sm btn-primary nl-copy" data-k="inst">📋 复制实例ID列表</button>'
      + '<button class="btn btn-sm btn-primary nl-csv" style="margin-left:6px;">⬇️ 下载CSV</button>'
      + '</div>'
      + '<textarea id="nlOutPairs" style="display:none;">' + nlEscapeHtml(pairs) + '</textarea>'
      + '<textarea id="nlOutInst" style="display:none;">' + nlEscapeHtml(instOnly) + '</textarea>'
      + '<textarea id="nlOutCsv" style="display:none;">' + nlEscapeHtml(csv) + '</textarea>'
      + '<div style="max-height:360px;overflow:auto;border:1px solid #eee;background:#fff;">'
      + '<table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="background:#f0f0f0;">'
      + ['节点ID','实例ID','公网IP','内网IP','地域','节点状态','阿里云账号','备注'].map(function (h) {
          return '<th style="padding:6px;border:1px solid #ddd;text-align:left;">' + h + '</th>';
        }).join('') + '</tr></thead><tbody>'
      + rows.map(function (r) {
          return '<tr>'
            + '<td style="padding:6px;border:1px solid #eee;font-family:monospace;">' + nlEscapeHtml(r.id) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;font-family:monospace;color:' + (r.matched ? '#1677ff' : '#999') + ';font-weight:' + (r.matched ? '600' : '400') + ';">' + nlEscapeHtml(r.instanceId) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;">' + nlEscapeHtml(r.publicIp) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;color:#666;">' + nlEscapeHtml(r.innerIp) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;">' + nlEscapeHtml(r.region) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;">' + nlEscapeHtml(r.nodeStatus) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;">' + nlEscapeHtml(r.profile) + '</td>'
            + '<td style="padding:6px;border:1px solid #eee;color:' + (r.matched ? '#52c41a' : '#cf1322') + ';">' + nlEscapeHtml(r.reason || '命中') + '</td>'
            + '</tr>';
        }).join('')
      + '</tbody></table></div>'
      + '<div style="margin-top:8px;color:#666;font-size:12px;">来源：节点ID→IP 来自舟翼云平台 getEdgeNodeList（也支持直接粘贴IP）；IP→实例ID 来自阿里云 ListInstances（按公网IP匹配）。</div>'
      + scanTip + errTip + '</div>';

    out.innerHTML = html;
    if (st) st.textContent = '';
    // 事件委托绑定复制/下载
    var root = out;
    root.querySelectorAll('.nl-copy').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-k');
        var el = document.getElementById(k === 'pairs' ? 'nlOutPairs' : 'nlOutInst');
        var orig = b.textContent;
        copyTextToClipboardImpl(el ? el.value : '').then(function () {
          b.textContent = '✅ 已复制'; setTimeout(function () { b.textContent = orig; }, 1500);
        }).catch(function (e) { alert('复制失败：' + e.message); });
      });
    });
    root.querySelector('.nl-csv').addEventListener('click', function () {
      downloadCsvImpl('节点查实例_' + new Date().toISOString().slice(0,10) + '.csv', document.getElementById('nlOutCsv').value);
    });
  } catch (e) {
    var msg = (e && e.message) || String(e);
    var hint = /not even a token|invalid token|token.*格式/i.test(msg)
      ? '　👉 若从 F12 的 Authorization 头复制，请只粘贴 token 值本身（页面已自动去掉 Bearer 前缀；仍失败说明 token 串不完整，请重新复制）' : '';
    out.innerHTML = '<span style="color:#cf1322;">❌ 查询失败：' + nlEscapeHtml(msg) + '</span>'
      + (hint ? '<div style="color:#cf1322;font-size:12px;margin-top:6px;">' + nlEscapeHtml(hint) + '</div>' : '');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔍 查询实例ID'; }
  }
}

// 节点查实例：页面加载时回填上次保存的 token（仅填输入框，不自动发起查询）
(function () {
  try {
    var el = document.getElementById('nlToken');
    if (el && !el.value) el.value = nlNormalizeToken(localStorage.getItem('zy_admin_token') || '');
  } catch (e) {}
})();

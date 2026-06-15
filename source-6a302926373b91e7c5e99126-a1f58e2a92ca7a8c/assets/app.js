/* ================================================================
   NexPlay Portal — Application Logic
   Supabase Auth · Realtime · XP System · Admin Engine
   ================================================================ */

'use strict';

// ---------------------------------------------------------------
// 1. CONFIGURATION & CLIENT BOOTSTRAP
// ---------------------------------------------------------------
const cfg = window.NEXPLAY_CONFIG || {};
if (!cfg.supabaseUrl || cfg.supabaseUrl === 'https://wyrbyaqpeylgffvrmsic.supabase.co') {
  document.body.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0c0c0e;color:#ff9800;font-family:monospace;padding:24px;text-align:center;flex-direction:column;gap:16px;">
      <div style="font-size:32px">⚠️</div>
      <div style="font-size:18px;font-weight:700">NexPlay: Supabase Not Configured</div>
      <div style="color:#8888aa;max-width:420px;line-height:1.6">
        Open <code style="color:#00bcd4">assets/nexplay.config.js</code> and replace the placeholder
        <code>supabaseUrl</code> and <code>supabaseAnonKey</code> values with your Supabase project credentials.
      </div>
      <div style="color:#55556a;font-size:12px">Supabase Dashboard → Project Settings → API</div>
    </div>`;
  throw new Error('NexPlay: Supabase credentials not configured.');
}

const { createClient } = window.supabase;
const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
  realtime: { params: { eventsPerSecond: 10 } },
});

// ---------------------------------------------------------------
// 2. APP STATE
// ---------------------------------------------------------------
let currentUser = null;
let currentProfile = null;
let activeGameSlug = null;
let chatChannel = null;
let presenceChannel = null;
let noticeChannel = null;
let profileChannel = null;
const onlinePlayers = new Map();

// ---------------------------------------------------------------
// 3. DOM REFERENCES
// ---------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const authGate      = $('#auth-gate');
const appShell      = $('#app-shell');
const gameViewport  = $('#game-viewport');
const adminModal    = $('#admin-modal');

// Auth
const tabLogin      = $('#tab-login');
const tabSignup     = $('#tab-signup');
const formLogin     = $('#form-login');
const formSignup    = $('#form-signup');
const authError     = $('.auth-error');
const authSuccess   = $('.auth-success');

// Header
const headerNotice  = $('#header-notice');
const profileName   = $('#profile-username');
const profilePid    = $('#profile-pid');
const profileAvatar = $('#profile-avatar');
const levelBadge    = $('#level-badge');
const xpFill        = $('#xp-fill');
const xpCurrent     = $('#xp-current');
const xpNext        = $('#xp-next');
const adminBtn      = $('#admin-btn');

// Chat
const chatMessages  = $('#chat-messages');
const chatInput     = $('#chat-input');
const chatSendBtn   = $('#chat-send-btn');

// Viewport
const gameFrame     = $('#game-frame');
const viewportTitle = $('#viewport-game-title');
const xpToast       = $('#viewport-xp-toast');

// Online players
const onlineStrip   = $('#online-strip');

// Level-up toast
const levelupToast  = $('#levelup-toast');

// ---------------------------------------------------------------
// 4. AUTH STATE MACHINE
// ---------------------------------------------------------------
async function initAuth() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    await onSignedIn(session.user);
  } else {
    showAuthGate();
  }

  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session) {
      await onSignedIn(session.user);
    } else if (event === 'SIGNED_OUT') {
      onSignedOut();
    }
  });
}

async function onSignedIn(user) {
  currentUser = user;

  // Load profile
  const { data: profile, error } = await sb
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !profile) {
    showAuthError('Profile not found. Please try signing in again.');
    await sb.auth.signOut();
    return;
  }

  // Enforce ban
  if (profile.is_banned) {
    showAuthError('Your account has been suspended. Contact support.');
    await sb.auth.signOut();
    return;
  }

  currentProfile = profile;
  showLobby();
}

function onSignedOut() {
  currentUser = null;
  currentProfile = null;
  activeGameSlug = null;
  teardownRealtime();
  showAuthGate();
}

// ---------------------------------------------------------------
// 5. AUTH FORMS
// ---------------------------------------------------------------
tabLogin.addEventListener('click', () => switchTab('login'));
tabSignup.addEventListener('click', () => switchTab('signup'));

function switchTab(tab) {
  tabLogin.classList.toggle('active', tab === 'login');
  tabSignup.classList.toggle('active', tab === 'signup');
  formLogin.classList.toggle('hidden', tab !== 'login');
  formSignup.classList.toggle('hidden', tab !== 'signup');
  hideAuthMessages();
}

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email    = $('#login-email').value.trim();
  const password = $('#login-password').value;
  setAuthLoading(true);
  hideAuthMessages();

  const { error } = await sb.auth.signInWithPassword({ email, password });
  setAuthLoading(false);

  if (error) {
    showAuthError(error.message);
  }
});

formSignup.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#signup-username').value.trim().toLowerCase();
  const email    = $('#signup-email').value.trim();
  const password = $('#signup-password').value;

  if (username.length < 3 || username.length > 20) {
    showAuthError('Username must be 3–20 characters.');
    return;
  }
  if (!/^[a-z0-9_]+$/.test(username)) {
    showAuthError('Username: lowercase letters, numbers, underscores only.');
    return;
  }

  setAuthLoading(true);
  hideAuthMessages();

  // Check username uniqueness before signup
  const { data: existing } = await sb
    .from('profiles')
    .select('username')
    .eq('username', username)
    .maybeSingle();

  if (existing) {
    setAuthLoading(false);
    showAuthError('That username is already taken.');
    return;
  }

  const { error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { username } },
  });

  setAuthLoading(false);

  if (error) {
    showAuthError(error.message);
  } else {
    showAuthSuccess('Account created! Check your email to confirm, then sign in.');
    switchTab('login');
  }
});

function showAuthError(msg) {
  authError.textContent = msg;
  authError.style.display = 'block';
}
function showAuthSuccess(msg) {
  authSuccess.textContent = msg;
  authSuccess.style.display = 'block';
}
function hideAuthMessages() {
  authError.style.display = 'none';
  authSuccess.style.display = 'none';
}
function setAuthLoading(loading) {
  $$('.btn-primary').forEach(btn => btn.disabled = loading);
}

// ---------------------------------------------------------------
// 6. SHOW / HIDE VIEWS
// ---------------------------------------------------------------
function showAuthGate() {
  authGate.classList.remove('hidden');
  appShell.classList.add('hidden');
  gameViewport.classList.add('hidden');
  if (adminModal) adminModal.classList.add('hidden');
}

function showLobby() {
  authGate.classList.add('hidden');
  appShell.classList.remove('hidden');
  gameViewport.classList.add('hidden');
  renderProfile();
  setupRealtime();
  loadLatestNotice();
  renderAdminButton();
}

function showGameViewport(game) {
  activeGameSlug = game.slug;
  viewportTitle.textContent = game.title;
  gameFrame.src = game.src;
  gameViewport.classList.remove('hidden');
}

function closeGameViewport() {
  gameViewport.classList.add('hidden');
  gameFrame.src = 'about:blank';
  activeGameSlug = null;
  xpToast.classList.remove('show');
}

// ---------------------------------------------------------------
// 7. PROFILE RENDER
// ---------------------------------------------------------------
function renderProfile() {
  if (!currentProfile) return;

  const p = currentProfile;
  const lvl = computeLevel(p.xp);

  profileName.textContent = p.username;
  profilePid.textContent = p.player_pid;
  profileAvatar.textContent = p.username.charAt(0).toUpperCase();
  levelBadge.textContent = `LVL ${lvl}`;

  const xpInLevel = p.xp % 100;
  xpFill.style.width = xpInLevel + '%';
  xpCurrent.textContent = p.xp + ' XP';
  xpNext.textContent = `LVL ${lvl + 1} @ ${(lvl) * 100} XP`;
}

function computeLevel(xp) {
  return Math.floor(xp / 100) + 1;
}

// ---------------------------------------------------------------
// 8. XP SYSTEM
// ---------------------------------------------------------------
async function awardXP(amount, reason) {
  if (!currentProfile) return;

  const prevXp    = currentProfile.xp;
  const newXp     = prevXp + amount;
  const prevLevel = computeLevel(prevXp);
  const newLevel  = computeLevel(newXp);

  const { data, error } = await sb
    .from('profiles')
    .update({ xp: newXp, level: newLevel })
    .eq('id', currentUser.id)
    .select()
    .single();

  if (error || !data) return;

  currentProfile = data;
  renderProfile();

  // XP toast in viewport
  if (!gameViewport.classList.contains('hidden')) {
    xpToast.textContent = `+${amount} XP — ${reason || 'Earned'}`;
    xpToast.classList.add('show');
    setTimeout(() => xpToast.classList.remove('show'), 3000);
  }

  // Level-up notification
  if (newLevel > prevLevel) {
    showLevelUpToast(newLevel);
  }
}

function showLevelUpToast(level) {
  $('#levelup-level').textContent = `LEVEL ${level}`;
  $('#levelup-sub').textContent = `You've reached Level ${level}! Keep playing.`;
  levelupToast.classList.add('show');
  setTimeout(() => levelupToast.classList.remove('show'), 4000);
}

// Listen for XP from game iframes via postMessage
window.addEventListener('message', (e) => {
  if (!e.data || typeof e.data !== 'object') return;
  if (e.data.type === 'NEXPLAY_AWARD_XP') {
    const amount = parseInt(e.data.amount, 10);
    if (amount > 0 && amount <= 500) {
      awardXP(amount, e.data.reason || 'Game Reward');
    }
  }
});

// ---------------------------------------------------------------
// 9. REALTIME SETUP
// ---------------------------------------------------------------
function setupRealtime() {
  setupChatChannel();
  setupPresenceChannel();
  setupNoticeChannel();
  setupProfileChannel();
}

function teardownRealtime() {
  [chatChannel, presenceChannel, noticeChannel, profileChannel].forEach(ch => {
    if (ch) sb.removeChannel(ch);
  });
  chatChannel = presenceChannel = noticeChannel = profileChannel = null;
  onlinePlayers.clear();
}

// --- Global Chat Broadcast ---
function setupChatChannel() {
  chatChannel = sb.channel('nexplay-global-chat');
  chatChannel
    .on('broadcast', { event: 'chat-message' }, ({ payload }) => {
      appendChatMessage(payload);
    })
    .subscribe();
}

function sendChatMessage(text) {
  if (!chatChannel || !text.trim() || !currentProfile) return;
  const payload = {
    username:  currentProfile.username,
    player_pid: currentProfile.player_pid,
    text: text.trim(),
    ts: new Date().toISOString(),
    isAdmin: currentProfile.username === 'admin',
  };
  chatChannel.send({ type: 'broadcast', event: 'chat-message', payload });
  appendChatMessage(payload); // show own message immediately
}

function appendChatMessage(msg) {
  const time = new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const div = document.createElement('div');
  div.className = 'chat-msg';
  div.innerHTML = `
    <div class="chat-msg-header">
      <div class="chat-msg-avatar">${msg.username.charAt(0).toUpperCase()}</div>
      <span class="chat-msg-username${msg.isAdmin ? ' is-admin' : ''}">${escapeHtml(msg.username)}</span>
      <span class="chat-msg-time">${time}</span>
    </div>
    <div class="chat-msg-text">${escapeHtml(msg.text)}</div>
  `;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  // Cap at 100 messages in DOM
  while (chatMessages.children.length > 100) {
    chatMessages.removeChild(chatMessages.firstChild);
  }
}

chatSendBtn.addEventListener('click', () => {
  sendChatMessage(chatInput.value);
  chatInput.value = '';
});
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendChatMessage(chatInput.value);
    chatInput.value = '';
  }
});

// --- Presence (Online Players) ---
function setupPresenceChannel() {
  presenceChannel = sb.channel('nexplay-presence', {
    config: { presence: { key: currentUser.id } },
  });

  presenceChannel
    .on('presence', { event: 'sync' }, () => {
      const state = presenceChannel.presenceState();
      onlinePlayers.clear();
      Object.values(state).forEach(presences => {
        presences.forEach(p => {
          onlinePlayers.set(p.userId, { username: p.username, pid: p.pid });
        });
      });
      renderOnlinePlayers();
    })
    .on('presence', { event: 'join' }, ({ newPresences }) => {
      newPresences.forEach(p => {
        onlinePlayers.set(p.userId, { username: p.username, pid: p.pid });
        appendSystemMsg(`${p.username} joined the lobby`);
      });
      renderOnlinePlayers();
    })
    .on('presence', { event: 'leave' }, ({ leftPresences }) => {
      leftPresences.forEach(p => {
        onlinePlayers.delete(p.userId);
        appendSystemMsg(`${p.username} left the lobby`);
      });
      renderOnlinePlayers();
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await presenceChannel.track({
          userId:   currentUser.id,
          username: currentProfile.username,
          pid:      currentProfile.player_pid,
        });
      }
    });
}

function renderOnlinePlayers() {
  const count = onlinePlayers.size;
  onlineStrip.innerHTML = `
    <div class="online-dot"></div>
    <span style="font-size:12px;color:var(--text-muted)">${count} online</span>
  `;
  Array.from(onlinePlayers.values()).forEach(p => {
    const chip = document.createElement('div');
    chip.className = 'online-player-chip';
    chip.innerHTML = `
      <div class="chip-avatar">${p.username.charAt(0).toUpperCase()}</div>
      <span>${escapeHtml(p.username)}</span>
    `;
    onlineStrip.appendChild(chip);
  });
}

function appendSystemMsg(text) {
  const div = document.createElement('div');
  div.className = 'chat-system-msg';
  div.textContent = text;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// --- System Notices Postgres Changes ---
function setupNoticeChannel() {
  noticeChannel = sb.channel('nexplay-notices')
    .on('postgres_changes', {
      event:  'INSERT',
      schema: 'public',
      table:  'system_notices',
    }, ({ new: notice }) => {
      displayNotice(notice.message);
    })
    .subscribe();
}

async function loadLatestNotice() {
  const { data } = await sb
    .from('system_notices')
    .select('message')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (data) displayNotice(data.message);
}

function displayNotice(msg) {
  headerNotice.textContent = '⚠️ ' + msg;
  headerNotice.classList.add('active');
}

// --- Profile Changes (ban enforcement, XP sync) ---
function setupProfileChannel() {
  profileChannel = sb.channel('nexplay-profile-' + currentUser.id)
    .on('postgres_changes', {
      event:  'UPDATE',
      schema: 'public',
      table:  'profiles',
      filter: `id=eq.${currentUser.id}`,
    }, ({ new: updated }) => {
      if (updated.is_banned) {
        alert('Your account has been suspended by an administrator.');
        sb.auth.signOut();
        return;
      }
      currentProfile = updated;
      renderProfile();
    })
    .subscribe();
}

// ---------------------------------------------------------------
// 10. GAME LOADER
// ---------------------------------------------------------------
const GAMES = [
  {
    slug:  'tictactoe',
    title: 'Tic-Tac-Toe',
    icon:  '⭕',
    desc:  '2-Player classic strategy. First to three in a row wins.',
    xpReward: '+50 XP on win',
    src:   'tictactoe.html',
    bannerBg: 'linear-gradient(135deg, #0d47a1, #1565c0)',
  },
  {
    slug:  'memory',
    title: 'Memory Match',
    icon:  '🃏',
    desc:  'Flip cards and match all pairs as fast as possible.',
    xpReward: 'Up to +75 XP',
    src:   'memory.html',
    bannerBg: 'linear-gradient(135deg, #4a0072, #7b1fa2)',
  },
];

function renderGameGrid() {
  const grid = $('#game-grid');
  grid.innerHTML = '';
  GAMES.forEach(game => {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.innerHTML = `
      <div class="game-card-banner" style="background:${game.bannerBg}">
        <span style="position:relative;z-index:1;">${game.icon}</span>
      </div>
      <div class="game-card-body">
        <div class="game-card-title">${game.title}</div>
        <div class="game-card-desc">${game.desc}</div>
        <div class="game-card-footer">
          <span class="game-xp-badge">${game.xpReward}</span>
          <button class="btn-play" data-slug="${game.slug}">Play</button>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });

  grid.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-play');
    if (!btn) return;
    const game = GAMES.find(g => g.slug === btn.dataset.slug);
    if (game) showGameViewport(game);
  });
}

$('#btn-back-lobby').addEventListener('click', closeGameViewport);

// ---------------------------------------------------------------
// 11. ADMIN ENGINE
// ---------------------------------------------------------------
function renderAdminButton() {
  if (currentProfile?.username === 'admin') {
    adminBtn.classList.remove('hidden');
  } else {
    adminBtn.classList.add('hidden');
  }
}

adminBtn.addEventListener('click', openAdminPanel);
$('#admin-close-btn').addEventListener('click', closeAdminPanel);
$('#admin-modal-overlay').addEventListener('click', (e) => {
  if (e.target === $('#admin-modal-overlay')) closeAdminPanel();
});

function openAdminPanel() {
  $('#admin-modal-overlay').classList.remove('hidden');
  loadAdminUsers();
}
function closeAdminPanel() {
  $('#admin-modal-overlay').classList.add('hidden');
}

async function loadAdminUsers() {
  const list = $('#admin-user-list');
  list.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:8px 0">Loading users…</div>';

  const { data: users, error } = await sb
    .from('profiles')
    .select('id, username, player_pid, is_banned, xp, level')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !users) {
    list.innerHTML = '<div style="color:var(--accent-red);font-size:12px;padding:8px 0">Failed to load users.</div>';
    return;
  }

  list.innerHTML = '';
  users.forEach(u => {
    const row = document.createElement('div');
    row.className = 'user-row';
    row.innerHTML = `
      <div class="user-row-avatar">${u.username.charAt(0).toUpperCase()}</div>
      <div class="user-row-info">
        <div class="user-row-name">${escapeHtml(u.username)} ${u.is_banned ? '<span class="user-ban-badge">BANNED</span>' : ''}</div>
        <div class="user-row-meta">${u.player_pid} · LVL ${u.level} · ${u.xp} XP</div>
      </div>
      ${u.username !== 'admin' ? `
        <button class="${u.is_banned ? 'btn-unban' : 'btn-ban'}" data-uid="${u.id}" data-banned="${u.is_banned}">
          ${u.is_banned ? 'Unban' : 'Ban'}
        </button>` : ''}
    `;
    list.appendChild(row);
  });

  list.addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-ban, .btn-unban');
    if (!btn) return;
    const uid = btn.dataset.uid;
    const isBanned = btn.dataset.banned === 'true';
    btn.disabled = true;
    const { error } = await sb
      .from('profiles')
      .update({ is_banned: !isBanned })
      .eq('id', uid);
    if (!error) loadAdminUsers();
    else btn.disabled = false;
  });
}

// Admin notice posting
$('#admin-post-btn').addEventListener('click', async () => {
  const input = $('#admin-notice-msg');
  const msg = input.value.trim();
  if (!msg) return;
  const btn = $('#admin-post-btn');
  btn.disabled = true;

  const { error } = await sb
    .from('system_notices')
    .insert({ message: msg });

  btn.disabled = false;
  if (!error) {
    input.value = '';
    displayNotice(msg);
  }
});

$('#admin-clear-notices-btn').addEventListener('click', async () => {
  await sb.from('system_notices').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  headerNotice.classList.remove('active');
  headerNotice.textContent = '';
});

// ---------------------------------------------------------------
// 12. LOGOUT
// ---------------------------------------------------------------
$('#btn-logout').addEventListener('click', async () => {
  await sb.auth.signOut();
});

// ---------------------------------------------------------------
// 13. UTILITY
// ---------------------------------------------------------------
function escapeHtml(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(str));
  return d.innerHTML;
}

// ---------------------------------------------------------------
// 14. BOOT
// ---------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  renderGameGrid();
  initAuth();
});

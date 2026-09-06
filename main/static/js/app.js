// main/static/js/app.js
// PromptPal frontend: auth, sidebar/conversation history, and chat interaction.

const TOKEN_KEY = 'promptpal_token';
const USERNAME_KEY = 'promptpal_username';
const THEME_KEY = 'promptpal_theme';

const state = {
    token: localStorage.getItem(TOKEN_KEY) || null,
    username: localStorage.getItem(USERNAME_KEY) || null,
    conversations: [],
    currentConversationId: null,
    isSending: false,
    authMode: 'login', // 'login' | 'register'
};

const el = {
    authScreen: document.getElementById('auth-screen'),
    authTitle: document.getElementById('auth-title'),
    authForm: document.getElementById('auth-form'),
    authUsername: document.getElementById('auth-username'),
    authPassword: document.getElementById('auth-password'),
    authSubmit: document.getElementById('auth-submit'),
    authSwitchText: document.getElementById('auth-switch-text'),
    authSwitchBtn: document.getElementById('auth-switch-btn'),
    authError: document.getElementById('auth-error'),

    appShell: document.getElementById('app-shell'),
    sidebar: document.getElementById('sidebar'),
    sidebarOverlay: document.getElementById('sidebar-overlay'),
    sidebarCollapseBtn: document.getElementById('sidebar-collapse-btn'),
    mobileSidebarBtn: document.getElementById('mobile-sidebar-btn'),
    newChatBtn: document.getElementById('new-chat-btn'),
    conversationGroups: document.getElementById('conversation-groups'),

    userSummaryBtn: document.getElementById('user-summary-btn'),
    userAvatar: document.getElementById('user-avatar'),
    userNameDisplay: document.getElementById('user-name-display'),
    accountMenu: document.getElementById('account-menu'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    logoutBtn: document.getElementById('logout-btn'),

    conversationTitleDisplay: document.getElementById('conversation-title-display'),
    chatScroll: document.getElementById('chat-scroll'),
    emptyState: document.getElementById('empty-state'),
    chatBox: document.getElementById('chat-box'),
    chatErrorBanner: document.getElementById('chat-error-banner'),
    userInput: document.getElementById('user-input'),
    sendButton: document.getElementById('send-button'),
};

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

function applyStoredTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored) {
        document.documentElement.setAttribute('data-theme', stored);
    }
}

function toggleTheme() {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const current = document.documentElement.getAttribute('data-theme') || (prefersDark ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(THEME_KEY, next);
}

// ---------------------------------------------------------------------------
// API helper
// ---------------------------------------------------------------------------

async function apiFetch(path, options = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
    }

    const response = await fetch(path, Object.assign({}, options, { headers }));

    if (response.status === 401) {
        logout();
        throw new Error('Session expired. Please log in again.');
    }

    return response;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function setAuthMode(mode) {
    state.authMode = mode;
    el.authError.classList.add('hidden');
    if (mode === 'login') {
        el.authTitle.textContent = 'Welcome back';
        el.authSubmit.textContent = 'Log in';
        el.authSwitchText.textContent = "Don't have an account?";
        el.authSwitchBtn.textContent = 'Sign up';
        el.authPassword.autocomplete = 'current-password';
    } else {
        el.authTitle.textContent = 'Create your account';
        el.authSubmit.textContent = 'Sign up';
        el.authSwitchText.textContent = 'Already have an account?';
        el.authSwitchBtn.textContent = 'Log in';
        el.authPassword.autocomplete = 'new-password';
    }
}

function showAuthError(message) {
    el.authError.textContent = message;
    el.authError.classList.remove('hidden');
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    const username = el.authUsername.value.trim();
    const password = el.authPassword.value;
    if (!username || !password) return;

    el.authSubmit.disabled = true;
    el.authError.classList.add('hidden');

    try {
        if (state.authMode === 'register') {
            const res = await fetch('/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            const data = await res.json();
            if (!res.ok) {
                showAuthError(data.msg || 'Could not create account.');
                return;
            }
        }

        await performLogin(username, password);
    } catch (err) {
        console.error(err);
        showAuthError('Something went wrong. Please try again.');
    } finally {
        el.authSubmit.disabled = false;
    }
}

async function performLogin(username, password) {
    const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
    });
    const data = await res.json();

    if (!res.ok) {
        showAuthError(data.msg || 'Invalid username or password.');
        return;
    }

    state.token = data.access_token;
    state.username = data.username;
    localStorage.setItem(TOKEN_KEY, state.token);
    localStorage.setItem(USERNAME_KEY, state.username);

    el.authForm.reset();
    await enterApp();
}

function logout() {
    state.token = null;
    state.username = null;
    state.conversations = [];
    state.currentConversationId = null;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USERNAME_KEY);

    el.appShell.classList.add('hidden');
    el.authScreen.classList.remove('hidden');
    el.accountMenu.classList.add('hidden');
    setAuthMode('login');
}

// ---------------------------------------------------------------------------
// App shell / sidebar
// ---------------------------------------------------------------------------

async function enterApp() {
    el.authScreen.classList.add('hidden');
    el.appShell.classList.remove('hidden');

    el.userNameDisplay.textContent = state.username;
    el.userAvatar.textContent = state.username.slice(0, 2).toUpperCase();

    await loadConversations();
    startNewChat();
}

async function loadConversations() {
    try {
        const res = await apiFetch('/api/conversations');
        if (!res.ok) return;
        state.conversations = await res.json();
        renderConversationList();
    } catch (err) {
        console.error('Failed to load conversations', err);
    }
}

function renderConversationList() {
    el.conversationGroups.innerHTML = '';

    if (state.conversations.length === 0) {
        const hint = document.createElement('p');
        hint.className = 'empty-sidebar-hint';
        hint.textContent = 'No conversations yet';
        el.conversationGroups.appendChild(hint);
        return;
    }

    const groups = groupConversationsByDate(state.conversations);

    for (const groupName of ['Today', 'Yesterday', 'Older']) {
        const items = groups[groupName];
        if (!items.length) continue;

        const label = document.createElement('p');
        label.className = 'conversation-group-label';
        label.textContent = groupName;
        el.conversationGroups.appendChild(label);

        for (const conversation of items) {
            const btn = document.createElement('button');
            btn.className = 'conversation-item';
            btn.type = 'button';
            btn.textContent = conversation.title;
            btn.title = conversation.title;
            if (conversation.id === state.currentConversationId) {
                btn.classList.add('active');
            }
            btn.addEventListener('click', () => selectConversation(conversation.id));
            el.conversationGroups.appendChild(btn);
        }
    }
}

function groupConversationsByDate(conversations) {
    const groups = { Today: [], Yesterday: [], Older: [] };
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    for (const conversation of conversations) {
        const updated = new Date(conversation.updated_at);
        if (updated >= startOfToday) {
            groups.Today.push(conversation);
        } else if (updated >= startOfYesterday) {
            groups.Yesterday.push(conversation);
        } else {
            groups.Older.push(conversation);
        }
    }

    return groups;
}

async function selectConversation(conversationId) {
    try {
        const res = await apiFetch(`/api/conversations/${conversationId}`);
        if (!res.ok) return;
        const conversation = await res.json();

        state.currentConversationId = conversation.id;
        el.conversationTitleDisplay.textContent = conversation.title;

        el.chatBox.innerHTML = '';
        for (const message of conversation.messages) {
            appendMessageBubble(message.role, message.content);
        }
        showChatBox();
        renderConversationList();
        closeMobileSidebar();
        scrollChatToBottom();
    } catch (err) {
        console.error('Failed to load conversation', err);
    }
}

function startNewChat() {
    state.currentConversationId = null;
    el.conversationTitleDisplay.textContent = 'New chat';
    el.chatBox.innerHTML = '';
    showEmptyState();
    renderConversationList();
    closeMobileSidebar();
    el.userInput.value = '';
    resetTextareaHeight();
    el.userInput.focus();
}

function showEmptyState() {
    el.emptyState.classList.remove('hidden');
    el.chatBox.classList.add('hidden');
}

function showChatBox() {
    el.emptyState.classList.add('hidden');
    el.chatBox.classList.remove('hidden');
}

function closeMobileSidebar() {
    el.sidebar.classList.remove('mobile-open');
    el.sidebarOverlay.classList.remove('visible');
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

function appendMessageBubble(role, content) {
    const row = document.createElement('div');
    row.className = `message-row ${role}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    if (role === 'assistant') {
        bubble.innerHTML = renderMarkdown(content);
    } else {
        bubble.textContent = content;
    }

    row.appendChild(bubble);
    el.chatBox.appendChild(row);
    return row;
}

function appendTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'message-row assistant';
    row.id = 'typing-indicator';

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';

    row.appendChild(bubble);
    el.chatBox.appendChild(row);
    scrollChatToBottom();
}

function removeTypingIndicator() {
    const indicator = document.getElementById('typing-indicator');
    if (indicator) indicator.remove();
}

function renderMarkdown(rawText) {
    const html = marked.parse(rawText, { breaks: true });
    return DOMPurify.sanitize(html);
}

function scrollChatToBottom() {
    el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
}

function showChatError(message) {
    el.chatErrorBanner.textContent = message;
    el.chatErrorBanner.classList.remove('hidden');
}

function clearChatError() {
    el.chatErrorBanner.classList.add('hidden');
}

function setSending(isSending) {
    state.isSending = isSending;
    el.sendButton.disabled = isSending || el.userInput.value.trim() === '';
}

async function sendMessage(textOverride) {
    const text = (textOverride !== undefined ? textOverride : el.userInput.value).trim();
    if (!text || state.isSending) return;

    clearChatError();
    showChatBox();
    appendMessageBubble('user', text);
    scrollChatToBottom();

    el.userInput.value = '';
    resetTextareaHeight();
    setSending(true);
    appendTypingIndicator();

    try {
        const res = await apiFetch('/api/chat', {
            method: 'POST',
            body: JSON.stringify({
                message: text,
                conversation_id: state.currentConversationId,
            }),
        });
        const data = await res.json();

        removeTypingIndicator();

        if (!res.ok) {
            showChatError(data.error || 'Something went wrong. Please try again.');
            return;
        }

        appendMessageBubble('assistant', data.response);

        const isNewConversation = data.is_new_conversation;
        state.currentConversationId = data.conversation.id;
        el.conversationTitleDisplay.textContent = data.conversation.title;

        if (isNewConversation) {
            state.conversations.unshift(data.conversation);
        } else {
            const idx = state.conversations.findIndex((c) => c.id === data.conversation.id);
            if (idx !== -1) {
                state.conversations.splice(idx, 1);
            }
            state.conversations.unshift(data.conversation);
        }
        renderConversationList();
    } catch (err) {
        console.error(err);
        removeTypingIndicator();
        showChatError('Could not reach the server. Please try again.');
    } finally {
        setSending(false);
        scrollChatToBottom();
    }
}

function autoGrowTextarea() {
    el.userInput.style.height = 'auto';
    el.userInput.style.height = `${el.userInput.scrollHeight}px`;
}

function resetTextareaHeight() {
    // Clear the inline override so CSS renders the default single-row size,
    // instead of re-measuring scrollHeight (unreliable while layout is settling).
    el.userInput.style.height = '';
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

el.authForm.addEventListener('submit', handleAuthSubmit);
el.authSwitchBtn.addEventListener('click', () => {
    setAuthMode(state.authMode === 'login' ? 'register' : 'login');
});

el.newChatBtn.addEventListener('click', startNewChat);

function setSidebarCollapsed(collapsed) {
    el.sidebar.classList.toggle('collapsed', collapsed);
    localStorage.setItem('promptpal_sidebar_collapsed', collapsed);
    el.sidebarCollapseBtn.querySelector('i').className = collapsed
        ? 'fa-solid fa-angles-right'
        : 'fa-solid fa-angles-left';
    el.sidebarCollapseBtn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
}

el.sidebarCollapseBtn.addEventListener('click', () => {
    setSidebarCollapsed(!el.sidebar.classList.contains('collapsed'));
});

el.mobileSidebarBtn.addEventListener('click', () => {
    el.sidebar.classList.toggle('mobile-open');
    el.sidebarOverlay.classList.toggle('visible');
});

el.sidebarOverlay.addEventListener('click', closeMobileSidebar);

el.userSummaryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    el.accountMenu.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    if (!el.accountMenu.contains(e.target) && !el.userSummaryBtn.contains(e.target)) {
        el.accountMenu.classList.add('hidden');
    }
});

el.themeToggleBtn.addEventListener('click', toggleTheme);
el.logoutBtn.addEventListener('click', logout);

el.sendButton.addEventListener('click', () => sendMessage());

el.userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

el.userInput.addEventListener('input', () => {
    autoGrowTextarea();
    setSending(state.isSending);
});

document.querySelectorAll('.suggestion-chip').forEach((chip) => {
    chip.addEventListener('click', () => sendMessage(chip.dataset.prompt));
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function init() {
    applyStoredTheme();
    if (localStorage.getItem('promptpal_sidebar_collapsed') === 'true') {
        setSidebarCollapsed(true);
    }

    if (!state.token) {
        setAuthMode('login');
        return;
    }

    try {
        const res = await apiFetch('/api/me');
        if (!res.ok) {
            logout();
            return;
        }
        const data = await res.json();
        state.username = data.username;
        localStorage.setItem(USERNAME_KEY, state.username);
        await enterApp();
    } catch (err) {
        logout();
    }
}

init();

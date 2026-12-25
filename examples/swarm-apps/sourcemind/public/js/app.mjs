import { apiFetch, connectProgressStream } from './api.mjs';
import { createMindMapRenderer } from './mindmap.mjs';

const state = {
  account: null,
  readOnly: false,
  shareToken: null,
  notebooks: [],
  activeNotebook: null,
  sources: [],
  chat: [],
  notes: [],
  audioOverviews: [],
  feedback: [],
  inspectedSource: null,
  authMode: 'login',
  sourceTab: 'text',
};

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdownSimple(md) {
  const codeBlocks = [];
  const withPlaceholders = String(md ?? '').replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code class="lang-${escapeHtml(lang)}">${escapeHtml(code.trimEnd())}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  let html = escapeHtml(withPlaceholders)
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`)
    .replace(/\n\n/g, '<br/><br/>');

  return html.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => codeBlocks[Number(i)] || '');
}

const mindMap = createMindMapRenderer(el('mindmap-canvas'), {
  onSelectNode: (node) => {
    if (node.sourceId) {
      inspectSource(node.sourceId, node.summary);
    }
  },
});

el('mindmap-reset-btn').addEventListener('click', () => mindMap.resetView());

// Register PWA service worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Offline indicator
function updateOnlineBanner() {
  if (!navigator.onLine) {
    showBanner('You are offline — cached views are available; indexing and chat require connection.');
  } else if (!state.readOnly) {
    hideBanner();
  }
}
window.addEventListener('online', updateOnlineBanner);
window.addEventListener('offline', updateOnlineBanner);

function showBanner(text) {
  el('status-banner-text').textContent = text;
  el('status-banner').classList.remove('hidden');
}
function hideBanner() {
  el('status-banner').classList.add('hidden');
}

// Mobile tabs
document.querySelectorAll('.mobile-tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mobile-tabs button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.tab;
    el('sources-panel').classList.toggle('mobile-active', target === 'sources');
    el('chat-panel').classList.toggle('mobile-active', target === 'chat');
    el('studio-panel').classList.toggle('mobile-active', target === 'studio');
    if (target === 'studio') mindMap.redraw();
  });
});

// Detect share token from URL (?share=... or /shared/<token>)
function detectShareToken() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('share')) return params.get('share');
  const m = window.location.pathname.match(/^\/shared\/([^/]+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function boot() {
  refreshEvalCount();
  const shareToken = detectShareToken();
  if (shareToken) {
    await loadSharedNotebook(shareToken);
    return;
  }

  try {
    const { account } = await apiFetch('/api/auth/me');
    state.account = account;
    updateAuthHeader();
    await loadNotebooks();
  } catch {
    el('auth-modal').classList.remove('hidden');
  }
}

function updateAuthHeader() {
  if (state.readOnly) {
    el('user-badge').textContent = 'Read-Only View';
    el('auth-btn').textContent = 'Sign In';
    return;
  }
  if (state.account) {
    el('user-badge').textContent = state.account.displayName;
    el('auth-btn').textContent = 'Sign Out';
  } else {
    el('user-badge').textContent = '';
    el('auth-btn').textContent = 'Sign In';
  }
}

async function loadSharedNotebook(token) {
  state.readOnly = true;
  state.shareToken = token;
  showBanner('Viewing a shared read-only SourceMind notebook.');
  const data = await apiFetch(`/api/shared/${encodeURIComponent(token)}`);
  state.activeNotebook = data.notebook;
  state.notebooks = [data.notebook];
  state.sources = data.sources;
  state.chat = data.chat;
  state.notes = data.notes;
  state.audioOverviews = data.audioOverviews;
  state.feedback = data.feedback || [];

  el('new-notebook-btn').classList.add('hidden');
  el('share-btn').classList.add('hidden');
  el('add-source-btn').classList.add('hidden');
  el('clear-chat-btn').classList.add('hidden');
  el('chat-form').classList.add('hidden');
  el('gen-audio-btn').classList.add('hidden');
  document.querySelectorAll('[data-note-kind]').forEach((b) => b.classList.add('hidden'));

  updateAuthHeader();
  renderAll();
}

async function loadNotebooks() {
  const { notebooks } = await apiFetch('/api/notebooks');
  state.notebooks = notebooks;
  if (notebooks.length === 0) {
    const { notebook } = await apiFetch('/api/notebooks', {
      method: 'POST',
      body: { title: 'My First Research Notebook', description: 'Grounded research space' },
    });
    state.notebooks = [notebook];
  }
  await selectNotebook(state.notebooks[0].id);
}

async function selectNotebook(notebookId) {
  const data = await apiFetch(`/api/notebooks/${notebookId}`);
  state.activeNotebook = data.notebook;
  state.sources = data.sources;
  state.chat = data.chat;
  state.notes = data.notes;
  state.audioOverviews = data.audioOverviews;
  state.feedback = data.feedback || [];
  renderAll();
}

function renderAll() {
  renderNotebookSelect();
  renderSources();
  renderChat();
  renderNotes();
  renderAudio();
  renderFeedback();
}

function renderNotebookSelect() {
  const sel = el('notebook-select');
  sel.innerHTML = '';
  for (const nb of state.notebooks) {
    const opt = document.createElement('option');
    opt.value = nb.id;
    opt.textContent = nb.title;
    if (state.activeNotebook?.id === nb.id) opt.selected = true;
    sel.appendChild(opt);
  }
}

el('notebook-select').addEventListener('change', (e) => {
  if (!state.readOnly && e.target.value) selectNotebook(e.target.value);
});

el('new-notebook-btn').addEventListener('click', async () => {
  const title = window.prompt('Notebook title:', 'New Research Notebook');
  if (!title) return;
  const { notebook } = await apiFetch('/api/notebooks', { method: 'POST', body: { title } });
  state.notebooks.unshift(notebook);
  await selectNotebook(notebook.id);
});

function renderSources() {
  const list = el('sources-list');
  if (state.sources.length === 0) {
    list.innerHTML = '<p style="color:var(--ink-muted);font-size:13px">No sources yet. Add a PDF, web page, document, audio transcript, or text note.</p>';
    return;
  }
  list.innerHTML = '';
  for (const src of state.sources) {
    const card = document.createElement('div');
    card.className = `source-card ${src.included ? '' : 'excluded'}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = src.included;
    checkbox.disabled = state.readOnly;
    checkbox.title = 'Include in answers & studio';
    checkbox.addEventListener('change', async () => {
      const { source } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources/${src.id}`, {
        method: 'PATCH',
        body: { included: checkbox.checked },
      });
      const idx = state.sources.findIndex((s) => s.id === src.id);
      if (idx !== -1) state.sources[idx] = source;
      renderSources();
    });

    const main = document.createElement('div');
    main.className = 'source-main';
    main.innerHTML = `
      <div class="source-title">${escapeHtml(src.title)}</div>
      <div class="source-meta">
        <span class="badge">${escapeHtml(src.kind)}</span>
        <span>${src.wordCount} words • ${src.chunkCount} passages</span>
      </div>
    `;
    main.addEventListener('click', () => inspectSource(src.id));

    card.appendChild(checkbox);
    card.appendChild(main);

    if (!state.readOnly) {
      const del = document.createElement('button');
      del.className = 'ghost small';
      del.textContent = '×';
      del.title = 'Remove source';
      del.addEventListener('click', async () => {
        await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources/${src.id}`, { method: 'DELETE' });
        state.sources = state.sources.filter((s) => s.id !== src.id);
        renderSources();
      });
      card.appendChild(del);
    }

    list.appendChild(card);
  }
}

async function inspectSource(sourceId, highlightExcerpt = '', startOffset = null, endOffset = null) {
  const endpoint = state.readOnly
    ? `/api/shared/${encodeURIComponent(state.shareToken)}/sources/${sourceId}`
    : `/api/notebooks/${state.activeNotebook.id}/sources/${sourceId}`;
  const { source } = await apiFetch(endpoint);

  el('inspector-title').textContent = `${source.title} (${source.kind.toUpperCase()})`;
  state.inspectedSource = { sourceId, title: source.title };
  const textBox = el('inspector-text');
  const raw = source.rawText || '';

  if (startOffset !== null && endOffset !== null && endOffset > startOffset && startOffset < raw.length) {
    const before = escapeHtml(raw.slice(0, startOffset));
    const match = escapeHtml(raw.slice(startOffset, endOffset));
    const after = escapeHtml(raw.slice(endOffset));
    textBox.innerHTML = `${before}<mark id="cited-mark">${match}</mark>${after}`;
  } else if (highlightExcerpt) {
    const needle = highlightExcerpt.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const html = escapeHtml(raw).replace(new RegExp(needle, 'i'), (m) => `<mark id="cited-mark">${m}</mark>`);
    textBox.innerHTML = html;
  } else {
    textBox.textContent = raw;
  }

  el('passage-inspector').classList.remove('hidden');
  const mark = document.getElementById('cited-mark');
  if (mark) mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

el('close-inspector-btn').addEventListener('click', () => {
  el('passage-inspector').classList.add('hidden');
});

function renderChat() {
  const box = el('chat-messages');
  if (state.chat.length === 0) {
    box.innerHTML = '<p style="color:var(--ink-muted);font-size:13px">Ask any question about your sources. Every answer cites the exact passages used.</p>';
    return;
  }

  box.innerHTML = '';
  for (const msg of state.chat) {
    const div = document.createElement('div');
    div.className = `msg ${msg.role}`;

    const textDiv = document.createElement('div');
    textDiv.className = 'msg-text';

    if (msg.role === 'assistant') {
      // Render markdown + code blocks and replace [N] outside code blocks with citation pills
      const rendered = renderMarkdownSimple(msg.content);
      textDiv.innerHTML = rendered.replace(/\[(\d+)\](?![^<]*<\/code>)/g, (_, n) => {
        return `<button type="button" class="cite-pill" data-cite-num="${n}" title="Inspect source passage [${n}]">${n}</button>`;
      });

      textDiv.querySelectorAll('.cite-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
          const num = Number(pill.dataset.citeNum);
          const cite = (msg.citations || []).find((c) => c.number === num);
          if (cite) {
            inspectSource(cite.sourceId, cite.excerpt, cite.startOffset, cite.endOffset);
          }
        });
      });

      div.appendChild(textDiv);

      if (msg.engagement && msg.engagement.mode && msg.engagement.mode !== 'base') {
        const engChip = document.createElement('div');
        engChip.style.cssText = 'font-size:11.5px;color:var(--ink-muted);margin:4px 0 6px;';
        const exp = msg.engagement.selected_expert || 'base';
        const layers = msg.engagement.layer_range || 'none';
        const sim = typeof msg.engagement.similarity === 'number' ? msg.engagement.similarity.toFixed(3) : '-';
        engChip.textContent = `MoE Router: ${exp} (sim ${sim}) • Layers: ${layers}`;
        div.appendChild(engChip);
      }

      const actions = document.createElement('div');
      actions.className = 'msg-actions';
      const existingFb = (state.feedback || []).find((f) => f.messageId === msg.id);
      const engNote = msg.engagement && msg.engagement.mode !== 'base'
        ? `[MoE: ${msg.engagement.selected_expert || 'base'} | Layers: ${msg.engagement.layer_range || 'none'}]`
        : '';
      const goodBtn = document.createElement('button');
      goodBtn.className = `small fb-btn-good${existingFb?.rating === 1 ? ' voted' : ''}`;
      goodBtn.textContent = existingFb?.rating === 1 ? 'Good (Saved)' : '👍 Good';
      goodBtn.title = 'Approve this answer for further training';
      goodBtn.addEventListener('click', async () => {
        await submitFeedback({
          messageId: msg.id,
          rating: 1,
          expertSkill: msg.engagement?.selected_expert || 'general',
          pageRef: (msg.citations || [])[0] ? `${msg.citations[0].sourceTitle} | ${msg.citations[0].heading}` : '',
          modelAnswer: msg.content,
          reviewNote: engNote,
          citations: msg.citations || [],
        });
      });
      actions.appendChild(goodBtn);

      const fixBtn = document.createElement('button');
      fixBtn.className = `small fb-btn-fix${existingFb?.rating === -1 ? ' voted' : ''}`;
      fixBtn.textContent = existingFb?.rating === -1 ? 'Reviewed' : '👎 Review / Fix';
      fixBtn.title = 'Compare with NotebookLM or note what is wrong for training';
      fixBtn.addEventListener('click', () => {
        const msgIdx = state.chat.indexOf(msg);
        const prevUser = msgIdx > 0 && state.chat[msgIdx - 1]?.role === 'user' ? state.chat[msgIdx - 1].content : '';
        const cite = (msg.citations || [])[0];
        openFeedbackModal({
          messageId: msg.id,
          rating: -1,
          expertSkill: msg.engagement?.selected_expert || 'general',
          pageRef: cite ? `${cite.sourceTitle}${cite.heading ? ` | ${cite.heading}` : ''}` : '',
          question: prevUser,
          idealAnswer: msg.content,
          reviewNote: engNote,
        });
      });
      actions.appendChild(fixBtn);

      if (!state.readOnly) {
        const pinBtn = document.createElement('button');
        pinBtn.className = 'small';
        pinBtn.textContent = 'Pin to Notes';
        pinBtn.addEventListener('click', async () => {
          const { note } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/notes/pin`, {
            method: 'POST',
            body: {
              title: 'Pinned Answer',
              contentMarkdown: msg.content,
              citations: msg.citations,
            },
          });
          state.notes.unshift(note);
          renderNotes();
        });
        actions.appendChild(pinBtn);
      }

      if (!state.readOnly && Array.isArray(msg.followups)) {
        for (const q of msg.followups) {
          const chip = document.createElement('button');
          chip.className = 'followup-chip';
          chip.textContent = q;
          chip.addEventListener('click', () => askQuestion(q));
          actions.appendChild(chip);
        }
      }
      div.appendChild(actions);
    } else {
      textDiv.textContent = msg.content;
      div.appendChild(textDiv);
    }

    box.appendChild(div);
  }
  el('chat-body').scrollTop = el('chat-body').scrollHeight;
}

async function askQuestion(question) {
  if (!state.activeNotebook || state.readOnly) return;
  const streamId = `chat-${Date.now()}`;
  const closeStream = connectProgressStream(streamId, (_, data) => {
    if (data.message) el('studio-status').textContent = data.message;
  });
  try {
    const { userMessage, assistantMessage } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/chat`, {
      method: 'POST',
      body: { question, streamId },
    });
    state.chat.push(userMessage, assistantMessage);
    renderChat();
  } finally {
    el('studio-status').textContent = '';
    closeStream();
  }
}

el('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = el('chat-input').value.trim();
  if (!q) return;
  el('chat-input').value = '';
  await askQuestion(q);
});

el('clear-chat-btn').addEventListener('click', async () => {
  if (!state.activeNotebook || state.readOnly) return;
  await apiFetch(`/api/notebooks/${state.activeNotebook.id}/chat`, { method: 'DELETE' });
  state.chat = [];
  renderChat();
});

// Studio notes & mind map
document.querySelectorAll('[data-note-kind]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!state.activeNotebook || state.readOnly) return;
    const kind = btn.dataset.noteKind;
    el('studio-status').textContent = `Generating ${kind.replace('_', ' ')}...`;
    try {
      const { note } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/notes/generate`, {
        method: 'POST',
        body: { kind },
      });
      state.notes.unshift(note);
      renderNotes();
    } catch (err) {
      window.alert(err.message);
    } finally {
      el('studio-status').textContent = '';
    }
  });
});

function renderNotes() {
  const latestMap = state.notes.find((n) => n.kind === 'mind_map' && n.data?.root);
  if (latestMap) {
    el('mindmap-wrap').classList.remove('hidden');
    mindMap.setRoot(latestMap.data.root);
  } else {
    el('mindmap-wrap').classList.add('hidden');
  }

  const list = el('notes-list');
  if (state.notes.length === 0) {
    list.innerHTML = '<p style="color:var(--ink-muted);font-size:13px">Generate a study guide, FAQ, timeline, glossary, or mind map from your sources.</p>';
    return;
  }

  list.innerHTML = '';
  for (const note of state.notes) {
    const card = document.createElement('div');
    card.className = 'note-card';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h3>${escapeHtml(note.title)}</h3>
        <span class="badge">${escapeHtml(note.kind.replace('_', ' '))}</span>
      </div>
      <div class="note-body">${renderMarkdownSimple(note.contentMarkdown)}</div>
    `;
    if (!state.readOnly) {
      const del = document.createElement('button');
      del.className = 'ghost small';
      del.style.marginTop = '6px';
      del.textContent = 'Delete note';
      del.addEventListener('click', async () => {
        await apiFetch(`/api/notebooks/${state.activeNotebook.id}/notes/${note.id}`, { method: 'DELETE' });
        state.notes = state.notes.filter((n) => n.id !== note.id);
        renderNotes();
      });
      card.appendChild(del);
    }
    list.appendChild(card);
  }
}

// Audio Overview
el('gen-audio-btn').addEventListener('click', async () => {
  if (!state.activeNotebook || state.readOnly) return;
  el('gen-audio-btn').disabled = true;
  const streamId = `audio-${Date.now()}`;
  const closeStream = connectProgressStream(streamId, (_, data) => {
    if (data.message) el('studio-status').textContent = data.message;
  });
  try {
    const { audioOverview } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/audio`, {
      method: 'POST',
      body: { streamId },
    });
    state.audioOverviews.unshift(audioOverview);
    renderAudio();
  } catch (err) {
    window.alert(err.message);
  } finally {
    el('gen-audio-btn').disabled = false;
    el('studio-status').textContent = '';
    closeStream();
  }
});

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function renderAudio() {
  const box = el('audio-container');
  const latest = state.audioOverviews[0];
  if (!latest) {
    box.innerHTML = '';
    return;
  }

  const audioUrl = state.readOnly
    ? `${latest.audioUrl}?share=${encodeURIComponent(state.shareToken)}`
    : latest.audioUrl;

  box.innerHTML = `
    <audio id="overview-audio-el" controls src="${audioUrl}"></audio>
    <div class="chapter-list" id="chapter-list"></div>
    <div class="transcript-box" id="audio-transcript"></div>
  `;

  const audioEl = el('overview-audio-el');
  const chList = el('chapter-list');
  for (const ch of latest.chapters || []) {
    const btn = document.createElement('button');
    btn.className = 'small';
    btn.textContent = `${formatTime(ch.startSec)} ${ch.title}`;
    btn.addEventListener('click', () => {
      audioEl.currentTime = ch.startSec || 0;
      audioEl.play().catch(() => {});
    });
    chList.appendChild(btn);
  }

  const trBox = el('audio-transcript');
  trBox.innerHTML = (latest.script || [])
    .map(
      (t) =>
        `<div class="turn-line"><span class="turn-speaker ${t.speaker === 'Sam' ? 'sam' : ''}">${escapeHtml(t.speaker)}:</span> ${escapeHtml(t.text)}</div>`,
    )
    .join('');
}

// Auth Modal handlers
el('auth-tab-login').addEventListener('click', () => {
  state.authMode = 'login';
  el('auth-tab-login').classList.add('active');
  el('auth-tab-signup').classList.remove('active');
  el('auth-name-field').classList.add('hidden');
  el('auth-submit-btn').textContent = 'Sign In';
});
el('auth-tab-signup').addEventListener('click', () => {
  state.authMode = 'signup';
  el('auth-tab-signup').classList.add('active');
  el('auth-tab-login').classList.remove('active');
  el('auth-name-field').classList.remove('hidden');
  el('auth-submit-btn').textContent = 'Create Account';
});

el('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('auth-error').textContent = '';
  try {
    const endpoint = state.authMode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
    const { account } = await apiFetch(endpoint, {
      method: 'POST',
      body: {
        email: el('auth-email').value,
        password: el('auth-password').value,
        displayName: el('auth-name').value,
      },
    });
    state.account = account;
    el('auth-modal').classList.add('hidden');
    updateAuthHeader();
    await loadNotebooks();
  } catch (err) {
    el('auth-error').textContent = err.message;
  }
});

el('guest-btn').addEventListener('click', async () => {
  const { account } = await apiFetch('/api/auth/guest', { method: 'POST', body: {} });
  state.account = account;
  el('auth-modal').classList.add('hidden');
  updateAuthHeader();
  await loadNotebooks();
});

el('auth-btn').addEventListener('click', async () => {
  if (state.account && !state.readOnly) {
    await apiFetch('/api/auth/logout', { method: 'POST', body: {} });
    state.account = null;
    updateAuthHeader();
    el('auth-modal').classList.remove('hidden');
  } else {
    el('auth-modal').classList.remove('hidden');
  }
});

// Add Source Modal handlers
el('add-source-btn').addEventListener('click', () => {
  el('source-error').textContent = '';
  el('source-modal').classList.remove('hidden');
});
el('close-source-modal').addEventListener('click', () => {
  el('source-modal').classList.add('hidden');
});

document.querySelectorAll('.src-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.src-tab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.sourceTab = btn.dataset.kind;
    el('src-text-fields').classList.toggle('hidden', state.sourceTab !== 'text');
    el('src-web-fields').classList.toggle('hidden', state.sourceTab !== 'web');
    el('src-file-fields').classList.toggle('hidden', state.sourceTab !== 'file');
    el('src-audio-fields').classList.toggle('hidden', state.sourceTab !== 'audio');
  });
});

el('source-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  el('source-error').textContent = '';
  el('source-submit-btn').disabled = true;
  const streamId = `src-${Date.now()}`;
  const closeStream = connectProgressStream(streamId, (_, data) => {
    if (data.message) el('studio-status').textContent = data.message;
  });

  try {
    const title = el('src-title').value.trim();
    let res;
    if (state.sourceTab === 'text') {
      res = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources`, {
        method: 'POST',
        body: { kind: 'text', title, content: el('src-content').value, streamId },
      });
    } else if (state.sourceTab === 'web') {
      res = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources`, {
        method: 'POST',
        body: { kind: 'web', title, url: el('src-url').value, streamId },
      });
    } else if (state.sourceTab === 'file') {
      const file = el('src-file').files[0];
      if (!file) throw new Error('Choose a file to upload');
      const fd = new FormData();
      fd.append('streamId', streamId);
      if (title) fd.append('title', title);
      fd.append('file', file);
      res = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources`, { method: 'POST', body: fd });
    } else {
      const fd = new FormData();
      fd.append('kind', 'audio');
      fd.append('streamId', streamId);
      if (title) fd.append('title', title);
      const tFile = el('src-audio-file').files[0];
      if (tFile) fd.append('transcriptFile', tFile);
      fd.append('transcript', el('src-transcript').value);
      res = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/sources`, { method: 'POST', body: fd });
    }

    state.sources.push(res.source);
    renderSources();
    el('source-form').reset();
    el('source-modal').classList.add('hidden');
  } catch (err) {
    el('source-error').textContent = err.message;
  } finally {
    el('source-submit-btn').disabled = false;
    el('studio-status').textContent = '';
    closeStream();
  }
});

// Share Modal handlers
el('share-btn').addEventListener('click', () => {
  updateShareModal();
  el('share-modal').classList.remove('hidden');
});
el('close-share-modal').addEventListener('click', () => {
  el('share-modal').classList.add('hidden');
});

function updateShareModal() {
  const nb = state.activeNotebook;
  if (!nb) return;
  const shareUrl = nb.isShared && nb.shareToken ? `${window.location.origin}/?share=${nb.shareToken}` : '';
  el('share-url-input').value = shareUrl || 'Sharing is currently disabled';
  el('toggle-share-btn').textContent = nb.isShared ? 'Disable Share Link' : 'Enable Share Link';
  el('copy-share-btn').disabled = !nb.isShared;
}

el('toggle-share-btn').addEventListener('click', async () => {
  if (!state.activeNotebook) return;
  const { notebook } = await apiFetch(`/api/notebooks/${state.activeNotebook.id}/share`, {
    method: 'POST',
    body: { enabled: !state.activeNotebook.isShared },
  });
  state.activeNotebook = notebook;
  updateShareModal();
});

el('copy-share-btn').addEventListener('click', async () => {
  const val = el('share-url-input').value;
  if (val) await navigator.clipboard?.writeText(val).catch(() => {});
  el('copy-share-btn').textContent = 'Copied!';
  setTimeout(() => { el('copy-share-btn').textContent = 'Copy Link'; }, 1200);
});

// Review Feedback Modal & Export handlers
function renderFeedback() {
  const list = state.feedback || [];
  const btn = el('feedback-log-btn');
  if (btn) btn.textContent = `Reviews (${list.length})`;
  const summary = el('fb-summary-line');
  if (summary) {
    const good = list.filter((f) => f.rating === 1).length;
    const fix = list.filter((f) => f.rating === -1).length;
    summary.textContent = `Saved Reviews: ${list.length} (${good} approved, ${fix} flagged for fix)`;
  }
  const box = el('feedback-list');
  if (!box) return;
  if (list.length === 0) {
    box.innerHTML = '<p style="color:var(--ink-muted);font-size:12.5px">No review feedback yet. Click 👍 / 👎 on any answer or "Note Review" in the Page Inspector.</p>';
    return;
  }
  box.innerHTML = '';
  for (const fb of list) {
    const card = document.createElement('div');
    card.className = 'fb-card';
    const badge = fb.rating === 1 ? '👍 Good' : (fb.rating === -1 ? '👎 Needs Fix' : '📝 Page Note');
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <span><strong>${badge}</strong> • <code>${escapeHtml(fb.expertSkill)}</code> ${fb.pageRef ? `• ${escapeHtml(fb.pageRef)}` : ''}</span>
        ${!state.readOnly ? `<button type="button" class="ghost small fb-del" data-id="${escapeHtml(fb.id)}">×</button>` : ''}
      </div>
      ${fb.question ? `<div><strong>Q:</strong> ${escapeHtml(fb.question)}</div>` : ''}
      ${fb.reviewNote ? `<div style="color:var(--amber)"><strong>Note:</strong> ${escapeHtml(fb.reviewNote)}</div>` : ''}
      ${(fb.modelAnswer || fb.idealAnswer) ? `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;font-size:12px">
          <div style="padding:6px;border:1px solid var(--border);border-radius:6px">
            <strong>SourceMind:</strong> ${escapeHtml((fb.modelAnswer || '(none)').slice(0, 180))}${(fb.modelAnswer || '').length > 180 ? '…' : ''}
          </div>
          <div style="padding:6px;border:1px solid var(--border);border-radius:6px">
            <strong>Target / NotebookLM:</strong> ${escapeHtml((fb.idealAnswer || '(none)').slice(0, 180))}${(fb.idealAnswer || '').length > 180 ? '…' : ''}
          </div>
        </div>` : ''}
    `;
    const del = card.querySelector('.fb-del');
    if (del) {
      del.addEventListener('click', async () => {
        await apiFetch(`/api/notebooks/${state.activeNotebook.id}/feedback/${fb.id}`, { method: 'DELETE' });
        state.feedback = state.feedback.filter((x) => x.id !== fb.id);
        renderFeedback();
        renderChat();
      });
    }
    box.appendChild(card);
  }
}

async function submitFeedback(payload) {
  if (!state.activeNotebook) return;
  const url = state.readOnly && state.shareToken
    ? `/api/shared/${encodeURIComponent(state.shareToken)}/feedback`
    : `/api/notebooks/${state.activeNotebook.id}/feedback`;
  const { feedback } = await apiFetch(url, { method: 'POST', body: payload });
  state.feedback = [feedback, ...(state.feedback || [])];
  renderFeedback();
  renderChat();
  showBanner(`Saved review feedback to SQLite & data/training/feedback_sft.jsonl (${feedback.expertSkill}).`);
  setTimeout(() => { if (!state.readOnly) hideBanner(); }, 2500);
}

function openFeedbackModal(defaults = {}) {
  el('fb-message-id').value = defaults.messageId || '';
  el('fb-source-id').value = defaults.sourceId || '';
  el('fb-rating').value = String(defaults.rating ?? -1);
  el('fb-page-ref').value = defaults.pageRef || '';
  el('fb-expert').value = defaults.expertSkill || 'general';
  el('fb-question').value = defaults.question || '';
  if (el('fb-notebooklm')) el('fb-notebooklm').value = defaults.notebooklmAnswer || '';
  el('fb-ideal').value = defaults.idealAnswer || '';
  el('fb-note').value = defaults.reviewNote || '';
  renderFeedback();
  el('feedback-modal').classList.remove('hidden');
}

el('feedback-log-btn').addEventListener('click', () => openFeedbackModal({ rating: 0 }));
el('close-feedback-modal').addEventListener('click', () => el('feedback-modal').classList.add('hidden'));
el('inspector-feedback-btn').addEventListener('click', () => {
  const src = state.inspectedSource;
  const sel = window.getSelection?.().toString().trim() || '';
  openFeedbackModal({
    sourceId: src?.sourceId || '',
    rating: 0,
    pageRef: src?.title || '',
    idealAnswer: sel,
  });
});

el('page-feedback-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nbLm = el('fb-notebooklm')?.value?.trim() || '';
  const idealVal = el('fb-ideal').value.trim() || nbLm;
  const noteRaw = el('fb-note').value.trim();
  const reviewNote = nbLm ? `[NotebookLM Ref] ${nbLm}${noteRaw ? `\n[Note] ${noteRaw}` : ''}` : noteRaw;
  await submitFeedback({
    messageId: el('fb-message-id').value,
    sourceId: el('fb-source-id').value,
    rating: Number(el('fb-rating').value),
    expertSkill: el('fb-expert').value,
    pageRef: el('fb-page-ref').value,
    question: el('fb-question').value,
    idealAnswer: idealVal,
    reviewNote,
  });
  el('fb-note').value = '';
  if (el('fb-notebooklm')) el('fb-notebooklm').value = '';
  el('fb-question').value = '';
  el('fb-ideal').value = '';
});

el('export-fb-btn').addEventListener('click', async () => {
  const res = await apiFetch('/api/feedback/export');
  const blob = new Blob([res.sftJsonl || ''], { type: 'application/x-ndjson' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'feedback_sft.jsonl';
  a.click();
  URL.revokeObjectURL(a.href);
});

// --- LLM Evaluation & Dataset Studio ---
async function refreshEvalCount() {
  try {
    const { stats } = await apiFetch('/api/evals');
    const btn = el('eval-studio-btn');
    if (btn && stats) btn.textContent = `Evaluations (${stats.total})`;
  } catch {
    // ignore offline/startup race
  }
}

function downloadJsonl(filename, text) {
  const blob = new Blob([text || ''], { type: 'application/x-ndjson' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function loadAndRenderEvals() {
  const params = new URLSearchParams();
  const q = el('eval-search')?.value?.trim();
  const qt = el('eval-filter-type')?.value;
  const v = el('eval-filter-verdict')?.value;
  const sk = el('eval-filter-skill')?.value;
  if (q) params.set('q', q);
  if (qt) params.set('questionType', qt);
  if (v) params.set('verdict', v);
  if (sk) params.set('expertSkill', sk);

  const { evals, stats } = await apiFetch(`/api/evals?${params.toString()}`);
  const btn = el('eval-studio-btn');
  if (btn) btn.textContent = `Evaluations (${stats.total})`;

  const bar = el('eval-stats-bar');
  if (bar) {
    const typeChips = Object.entries(stats.byType || {})
      .map(([k, s]) => `<span style="margin-right:10px"><code>${escapeHtml(k)}</code>: ${s.pass}/${s.total} pass (${s.fail} fail)</span>`)
      .join('');
    bar.innerHTML = `
      <div><strong>Total:</strong> ${stats.total} | <strong>Pass:</strong> ${stats.pass} (${stats.passRate}%) | <strong>Partial:</strong> ${stats.partial} | <strong>Fail:</strong> ${stats.fail} | <strong>Avg Score:</strong> ${stats.avgScore}/100 | <strong>Human Reviewed:</strong> ${stats.humanReviewed}</div>
      ${typeChips ? `<div style="margin-top:4px;color:var(--ink-muted)">${typeChips}</div>` : ''}
    `;
  }

  const listEl = el('eval-list');
  if (!listEl) return;
  if (!evals.length) {
    listEl.innerHTML = '<p style="color:var(--ink-muted);font-size:13px">No evaluations match the current filter.</p>';
    return;
  }
  listEl.innerHTML = '';

  for (const ev of evals) {
    const card = document.createElement('div');
    card.className = 'fb-card';
    const verdictColor = ev.llmVerdict === 'pass' ? '#0f766e' : (ev.llmVerdict === 'partial' ? '#b45309' : '#b91c1c');
    const hrLabel = ev.humanRating === 1 ? 'Agreed' : (ev.humanRating === -1 ? 'Disagreed' : 'Unreviewed');
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <span>
          <strong style="color:${verdictColor}">${escapeHtml(ev.llmVerdict.toUpperCase())} (${ev.llmScore}/100)</strong>
          • <code>${escapeHtml(ev.questionType)}</code>
          • <code>${escapeHtml(ev.expertSkill)}</code>
          ${ev.pageRef ? `• ${escapeHtml(ev.pageRef)}` : ''}
          ${ev.batchName ? `• <span style="color:var(--ink-muted)">${escapeHtml(ev.batchName)}</span>` : ''}
        </span>
        <div style="display:flex;gap:4px">
          <button type="button" class="small ev-retest">Re-test Live</button>
          <button type="button" class="ghost small ev-del">Delete</button>
        </div>
      </div>
      <div style="margin-bottom:6px"><strong>Q:</strong> ${escapeHtml(ev.question)}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:6px;font-size:12px">
        <div style="padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface)">
          <strong>Model Answer:</strong>
          <div style="white-space:pre-wrap;margin-top:4px">${escapeHtml(ev.modelAnswer || '(empty)')}</div>
        </div>
        <div style="padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface)">
          <strong>Guide Ground Truth:</strong>
          <div style="white-space:pre-wrap;margin-top:4px">${escapeHtml(ev.groundTruthAnswer || '(none)')}</div>
        </div>
      </div>
      ${ev.llmRationale ? `<div style="font-size:12px;color:var(--ink-muted);margin-bottom:6px"><strong>LLM Judge Rationale:</strong> ${escapeHtml(ev.llmRationale)}</div>` : ''}
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12px">
        <button type="button" class="small ev-agree${ev.humanRating === 1 ? ' voted' : ''}">👍 Agree w/ Eval</button>
        <button type="button" class="small ev-disagree${ev.humanRating === -1 ? ' voted' : ''}">👎 Disagree w/ Eval</button>
        <input type="text" class="ev-fb-input" placeholder="Your feedback on this evaluation..." value="${escapeHtml(ev.humanFeedback || '')}" style="flex:1;min-width:180px" />
        <button type="button" class="small ev-save-fb">Save Feedback (${hrLabel})</button>
      </div>
    `;

    card.querySelector('.ev-del').addEventListener('click', async () => {
      await apiFetch(`/api/evals/${encodeURIComponent(ev.id)}`, { method: 'DELETE' });
      await loadAndRenderEvals();
    });
    card.querySelector('.ev-agree').addEventListener('click', async () => {
      const fbText = card.querySelector('.ev-fb-input').value.trim();
      await apiFetch(`/api/evals/${encodeURIComponent(ev.id)}`, {
        method: 'PATCH',
        body: { humanRating: 1, humanFeedback: fbText },
      });
      await loadAndRenderEvals();
    });
    card.querySelector('.ev-disagree').addEventListener('click', async () => {
      const fbText = card.querySelector('.ev-fb-input').value.trim();
      await apiFetch(`/api/evals/${encodeURIComponent(ev.id)}`, {
        method: 'PATCH',
        body: { humanRating: -1, humanFeedback: fbText },
      });
      await loadAndRenderEvals();
    });
    card.querySelector('.ev-save-fb').addEventListener('click', async () => {
      const fbText = card.querySelector('.ev-fb-input').value.trim();
      await apiFetch(`/api/evals/${encodeURIComponent(ev.id)}`, {
        method: 'PATCH',
        body: { humanFeedback: fbText, humanRating: ev.humanRating ?? 0 },
      });
      await loadAndRenderEvals();
    });
    card.querySelector('.ev-retest').addEventListener('click', async (e) => {
      const btnEl = e.currentTarget;
      btnEl.disabled = true;
      btnEl.textContent = 'Running...';
      try {
        const res = await apiFetch('/api/evals/ask-model', { method: 'POST', body: { question: ev.question } });
        alert(`Live rie-server (${res.engagement?.selected_expert || 'base'}, ${res.engagement?.layer_range || 'none'}):\n\n${res.answer}`);
      } catch (err) {
        alert(`Re-test failed: ${err.message}`);
      } finally {
        btnEl.disabled = false;
        btnEl.textContent = 'Re-test Live';
      }
    });

    listEl.appendChild(card);
  }
}

el('eval-studio-btn')?.addEventListener('click', async () => {
  el('eval-modal').classList.remove('hidden');
  await loadAndRenderEvals();
});
el('close-eval-modal')?.addEventListener('click', () => el('eval-modal').classList.add('hidden'));
['eval-search', 'eval-filter-type', 'eval-filter-verdict', 'eval-filter-skill'].forEach((id) => {
  el(id)?.addEventListener(id === 'eval-search' ? 'input' : 'change', loadAndRenderEvals);
});
el('eval-export-sft-btn')?.addEventListener('click', async () => {
  const res = await apiFetch('/api/evals/export?scope=needs_fix');
  downloadJsonl('eval_sft.jsonl', res.sftJsonl);
  showBanner(`Exported ${res.sftCount} SFT records to data/training/eval_sft.jsonl.`);
});
el('eval-export-dpo-btn')?.addEventListener('click', async () => {
  const res = await apiFetch('/api/evals/export?scope=needs_fix');
  downloadJsonl('eval_dpo.jsonl', res.dpoJsonl);
  showBanner(`Exported ${res.dpoCount} DPO preference pairs to data/training/eval_dpo.jsonl.`);
});
el('eval-export-all-btn')?.addEventListener('click', async () => {
  const res = await apiFetch('/api/evals/export?scope=all');
  downloadJsonl('eval_all_sft.jsonl', res.sftJsonl);
  showBanner(`Exported ${res.sftCount} total SFT records.`);
});

boot();

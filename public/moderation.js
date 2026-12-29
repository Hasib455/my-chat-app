(() => {
  const login = document.getElementById('login');
  const workspace = document.getElementById('workspace');
  const loginForm = document.getElementById('login-form');
  const keyInput = document.getElementById('admin-key');
  const loginError = document.getElementById('login-error');
  const reportsEl = document.getElementById('reports');
  const loadStatus = document.getElementById('load-status');
  const searchInput = document.getElementById('report-search');
  let reportsCache = [];
  const evidenceCache = new Map();
  let token = sessionStorage.getItem('promptly-moderation-key') || '';
  let filter = 'pending';
  let idleTimer = null;
  let searchTimer = null;
  let reportsRequestId = 0;
  const IDLE_LOCK_MS = 15 * 60 * 1000;

  const labels = {
    harassment: 'Harassment or bullying',
    threats: 'Threats or intimidation',
    sexual_content: 'Sexual or inappropriate content',
    spam: 'Spam or scams',
    impersonation: 'Impersonation',
    other: 'Something else'
  };
  const make = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const dateLabel = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
  };
  function cacheEvidence(reportId, evidence) {
    evidenceCache.delete(reportId);
    evidenceCache.set(reportId, evidence);
    while (evidenceCache.size > 10) {
      evidenceCache.delete(evidenceCache.keys().next().value);
    }
  }
  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(options.headers || {}) },
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'Request failed.');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function scheduleIdleLock() {
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      lockDesk('Safety Desk locked after 15 minutes of inactivity. Sign in again.');
    }, IDLE_LOCK_MS);
  }
  function showWorkspace() {
    scheduleIdleLock();
    login.classList.add('hidden');
    workspace.classList.remove('hidden');
    loadReports();
  }
  function renderReport(report) {
    const card = make('article', 'panel report');
    const head = make('div', 'report-head');
    const identity = make('div');
    identity.append(make('h3', '', report.reported_name || 'Unknown user'));
    identity.append(make('div', 'meta', 'Reported by ' + (report.reporter_name || 'Unknown') + ' · ' + dateLabel(report.created_at)));
    head.append(identity, make('span', 'pill', report.status));
    card.append(head);
    card.append(make('div', 'reason', labels[report.reason] || 'Other report'));
    if (report.explanation) card.append(make('p', 'explanation', report.explanation));

    const details = make('details');
    const transcriptCount = Number(report.transcript_count) || 0;
    const imageCount = Number(report.image_count) || 0;
    const evidenceCount = transcriptCount + imageCount;
    const summary = make('summary', '', 'Conversation evidence · ' + evidenceCount + ' items');
    const evidenceStatus = make('p', 'meta', 'Conversation evidence is loaded only when you open this report.');
    evidenceStatus.setAttribute('role', 'status');
    evidenceStatus.setAttribute('aria-live', 'polite');
    const transcript = make('div', 'transcript');
    const images = make('div', 'evidence-images');

    const loadEvidence = async () => {
      if (details.dataset.loaded === 'true' || details.dataset.loading === 'true') return;
      details.dataset.loading = 'true';
      evidenceStatus.textContent = 'Loading conversation evidence…';
      try {
        let evidence = evidenceCache.get(report.id);
        if (evidence) {
          cacheEvidence(report.id, evidence);
        } else {
          const data = await api('/api/moderation/reports/' + encodeURIComponent(report.id) + '/evidence');
          evidence = {
            transcript: Array.isArray(data.transcript) ? data.transcript : [],
            images: Array.isArray(data.images) ? data.images : []
          };
          cacheEvidence(report.id, evidence);
        }

        evidence.transcript.forEach((entry) => {
          const row = make('div', 'entry');
          row.append(make('div', 'entry-head', ''));
          const entryHead = row.querySelector('.entry-head');
          entryHead.append(make('span', '', entry.sender || 'Stranger'), make('time', '', dateLabel(entry.createdAt)));
          row.append(make('p', '', entry.text || ''));
          transcript.append(row);
        });
        if (!transcript.childElementCount) transcript.append(make('p', 'meta', 'No text messages were captured.'));

        evidence.images.forEach((item, index) => {
          if (typeof item?.dataUrl !== 'string' ||
              !/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(item.dataUrl) ||
              item.dataUrl.length > 1_000_000) return;
          const figure = make('figure', 'evidence-image');
          const image = make('img');
          image.src = item.dataUrl;
          image.alt = 'Image evidence ' + (index + 1) + ' shared by ' + (item.sender || 'a chat participant');
          image.loading = 'lazy';
          image.decoding = 'async';
          image.referrerPolicy = 'no-referrer';
          figure.append(image, make('figcaption', '', (item.sender || 'Stranger') + ' · ' + dateLabel(item.createdAt)));
          images.append(figure);
        });
        if (imageCount > 0 && !images.childElementCount) {
          images.append(make('p', 'meta', 'No eligible image evidence is available.'));
        }
        details.dataset.loaded = 'true';
        evidenceStatus.textContent = 'Conversation evidence loaded.';
      } catch (error) {
        if (error.status === 401) {
          lockDesk();
          return;
        }
        evidenceStatus.textContent = 'Could not load conversation evidence: ' + error.message;
      } finally {
        details.dataset.loading = 'false';
      }
    };
    details.append(summary, evidenceStatus, transcript, images);
    details.addEventListener('toggle', () => {
      if (details.open) loadEvidence();
    });
    card.append(details);

    if (report.status === 'pending') {
      const actions = make('div', 'actions');
      const dismiss = make('button', 'danger', 'Dismiss');
      const reviewed = make('button', 'secondary', 'Mark reviewed');
      const actioned = make('button', 'primary', 'Action taken');
      dismiss.type = reviewed.type = actioned.type = 'button';
      dismiss.onclick = () => updateStatus(report.id, 'dismissed', dismiss);
      reviewed.onclick = () => updateStatus(report.id, 'reviewed', reviewed);
      actioned.onclick = () => updateStatus(report.id, 'actioned', actioned);
      actions.append(dismiss, reviewed, actioned);
      card.append(actions);
    } else if (report.delete_after) {
      card.append(make('div', 'meta', 'Scheduled for automatic deletion: ' + dateLabel(report.delete_after)));
    }
    return card;
  }
  function renderSummary(summary = {}) {
    for (const status of ['pending', 'reviewed', 'dismissed', 'actioned']) {
      const count = Number(summary[status]);
      document.getElementById('count-' + status).textContent =
        Number.isSafeInteger(count) && count >= 0 ? count.toLocaleString() : '—';
    }
  }
  function renderReports() {
    reportsEl.replaceChildren();
    const query = searchInput.value.trim();
    const visible = reportsCache;
    loadStatus.textContent = query
      ? visible.length + ' matching reports'
      : visible.length + (visible.length === 1 ? ' report' : ' reports');
    if (!visible.length) {
      const empty = make('div', 'panel empty');
      empty.append(make('strong', '', query ? 'No matching reports' : (filter === 'pending' ? 'All clear for now' : 'Nothing here yet')));
      empty.append(make('span', '', query ? 'Try another name, reason, or conversation phrase.' : (filter === 'pending' ? 'New reports will appear here when someone submits one.' : 'No reports match this filter.')));
      reportsEl.append(empty);
      return;
    }
    visible.forEach((report) => reportsEl.append(renderReport(report)));
  }
  async function loadReports() {
    clearTimeout(searchTimer);
    searchTimer = null;
    const requestId = ++reportsRequestId;
    reportsEl.replaceChildren();
    loadStatus.textContent = 'Loading…';
    try {
      const params = new URLSearchParams({ status: filter });
      const query = searchInput.value.trim();
      if (query) params.set('q', query);
      const data = await api('/api/moderation/reports?' + params.toString());
      if (requestId !== reportsRequestId) return;
      reportsCache = Array.isArray(data.reports) ? data.reports : [];
      evidenceCache.clear();
      renderSummary(data.summary);
      renderReports();
    } catch (error) {
      if (requestId !== reportsRequestId) return;
      reportsCache = [];
      loadStatus.textContent = '';
      if (/401|access/i.test(error.message)) lockDesk();
      const empty = make('div', 'panel empty');
      empty.append(make('strong', '', 'Could not load reports'));
      empty.append(make('span', '', error.message));
      reportsEl.append(empty);
    }
  }
  async function updateStatus(id, status, button) {
    button.disabled = true;
    try {
      await api('/api/moderation/reports/' + encodeURIComponent(id) + '/status', {
        method: 'PATCH', body: JSON.stringify({ status })
      });
      await loadReports();
    } catch (error) {
      button.disabled = false;
      loadStatus.textContent = error.message;
    }
  }
  function lockDesk(message = '') {
    clearTimeout(idleTimer);
    clearTimeout(searchTimer);
    reportsRequestId += 1;
    idleTimer = null;
    token = '';
    sessionStorage.removeItem('promptly-moderation-key');
    workspace.classList.add('hidden');
    login.classList.remove('hidden');
    keyInput.value = '';
    loginError.textContent = message;
    reportsEl.replaceChildren();
    reportsCache = [];
    evidenceCache.clear();
    searchInput.value = '';
  }
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(loadReports, 250);
  });
  // Keep the moderator session short-lived on unattended or shared devices.
  ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((eventName) => {
    document.addEventListener(eventName, () => {
      if (token && !workspace.classList.contains('hidden')) scheduleIdleLock();
    }, { passive: true });
  });
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    token = keyInput.value.trim();
    loginError.textContent = '';
    try {
      await api('/api/moderation/reports?status=pending');
      sessionStorage.setItem('promptly-moderation-key', token);
      showWorkspace();
    } catch (error) {
      token = '';
      if (error.status === 401) {
        loginError.textContent = 'That key was not accepted. Check the key in Render and try again.';
      } else if (error.status === 429) {
        loginError.textContent = 'Too many unsuccessful attempts. Wait a little before trying again.';
      } else if (error.status === 503 && error.message === 'Moderation access is unavailable.') {
        loginError.textContent = 'The moderation key is not configured on the server.';
      } else if (error.status === 503) {
        loginError.textContent = 'Report storage is unavailable. Check the Neon connection and try again.';
      } else {
        loginError.textContent = 'Could not sign in. Please try again.';
      }
    }
  });
  document.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      filter = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
      loadReports();
    });
  });
  document.getElementById('refresh').onclick = loadReports;
  document.getElementById('logout').onclick = lockDesk;
  if (token) showWorkspace();
  window.setInterval(() => {
    if (token && document.visibilityState === 'visible' && !workspace.classList.contains('hidden')) loadReports();
  }, 60_000);
})();

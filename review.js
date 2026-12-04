// 強制所有 /api/ 請求略過瀏覽器快取，確保跨裝置即時同步
if (!window.__miNoStorePatched) {
    window.__miNoStorePatched = true;
    const _origFetch = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.startsWith('/api/')) {
            init = { cache: 'no-store', ...init };
        }
        return _origFetch(input, init);
    };
}

/**
 * review.js — Review Center page logic
 * APIs used:
 *   GET  /api/review-queue?status=...
 *   GET  /api/review-queue/{id}
 *   POST /api/review-queue/{id}/approve
 *   POST /api/review-queue/{id}/reject
 *   GET  /api/audit-logs?action=...&limit=200
 *
 * All DOM writes use textContent / createElement — never innerHTML with user data.
 */

'use strict';

// ── State ────────────────────────────────────────────────────
let currentStatus = '';    // '' | 'pending' | 'approved' | 'rejected'
let selectedItemId = null;

// ── DOM helpers ───────────────────────────────────────────────
const $ = id => document.getElementById(id);

function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'className') node.className = v;
        else if (k === 'textContent') node.textContent = v;
        else node.setAttribute(k, v);
    }
    for (const child of children) {
        if (child == null) continue;
        node.appendChild(typeof child === 'string'
            ? document.createTextNode(child)
            : child);
    }
    return node;
}

function badge(text, cssClass) {
    return el('span', { className: `badge ${cssClass}`, textContent: text });
}

function safeLink(url, label) {
    if (!url) return document.createTextNode(label || '—');
    if (!/^https?:\/\//i.test(url)) return document.createTextNode(url);
    const a = el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: label || url });
    return a;
}

function formatIso(isoStr) {
    if (!isoStr) return '—';
    try {
        return new Date(isoStr).toLocaleString('sv-SE', { timeZone: 'UTC' }).replace('T', ' ');
    } catch { return isoStr; }
}

function statusBadge(status) {
    const map = { pending: 'badge-pending', approved: 'badge-approved', rejected: 'badge-rejected' };
    const labels = { pending: '待審核', approved: '已核准', rejected: '已駁回' };
    return badge(labels[status] || status || '?', map[status] || 'badge-pending');
}

function confidenceBadge(level) {
    return badge(`可信度 ${level || '?'}`, ({ A: 'badge-A', B: 'badge-B', C: 'badge-C', D: 'badge-D' })[level] || 'badge-D');
}

// ── API & Role Token ──────────────────────────────────────────

function getActiveBearerToken() {
    const input = $('review-api-token');
    const typed = input ? input.value.trim() : '';
    if (typed) return typed;
    if (window.MaterialDemoRole) return window.MaterialDemoRole.getToken();
    return '';
}

function syncTokenBarWithRole() {
    const statusEl = $('review-role-status');
    const tokenInput = $('review-api-token');
    if (window.MaterialDemoRole) {
        const info = window.MaterialDemoRole.getRoleInfo();
        if (statusEl) {
            statusEl.textContent = info.fullLabel;
        }
        if (tokenInput) {
            tokenInput.value = window.MaterialDemoRole.getToken();
        }
    }
}

function buildAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const token = getActiveBearerToken();
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
}

async function apiGet(path) {
    const res = await fetch(path, { headers: buildAuthHeaders() });
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
            throw new Error('權限不足或尚未驗證（401/403）— 請於右上角切換展示身分為「審核員」，或填入有效審核金鑰。');
        }
        throw new Error(data.detail || `HTTP ${res.status}`);
    }
    return res.json();
}

async function apiPost(path, body) {
    const res = await fetch(path, {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
            throw new Error('權限不足或尚未驗證（401/403）— 僅「審核員 (Reviewer)」或「管理員」可執行核准／駁回。');
        }
        throw new Error(data.detail || `HTTP ${res.status}`);
    }
    return data;
}

// ── Queue List ───────────────────────────────────────────────

async function loadQueue() {
    $('queue-loading').classList.remove('hidden');
    $('queue-error').classList.add('hidden');
    $('queue-empty').classList.add('hidden');
    const listEl = $('queue-list');
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    try {
        const path = currentStatus ? `/api/review-queue?status=${encodeURIComponent(currentStatus)}` : '/api/review-queue';
        const data = await apiGet(path);
        const items = Array.isArray(data.items) ? data.items : [];

        // Update pending badge
        if (!currentStatus) {
            const pendingCount = items.filter(i => i.status === 'pending').length;
            $('badge-pending').textContent = pendingCount || '0';
        }

        if (!items.length) {
            $('queue-empty').classList.remove('hidden');
            return;
        }

        for (const item of items) {
            listEl.appendChild(renderQueueItem(item));
        }
    } catch (err) {
        $('queue-error').textContent = `無法載入審核佇列：${err.message}`;
        $('queue-error').classList.remove('hidden');
    } finally {
        $('queue-loading').classList.add('hidden');
    }
}

function renderQueueItem(item) {
    const row = el('div', { className: 'queue-item', role: 'listitem', tabindex: '0' });
    row.setAttribute('data-id', item.id);

    // Info column
    const info = el('div', { className: 'queue-item-info' });
    const targetLabel = item.target_material_id || (item.submission_type === 'data_source' && item.proposed_payload ? item.proposed_payload.title : '');
    const typeLine = `#${item.id} ${item.submission_type || '?'}` + (targetLabel ? ` → ${targetLabel}` : '');
    info.appendChild(el('p', { className: 'queue-item-title', textContent: typeLine }));
    info.appendChild(el('p', {
        className: 'queue-item-sub',
        textContent: `提案者：${item.submitted_by || '?'} ｜ 時間：${formatIso(item.created_at)}`,
    }));
    row.appendChild(info);

    // Badges
    const badges = el('div', { className: 'queue-item-badges' });
    badges.appendChild(statusBadge(item.status));
    badges.appendChild(confidenceBadge(item.confidence_level));
    if (item.is_ai_generated) badges.appendChild(badge('AI 推測', 'badge-ai'));
    else badges.appendChild(badge('人工補充', 'badge-human'));
    row.appendChild(badges);

    // Click → show detail
    const openDetail = () => {
        document.querySelectorAll('.queue-item').forEach(r => r.classList.remove('selected'));
        row.classList.add('selected');
        openDetailPanel(item.id);
    };
    row.addEventListener('click', openDetail);
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(); } });

    return row;
}

// ── Detail Panel ─────────────────────────────────────────────

function tableRow(label, valueNode) {
    const tr = el('tr');
    tr.appendChild(el('th', { textContent: label }));
    const td = el('td');
    if (typeof valueNode === 'string' || valueNode == null) {
        td.textContent = valueNode || '—';
    } else {
        td.appendChild(valueNode);
    }
    tr.appendChild(td);
    return tr;
}

function populateTable(tableId, rows) {
    const tbody = document.querySelector(`#${tableId} tbody`);
    while (tbody.firstChild) tbody.removeChild(tbody.firstChild);
    for (const [label, value] of rows) {
        tbody.appendChild(tableRow(label, value));
    }
}

async function openDetailPanel(itemId) {
    selectedItemId = itemId;
    $('detail-panel').classList.remove('hidden');
    $('detail-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('detail-error').classList.add('hidden');
    $('detail-success').classList.add('hidden');
    $('detail-title').textContent = `Loading item #${itemId}…`;
    $('detail-meta').textContent = '';
    $('decision-section').classList.add('hidden');
    $('detail-ai-warning').classList.add('hidden');

    try {
        const item = await apiGet(`/api/review-queue/${itemId}`);
        renderDetailPanel(item);
    } catch (err) {
        $('detail-error').textContent = `載入提案詳情失敗：${err.message}`;
        $('detail-error').classList.remove('hidden');
    }
}

function renderDetailPanel(item) {
    // Header
    $('detail-title').textContent = `提案 #${item.id}：${item.submission_type}`;
    $('detail-meta').textContent = [
        `狀態：${item.status}`,
        `目標材料：${item.target_material_id || '—'}`,
        `提交時間：${formatIso(item.created_at)}`,
        item.reviewer ? `審核人員：${item.reviewer} @ ${formatIso(item.reviewed_at)}` : null,
    ].filter(Boolean).join('  ·  ');

    // Source info table
    const sourceInfo = item.source_info || {};
    populateTable('detail-source-table', [
        ['提案者 (Submitted By)', item.submitted_by],
        ['資料來源屬性', item.is_ai_generated ? '⚠ AI 生成 / 推估' : '人工填報實測資料'],
        ['可信度等級', item.confidence_level],
        ['驗證狀態', item.verification_status],
        ['來源文件標題', sourceInfo.title || null],
        ['原廠來源網址', sourceInfo.url ? safeLink(sourceInfo.url, sourceInfo.url) : null],
        ['來源備註', sourceInfo.notes || null],
        ['審核備註', item.review_notes || null],
    ]);

    // AI warning
    if (item.is_ai_generated || item.verification_status === 'AI Estimated') {
        $('detail-ai-warning').classList.remove('hidden');
    } else {
        $('detail-ai-warning').classList.add('hidden');
    }

    // Payload table — flatten proposed_payload dict
    const payload = item.proposed_payload || {};
    const payloadRows = Object.entries(payload).map(([k, v]) => {
        const displayVal = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—');
        return [k, displayVal];
    });
    if (!payloadRows.length) payloadRows.push(['(empty)', '—']);
    populateTable('detail-payload-table', payloadRows);

    // Decision section — only for pending items
    if (item.status === 'pending') {
        $('decision-section').classList.remove('hidden');
        // Reset form
        $('reviewer-name').value = '';
        $('review-notes').value = '';
        $('err-reviewer').textContent = '';
        $('err-notes').textContent = '';
        $('reviewer-name').classList.remove('invalid');
    } else {
        $('decision-section').classList.add('hidden');
    }
}

// ── Review Actions ───────────────────────────────────────────

const DISALLOWED = new Set(['ai', 'auto', 'automatic', 'bot', 'system_auto']);

function getReviewerName() {
    const name = ($('reviewer-name').value || '').trim();
    if (!name) {
        $('err-reviewer').textContent = '請填寫審核人員姓名。';
        $('reviewer-name').classList.add('invalid');
        return null;
    }
    if (DISALLOWED.has(name.toLowerCase())) {
        $('err-reviewer').textContent = '審核人員必須為真實人類識別名稱（禁止 ai、auto、bot 等）。';
        $('reviewer-name').classList.add('invalid');
        return null;
    }
    $('err-reviewer').textContent = '';
    $('reviewer-name').classList.remove('invalid');
    return name;
}

async function handleApprove() {
    const reviewer = getReviewerName();
    if (!reviewer) return;

    const confirmed = window.confirm(
        `確定核准提案 #${selectedItemId}？\n\n審核人員：${reviewer}\n\n核准後將正式寫入 Turso (libSQL) 官方材料資料庫。`
    );
    if (!confirmed) return;

    setDecisionButtons(true);
    $('detail-success').classList.add('hidden');
    $('detail-error').classList.add('hidden');

    try {
        await apiPost(`/api/review-queue/${selectedItemId}/approve`, {
            reviewer,
            review_notes: $('review-notes').value.trim() || null,
        });
        $('detail-success').textContent = `✓ 已核准提案 #${selectedItemId}，實測資料已寫入正式資料庫並紀錄於稽核日誌。`;
        $('detail-success').classList.remove('hidden');
        $('decision-section').classList.add('hidden');
        await loadQueue();
        await loadAuditLogs();
    } catch (err) {
        $('detail-error').textContent = `核准失敗：${err.message}`;
        $('detail-error').classList.remove('hidden');
    } finally {
        setDecisionButtons(false);
    }
}

async function handleReject() {
    const reviewer = getReviewerName();
    if (!reviewer) return;

    const notes = ($('review-notes').value || '').trim();
    if (!notes) {
        $('err-notes').textContent = '駁回提案時必須填寫原因。';
        return;
    }
    $('err-notes').textContent = '';

    const confirmed = window.confirm(
        `確定駁回提案 #${selectedItemId}？\n\n審核人員：${reviewer}\n原因：${notes}\n\n此筆駁回紀錄將保留於稽核日誌。`
    );
    if (!confirmed) return;

    setDecisionButtons(true);
    $('detail-success').classList.add('hidden');
    $('detail-error').classList.add('hidden');

    try {
        await apiPost(`/api/review-queue/${selectedItemId}/reject`, {
            reviewer,
            review_notes: notes,
        });
        $('detail-success').textContent = `✗ 已駁回提案 #${selectedItemId}，紀錄已保存於稽核日誌。`;
        $('detail-success').classList.remove('hidden');
        $('decision-section').classList.add('hidden');
        await loadQueue();
        await loadAuditLogs();
    } catch (err) {
        $('detail-error').textContent = `駁回失敗：${err.message}`;
        $('detail-error').classList.remove('hidden');
    } finally {
        setDecisionButtons(false);
    }
}

function setDecisionButtons(disabled) {
    $('btn-approve').disabled = disabled;
    $('btn-reject').disabled = disabled;
    $('btn-approve').textContent = disabled ? '處理中…' : '✓ 核准並寫入資料庫';
    $('btn-reject').textContent = disabled ? '處理中…' : '✗ 駁回提案';
}

// ── Audit Logs ───────────────────────────────────────────────

function actionClass(action) {
    if (!action) return 'action-other';
    if (action.includes('SUBMITTED')) return 'action-submitted';
    if (action.includes('APPROVED')) return 'action-approved';
    if (action.includes('REJECTED')) return 'action-rejected';
    if (action.includes('SOURCE')) return 'action-source';
    return 'action-other';
}

async function loadAuditLogs() {
    $('audit-loading').classList.remove('hidden');
    $('audit-error').classList.add('hidden');
    $('audit-empty').classList.add('hidden');

    const actionFilter = $('audit-action-filter').value;
    const path = `/api/audit-logs?limit=200` + (actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : '');

    try {
        const data = await apiGet(path);
        const logs = Array.isArray(data.audit_logs) ? data.audit_logs : [];
        const tbody = $('audit-tbody');
        while (tbody.firstChild) tbody.removeChild(tbody.firstChild);

        if (!logs.length) {
            $('audit-empty').classList.remove('hidden');
            return;
        }

        for (const log of logs) {
            const tr = el('tr');

            tr.appendChild(el('td', { textContent: formatIso(log.created_at) }));

            const actionTd = el('td');
            actionTd.appendChild(el('span', {
                className: `audit-action-label ${actionClass(log.action)}`,
                textContent: log.action || '—',
            }));
            tr.appendChild(actionTd);

            tr.appendChild(el('td', { textContent: log.entity_type || '—' }));
            tr.appendChild(el('td', { textContent: String(log.entity_id ?? '—') }));
            tr.appendChild(el('td', { textContent: log.actor || '—' }));

            const detailsTd = el('td');
            const detailNode = el('pre', {
                className: 'audit-details',
                textContent: typeof log.details === 'object'
                    ? JSON.stringify(log.details, null, 2)
                    : String(log.details ?? '—'),
            });
            detailsTd.appendChild(detailNode);
            tr.appendChild(detailsTd);

            tbody.appendChild(tr);
        }
    } catch (err) {
        $('audit-error').textContent = `無法載入稽核紀錄：${err.message}`;
        $('audit-error').classList.remove('hidden');
    } finally {
        $('audit-loading').classList.add('hidden');
    }
}

// ── Init ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    syncTokenBarWithRole();
    loadQueue();
    loadAuditLogs();

    window.addEventListener('mi-role-changed', () => {
        syncTokenBarWithRole();
        $('detail-panel').classList.add('hidden');
        selectedItemId = null;
        loadQueue();
        loadAuditLogs();
    });

    const applyTokenBtn = $('btn-apply-token');
    if (applyTokenBtn) {
        applyTokenBtn.addEventListener('click', () => {
            const custom = ($('review-api-token')?.value || '').trim();
            if (window.MaterialDemoRole) {
                window.MaterialDemoRole.setCustomToken(custom);
            }
            loadQueue();
            loadAuditLogs();
        });
    }

    // Tab switching
    document.querySelectorAll('.tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.tab').forEach(t => {
                t.classList.remove('active');
                t.setAttribute('aria-selected', 'false');
            });
            tab.classList.add('active');
            tab.setAttribute('aria-selected', 'true');
            currentStatus = tab.dataset.status || '';

            // Close detail panel on tab switch
            $('detail-panel').classList.add('hidden');
            selectedItemId = null;

            loadQueue();
        });
    });

    // Detail panel close
    $('btn-close-detail').addEventListener('click', () => {
        $('detail-panel').classList.add('hidden');
        selectedItemId = null;
        document.querySelectorAll('.queue-item').forEach(r => r.classList.remove('selected'));
    });

    // Decision buttons
    $('btn-approve').addEventListener('click', handleApprove);
    $('btn-reject').addEventListener('click', handleReject);

    // Audit log filter + refresh
    $('audit-action-filter').addEventListener('change', loadAuditLogs);
    $('btn-refresh-logs').addEventListener('click', loadAuditLogs);
});

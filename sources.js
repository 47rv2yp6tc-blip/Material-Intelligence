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
 * sources.js — Data Sources page logic
 * Uses GET /api/sources and POST /api/sources
 * No external frameworks; all DOM manipulation is XSS-safe (textContent only).
 */

'use strict';

// ── State ────────────────────────────────────────────────────
let allSources = [];

// ── DOM refs (resolved after DOMContentLoaded) ───────────────
const $ = id => document.getElementById(id);

// ── Helpers ──────────────────────────────────────────────────

/**
 * Sanitize a URL string: must start with https:// or http://
 * and must be a valid URL object. Returns null if invalid.
 */
function sanitizeUrl(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';                    // empty is OK (optional field)
    if (!/^https?:\/\//i.test(trimmed)) return null;
    try {
        const u = new URL(trimmed);
        if (!['http:', 'https:'].includes(u.protocol)) return null;
        return u.href;
    } catch {
        return null;
    }
}

function confidenceBadgeClass(level) {
    return ({ A: 'badge-A', B: 'badge-B', C: 'badge-C', D: 'badge-D' })[level] || 'badge-D';
}

function verificationBadgeClass(status) {
    const map = {
        'Experimentally Verified': 'badge-verified',
        'Cross-checked': 'badge-crossed',
        'Source Confirmed': 'badge-confirmed',
        'Unverified': 'badge-unverified',
        'AI Estimated': 'badge-ai',
    };
    return map[status] || 'badge-unverified';
}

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

// ── Render ───────────────────────────────────────────────────

function renderSourceCard(source) {
    const card = el('article', { className: 'source-card', role: 'listitem' });

    // Title
    card.appendChild(el('p', { className: 'source-card-title', textContent: source.title || '—' }));

    // Organisation
    if (source.manufacturer_or_org) {
        card.appendChild(el('p', { className: 'source-card-org', textContent: source.manufacturer_or_org }));
    }

    // Badges row
    const metaRow = el('div', { className: 'source-card-meta' });
    metaRow.appendChild(badge(`Level ${source.confidence_level || '?'}`, confidenceBadgeClass(source.confidence_level)));
    metaRow.appendChild(badge(source.verification_status || 'Unknown', verificationBadgeClass(source.verification_status)));
    if (source.source_type) {
        metaRow.appendChild(el('span', { className: 'tag-type', textContent: source.source_type }));
    }
    card.appendChild(metaRow);

    // URL (safe link)
    if (source.url) {
        const safe = sanitizeUrl(source.url);
        if (safe) {
            const link = el('a', {
                className: 'source-card-url',
                href: safe,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: safe,
                textContent: safe,
            });
            card.appendChild(link);
        }
    }

    // Revision date
    if (source.revision_date) {
        card.appendChild(el('p', { className: 'source-card-revision', textContent: `Revised: ${source.revision_date}` }));
    }

    return card;
}

function applyFilters() {
    const confidence = $('filter-confidence').value;
    const verification = $('filter-verification').value;
    const search = ($('filter-search').value || '').trim().toLowerCase();

    const filtered = allSources.filter(s => {
        if (confidence && s.confidence_level !== confidence) return false;
        if (verification && s.verification_status !== verification) return false;
        if (search) {
            const haystack = [s.title, s.manufacturer_or_org, s.source_type].join(' ').toLowerCase();
            if (!haystack.includes(search)) return false;
        }
        return true;
    });

    renderGrid(filtered);
}

function renderGrid(sources) {
    const grid = $('sources-grid');
    const empty = $('sources-empty');

    // Clear safely
    while (grid.firstChild) grid.removeChild(grid.firstChild);

    if (!sources.length) {
        empty.classList.remove('hidden');
        return;
    }
    empty.classList.add('hidden');
    for (const s of sources) grid.appendChild(renderSourceCard(s));
}

// ── API Calls ─────────────────────────────────────────────────

async function loadSources() {
    $('sources-loading').classList.remove('hidden');
    $('sources-error').classList.add('hidden');
    $('sources-empty').classList.add('hidden');

    try {
        const res = await fetch('/api/sources');
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        allSources = Array.isArray(data.sources) ? data.sources : [];
        $('sources-count').textContent = allSources.length;
        applyFilters();
    } catch (err) {
        $('sources-error').textContent = `Failed to load data sources: ${err.message}`;
        $('sources-error').classList.remove('hidden');
    } finally {
        $('sources-loading').classList.add('hidden');
    }
}

async function submitSource(payload) {
    const role = window.MaterialDemoRole ? window.MaterialDemoRole.getRole() : '';
    const token = window.MaterialDemoRole ? window.MaterialDemoRole.getToken() : '';
    if (!token) {
        throw new Error('尚未解鎖寫入權限 — 請先點擊右上角「🔒 工程師」（密碼 eng2026）或「🔒 審核員」後再送出。');
    }
    const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };

    // 工程師 (submitter) 必須先送入審核佇列，經審核員核准後才寫入正式資料來源庫
    if (role !== 'reviewer') {
        const verification = payload.verification_status === 'AI Estimated'
            ? 'Source Confirmed'
            : (payload.verification_status || 'Source Confirmed');
        const reviewPayload = {
            submission_type: 'data_source',
            target_material_id: null,
            target_grade_record_id: null,
            proposed_payload: payload,
            source_info: {
                title: payload.title,
                url: payload.url || null,
                notes: [payload.manufacturer_or_org, payload.source_type].filter(Boolean).join(' · ') || null,
            },
            submitted_by: 'engineer_ui',
            is_ai_generated: false,
            confidence_level: payload.confidence_level,
            verification_status: verification,
        };
        const res = await fetch('/api/review-queue', {
            method: 'POST',
            headers,
            body: JSON.stringify(reviewPayload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
            throw new Error('權限驗證未通過（401/403）— 請先於右上角切換為「🔒 工程師」並完成密碼驗證。');
        }
        if (!res.ok) {
            throw new Error(data.detail || `Server error ${res.status}`);
        }
        return { queued: true, item: data };
    }

    const res = await fetch('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
        throw new Error('權限驗證未通過（401/403）— 請先於右上角切換為「🔒 審核員」並完成密碼驗證。');
    }
    if (!res.ok) {
        throw new Error(data.detail || `Server error ${res.status}`);
    }
    return { queued: false, source: data };
}

// ── Form Logic ───────────────────────────────────────────────

function clearFormErrors() {
    ['err-title', 'err-url', 'err-confidence'].forEach(id => {
        const el = $(id);
        if (el) el.textContent = '';
    });
    ['f-title', 'f-url', 'f-confidence'].forEach(id => {
        const el = $(id);
        if (el) el.classList.remove('invalid');
    });
}

function validateForm() {
    let valid = true;

    const title = $('f-title').value.trim();
    if (!title) {
        $('err-title').textContent = 'Title is required.';
        $('f-title').classList.add('invalid');
        valid = false;
    }

    const urlRaw = $('f-url').value.trim();
    if (urlRaw) {
        const safe = sanitizeUrl(urlRaw);
        if (safe === null) {
            $('err-url').textContent = 'URL must start with https:// or http://';
            $('f-url').classList.add('invalid');
            valid = false;
        }
    }

    const confidence = $('f-confidence').value;
    if (!confidence) {
        $('err-confidence').textContent = 'Confidence level is required.';
        $('f-confidence').classList.add('invalid');
        valid = false;
    }

    return valid;
}

function buildPayload() {
    const urlRaw = $('f-url').value.trim();
    return {
        title: $('f-title').value.trim(),
        manufacturer_or_org: $('f-org').value.trim() || null,
        url: sanitizeUrl(urlRaw) || null,
        revision_date: $('f-revision-date').value || null,
        source_type: $('f-source-type').value || null,
        confidence_level: $('f-confidence').value,
        verification_status: $('f-verification').value || 'Source Confirmed',
        classification: $('f-classification').value.trim() || null,
        reliability_reason: $('f-reliability-reason').value.trim() || null,
        data_limitation: $('f-data-limitation').value.trim() || null,
    };
}

function resetForm() {
    $('add-source-form').reset();
    clearFormErrors();
    $('form-success').classList.add('hidden');
    $('form-error').classList.add('hidden');
}

// ── Init ─────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    loadSources();

    // Filter listeners
    $('filter-confidence').addEventListener('change', applyFilters);
    $('filter-verification').addEventListener('change', applyFilters);
    $('filter-search').addEventListener('input', applyFilters);

    $('btn-clear-filter').addEventListener('click', () => {
        $('filter-confidence').value = '';
        $('filter-verification').value = '';
        $('filter-search').value = '';
        applyFilters();
    });

    // Open / close add panel
    $('btn-open-add-form').addEventListener('click', () => {
        $('add-source-panel').classList.toggle('hidden');
        if (!$('add-source-panel').classList.contains('hidden')) {
            $('add-source-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });

    $('btn-cancel-add').addEventListener('click', () => {
        $('add-source-panel').classList.add('hidden');
        resetForm();
    });

    // Form submit
    $('add-source-form').addEventListener('submit', async e => {
        e.preventDefault();
        clearFormErrors();
        $('form-success').classList.add('hidden');
        $('form-error').classList.add('hidden');

        if (!validateForm()) return;

        const btn = $('btn-submit-source');
        btn.disabled = true;
        btn.textContent = 'Adding…';

        try {
            const payload = buildPayload();
            const result = await submitSource(payload);

            const okBox = $('form-success');
            okBox.replaceChildren();
            if (result.queued) {
                okBox.appendChild(document.createTextNode(
                    `✓ 已送交審核提案 #${result.item.id}（${payload.title}），狀態為「待審核 (pending)」，需經審核員核准後方可正式加入資料來源庫。 `
                ));
                const link = document.createElement('a');
                link.href = 'review.html';
                link.textContent = '前往審核中心進行核准 →';
                link.style.fontWeight = '600';
                okBox.appendChild(link);
            } else {
                okBox.textContent = `✓ Source "${payload.title}" added successfully.`;
                await loadSources();
            }
            okBox.classList.remove('hidden');
            $('add-source-form').reset();
            clearFormErrors();
        } catch (err) {
            $('form-error').textContent = `Error: ${err.message}`;
            $('form-error').classList.remove('hidden');
        } finally {
            btn.disabled = false;
            btn.textContent = 'Add Source';
        }
    });
});

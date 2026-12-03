/**
 * Password-protected Role Switcher for Material Intelligence.
 */
(function () {
    "use strict";

    var STORAGE_KEY = "mi_demo_role";
    var CUSTOM_TOKEN_KEY = "mi_custom_bearer_token";
    var AUTH_SIG_KEY = "mi_role_auth_sig";

    var ROLES = {
        submitter: {
            id: "submitter",
            label: "工程師",
            fullLabel: "工程師 (Submitter)",
            token: "demo-submitter-key",
            sha256: ["dee3f9217c24661bb07ae9e4f2a6a958405eaed8244094cd065590c219b43bc3", "a9a634b2a16124e4cfc3d9b1ad4f772e865cbfed2eaf2025752cd0e3df15e37b"],
            fnv1a: ["46518011", "17d25495"]
        },
        reviewer: {
            id: "reviewer",
            label: "審核員",
            fullLabel: "審核員 (Reviewer)",
            token: "demo-reviewer-key",
            sha256: ["07f76118a51b18d5f0c30fb30546b007aa8096bbeca8362e2e3447f856d74bc8", "a9a634b2a16124e4cfc3d9b1ad4f772e865cbfed2eaf2025752cd0e3df15e37b"],
            fnv1a: ["0e2ae2b0", "17d25495"]
        },
        guest: {
            id: "guest",
            label: "訪客",
            fullLabel: "訪客檢視 (Guest)",
            token: ""
        }
    };

    function fnv1a(str) {
        var bytes = new TextEncoder().encode(str);
        var h = 0x811c9dc5;
        for (var i = 0; i < bytes.length; i++) {
            h ^= bytes[i];
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return ("00000000" + h.toString(16)).slice(-8);
    }

    async function verifyRolePassword(roleId, password) {
        var info = ROLES[roleId];
        if (!info || !info.sha256) return true;
        if (!password) return false;
        if (window.crypto && window.crypto.subtle) {
            var buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
            var hex = Array.from(new Uint8Array(buf)).map(function (b) {
                return b.toString(16).padStart(2, "0");
            }).join("");
            return info.sha256.indexOf(hex) !== -1;
        }
        return info.fnv1a.indexOf(fnv1a(password)) !== -1;
    }

    function getRole() {
        try {
            var stored = localStorage.getItem(STORAGE_KEY);
            if (stored === "submitter" || stored === "reviewer") {
                var sig = sessionStorage.getItem(AUTH_SIG_KEY) || "";
                if (sig.indexOf(stored + ":") === 0) return stored;
                localStorage.setItem(STORAGE_KEY, "guest");
                return "guest";
            }
        } catch (e) {}
        return "guest";
    }

    function getCustomToken() {
        try { return localStorage.getItem(CUSTOM_TOKEN_KEY) || ""; } catch (e) { return ""; }
    }

    function setCustomToken(token) {
        try {
            if (token) localStorage.setItem(CUSTOM_TOKEN_KEY, token);
            else localStorage.removeItem(CUSTOM_TOKEN_KEY);
        } catch (e) {}
    }

    function getToken() {
        var custom = getCustomToken().trim();
        if (custom) return custom;
        var role = getRole();
        return ROLES[role] ? ROLES[role].token : "";
    }

    function getRoleInfo() {
        return ROLES[getRole()] || ROLES.guest;
    }

    function commitRole(roleId) {
        var validRole = ROLES[roleId] ? roleId : "guest";
        try {
            localStorage.setItem(STORAGE_KEY, validRole);
            localStorage.removeItem(CUSTOM_TOKEN_KEY);
            if (validRole === "guest") {
                sessionStorage.removeItem(AUTH_SIG_KEY);
            } else {
                sessionStorage.setItem(AUTH_SIG_KEY, validRole + ":" + ROLES[validRole].fnv1a[0]);
            }
        } catch (e) {}
        renderAllSwitchers();
        window.dispatchEvent(new CustomEvent("mi-role-changed", {
            detail: { role: validRole, token: getToken(), info: getRoleInfo() }
        }));
    }

    function openPasswordModal(roleId) {
        var info = ROLES[roleId];
        if (!info) return;
        var existing = document.getElementById("mi-role-auth-modal");
        if (existing) existing.remove();

        var overlay = document.createElement("div");
        overlay.id = "mi-role-auth-modal";
        overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;";

        var card = document.createElement("div");
        card.style.cssText = "background:#ffffff;color:#0f172a;border-radius:12px;max-width:380px;width:100%;padding:20px;box-shadow:0 20px 40px rgba(15,23,42,0.25);border:1px solid #cbd5e1;font-family:inherit;";

        var title = document.createElement("h3");
        title.style.cssText = "margin:0 0 8px 0;font-size:1.05rem;font-weight:700;";
        title.textContent = "身分權限驗證：" + info.fullLabel;
        card.appendChild(title);

        var desc = document.createElement("p");
        desc.style.cssText = "margin:0 0 12px 0;font-size:0.86rem;color:#475569;line-height:1.45;";
        desc.textContent = "切換至「" + info.label + "」權限需輸入授權密碼，以確保材料資料庫與審核紀錄完整性。";
        card.appendChild(desc);

        var input = document.createElement("input");
        input.type = "password";
        input.placeholder = "請輸入驗證密碼…";
        input.autocomplete = "current-password";
        input.style.cssText = "width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #94a3b8;border-radius:8px;font-size:0.92rem;margin-bottom:8px;";
        card.appendChild(input);

        var err = document.createElement("div");
        err.style.cssText = "min-height:18px;font-size:0.82rem;color:#dc2626;margin-bottom:10px;font-weight:600;";
        card.appendChild(err);

        var actions = document.createElement("div");
        actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";

        var cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.textContent = "取消";
        cancelBtn.style.cssText = "padding:7px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:0.86rem;font-weight:600;cursor:pointer;";

        var confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.textContent = "驗證並切換";
        confirmBtn.style.cssText = "padding:7px 14px;border-radius:8px;border:none;background:#0f172a;color:#ffffff;font-size:0.86rem;font-weight:600;cursor:pointer;";

        function closeModal() { overlay.remove(); }

        async function handleConfirm() {
            confirmBtn.disabled = true;
            var ok = await verifyRolePassword(roleId, input.value);
            confirmBtn.disabled = false;
            if (ok) {
                closeModal();
                commitRole(roleId);
            } else {
                err.textContent = "密碼錯誤，請重新輸入授權密碼。";
                input.value = "";
                input.focus();
            }
        }

        cancelBtn.addEventListener("click", closeModal);
        confirmBtn.addEventListener("click", handleConfirm);
        overlay.addEventListener("click", function (e) { if (e.target === overlay) closeModal(); });
        input.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); handleConfirm(); }
            else if (e.key === "Escape") { closeModal(); }
        });

        actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        card.appendChild(actions);
        overlay.appendChild(card);
        document.body.appendChild(overlay);
        setTimeout(function () { input.focus(); }, 30);
    }

    function setRole(roleId) {
        var validRole = ROLES[roleId] ? roleId : "guest";
        if (validRole === "guest" || getRole() === validRole) {
            commitRole(validRole);
            return;
        }
        openPasswordModal(validRole);
    }

    function renderSwitcher(container) {
        var currentRole = getRole();
        while (container.firstChild) container.removeChild(container.firstChild);

        var label = document.createElement("span");
        label.className = "role-switcher-label";
        label.textContent = "展示身分：";
        container.appendChild(label);

        var group = document.createElement("div");
        group.className = "role-pill-group";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "展示角色切換");

        ["submitter", "reviewer", "guest"].forEach(function (roleKey) {
            var info = ROLES[roleKey];
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "role-pill" + (currentRole === roleKey ? " active role-" + roleKey : "");
            btn.textContent = roleKey === "guest" ? info.label : "🔒 " + info.label;
            btn.title = info.fullLabel;
            btn.setAttribute("aria-pressed", currentRole === roleKey ? "true" : "false");
            btn.addEventListener("click", function () { setRole(roleKey); });
            group.appendChild(btn);
        });

        container.appendChild(group);
    }

    function syncNavVisibility(roleId) {
        var isPrivileged = (roleId === "submitter" || roleId === "reviewer");
        var links = document.querySelectorAll('a[href*="sources.html"], a[href*="review.html"]');
        for (var i = 0; i < links.length; i++) {
            if (links[i].closest(".nav-links") || links[i].closest("nav")) {
                links[i].style.display = isPrivileged ? "" : "none";
            }
        }

        var path = (window.location.pathname || "").toLowerCase();
        var isRestrictedPage = path.indexOf("sources.html") !== -1 || path.indexOf("review.html") !== -1;
        var mainEl = document.querySelector("main");
        var gateId = "mi-role-page-gate";
        var existingGate = document.getElementById(gateId);

        if (isRestrictedPage && !isPrivileged) {
            if (mainEl) mainEl.style.display = "none";
            if (!existingGate && document.body) {
                var gate = document.createElement("div");
                gate.id = gateId;
                gate.style.cssText = "max-width:480px;margin:72px auto;padding:28px 24px;background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 10px 25px rgba(15,23,42,0.08);text-align:center;";

                var h = document.createElement("h2");
                h.style.cssText = "margin:0 0 10px 0;font-size:1.15rem;color:#0f172a;";
                h.textContent = "此頁面僅限工程師或審核員存取";

                var desc = document.createElement("p");
                desc.style.cssText = "margin:0 0 18px 0;font-size:0.9rem;color:#475569;line-height:1.5;";
                desc.textContent = "「資料來源」與「審核中心」屬於內部資料治理功能，請先切換為「🔒 工程師」或「🔒 審核員」並完成密碼驗證。";

                var btnWrap = document.createElement("div");
                btnWrap.style.cssText = "display:flex;justify-content:center;gap:10px;flex-wrap:wrap;";
                ["submitter", "reviewer"].forEach(function (rk) {
                    var b = document.createElement("button");
                    b.type = "button";
                    b.textContent = "解鎖 " + ROLES[rk].label;
                    b.style.cssText = "padding:8px 16px;border-radius:8px;border:none;background:#0f172a;color:#fff;font-weight:600;font-size:0.88rem;cursor:pointer;";
                    b.addEventListener("click", function () { openPasswordModal(rk); });
                    btnWrap.appendChild(b);
                });

                gate.appendChild(h);
                gate.appendChild(desc);
                gate.appendChild(btnWrap);
                document.body.appendChild(gate);
            }
        } else {
            if (existingGate) existingGate.remove();
            if (mainEl) mainEl.style.display = "";
        }
    }

    function renderAllSwitchers() {
        var currentRole = getRole();
        syncNavVisibility(currentRole);
        var containers = document.querySelectorAll(".demo-role-switcher");
        for (var i = 0; i < containers.length; i++) renderSwitcher(containers[i]);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", renderAllSwitchers);
    } else {
        renderAllSwitchers();
    }

    window.MaterialDemoRole = {
        getRole: getRole,
        getRoleInfo: getRoleInfo,
        getToken: getToken,
        setRole: setRole,
        setCustomToken: setCustomToken,
        getCustomToken: getCustomToken,
        render: renderAllSwitchers
    };
})();

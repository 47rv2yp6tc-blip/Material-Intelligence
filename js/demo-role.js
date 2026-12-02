/**
 * Shared one-click Demo Role Switcher stored in localStorage.
 * Allows instant switching between Submitter, Reviewer, and Guest in live demos.
 */
(function () {
    "use strict";

    var STORAGE_KEY = "mi_demo_role";
    var CUSTOM_TOKEN_KEY = "mi_custom_bearer_token";

    var ROLES = {
        submitter: {
            id: "submitter",
            label: "工程師",
            fullLabel: "工程師 (Submitter)",
            token: "demo-submitter-key"
        },
        reviewer: {
            id: "reviewer",
            label: "審核員",
            fullLabel: "審核員 (Reviewer)",
            token: "demo-reviewer-key"
        },
        guest: {
            id: "guest",
            label: "訪客",
            fullLabel: "訪客檢視 (Guest)",
            token: ""
        }
    };

    function getRole() {
        try {
            var stored = localStorage.getItem(STORAGE_KEY);
            if (stored && ROLES[stored]) {
                return stored;
            }
        } catch (e) {
            // Ignore storage errors
        }
        return "guest";
    }

    function getCustomToken() {
        try {
            return localStorage.getItem(CUSTOM_TOKEN_KEY) || "";
        } catch (e) {
            return "";
        }
    }

    function setCustomToken(token) {
        try {
            if (token) {
                localStorage.setItem(CUSTOM_TOKEN_KEY, token);
            } else {
                localStorage.removeItem(CUSTOM_TOKEN_KEY);
            }
        } catch (e) {
            // Ignore storage errors
        }
    }

    function getToken() {
        var custom = getCustomToken().trim();
        if (custom) {
            return custom;
        }
        var role = getRole();
        return ROLES[role] ? ROLES[role].token : "";
    }

    function getRoleInfo() {
        var role = getRole();
        return ROLES[role] || ROLES.guest;
    }

    function setRole(roleId) {
        var validRole = ROLES[roleId] ? roleId : "guest";
        try {
            localStorage.setItem(STORAGE_KEY, validRole);
            // Clear custom override when user explicitly switches preset role
            localStorage.removeItem(CUSTOM_TOKEN_KEY);
        } catch (e) {
            // Ignore storage errors
        }
        renderAllSwitchers();
        window.dispatchEvent(
            new CustomEvent("mi-role-changed", {
                detail: {
                    role: validRole,
                    token: getToken(),
                    info: getRoleInfo()
                }
            })
        );
    }

    function renderSwitcher(container) {
        var currentRole = getRole();
        while (container.firstChild) {
            container.removeChild(container.firstChild);
        }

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
            btn.textContent = info.label;
            btn.title = info.fullLabel;
            btn.setAttribute("aria-pressed", currentRole === roleKey ? "true" : "false");
            btn.addEventListener("click", function () {
                setRole(roleKey);
            });
            group.appendChild(btn);
        });

        container.appendChild(group);
    }

    function renderAllSwitchers() {
        var containers = document.querySelectorAll(".demo-role-switcher");
        for (var i = 0; i < containers.length; i++) {
            renderSwitcher(containers[i]);
        }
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

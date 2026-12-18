const { fileURLToPath } = require("url");

let currentTarget = null;

// nativeImage needs a real file path, not a relative URL
function toAbsIcon(icon) {
    if (!icon) return null;
    try {
        const u = new URL(icon, document.baseURI);
        return u.protocol === "file:" ? fileURLToPath(u) : null;
    } catch { return null; }
}

/**
 * items: { titleholder } | { titlegroup } |
 *        { label, icon, disabled, action } |
 *        { type: "checkbox"|"radio", label, checked, onchange, disabled }
 */
async function showContextMenu(x, y, items) {
    const payload = items.map((item, i) => {
        if (item.titleholder) return { kind: "title", label: item.titleholder };
        if (item.titlegroup)  return { kind: "group", label: item.titlegroup };
        return {
            id: i,
            kind: item.type === "checkbox" ? "checkbox" : item.type === "radio" ? "radio" : "normal",
            label: item.label || "",
            icon: toAbsIcon(item.icon),
            checked: !!item.checked,
            enabled: !item.disabled
        };
    });

    isonContextMenu = true;
    let res;
    try {
        res = await ipcRenderer.invoke("contextmenu:show", {
            items: payload,
            x: Math.round(x),
            y: Math.round(y)
        });
    } finally {
        isonContextMenu = false;
    }
    if (!res) return; // dismissed

    const item = items[res.id];
    if (!item) return;

    if (item.type === "checkbox" || item.type === "radio") {
        item.checked = res.checked;
        if (typeof item.onchange === "function") item.onchange(res.checked);
    } else if (typeof item.action === "function") {
        item.action();
    }
}

function hideContextMenu() {
    ipcRenderer.send("contextmenu:close");
}
const hideContextMenuAlt = hideContextMenu;

function registerContextMenu(ev, element, items) {
    ev.preventDefault();
    currentTarget = element;
    return showContextMenu(ev.clientX, ev.clientY, items);
}

function registerContextMenuonButton(ev, element, items) {
    ev.preventDefault();
    currentTarget = element;
    const r = element.getBoundingClientRect();
    return showContextMenu(r.left, r.top + r.height / 2, items);
}

function registerContextMenuonAltMenu(ev, element, items) {
    ev.preventDefault();
    hideContextMenuAlt();
    currentTarget = element;
    const r = element.getBoundingClientRect();
    return showContextMenu(r.left, r.bottom, items);
}
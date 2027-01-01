const { ipcRenderer } = require("electron");
const fs = require("fs");
const path = require("path");
const {
  CAPTION_SETTING_FIELDS,
  getSettingsStorageKey,
} = require("./system/settings-storage");

const DEFAULT_COLOR_VALUES = {
  micLight: "#ff4343",
  micDark: "#ef6950",
  samplerLight: "#ffb900",
  samplerDark: "#d7b760",
  listenLight: "#00b294",
  listenDark: "#94eaef",
  SFXSTUDIO_SCOPE_COLOR0: "#dfff93",
  SFXSTUDIO_SCOPE_COLOR1: "#fc007e",
  accentColor: "#ff0000",
  bgColor: "#000000",
  textColor: "#ffffff",
  strokeColor: "#000000",
};
const isValidColor = (value) =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

const source = fs.readFileSync(path.join(__dirname, "settings-panel.html"), "utf8");
const sourceDocument = new DOMParser().parseFromString(source, "text/html");
const settingsMarkup = sourceDocument.querySelector(
  '.ANDROMEDA_APP_CONTAINER[data-screen="ANDROMEDA_SETTINGS"]',
);

if (!settingsMarkup) {
  throw new Error("Unable to find the settings panel in settings-panel.html.");
}

settingsMarkup.removeAttribute("hidden");
const settingsRoot = document.getElementById("settingsRoot");
const settingsPanel = document.importNode(settingsMarkup, true);
settingsRoot.appendChild(settingsPanel);

const tabButtons = settingsPanel.querySelectorAll(".settingsbuttonTab");
const settingsPages = ["A", "B", "C", "F", "G", "H"];

tabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    tabButtons.forEach((tab) =>
      tab.setAttribute("aria-details", "onInactiveTab"),
    );
    button.setAttribute("aria-details", "onActiveTab");
    document.getElementById("tabSettings").scrollTo({
      left: button.offsetLeft - 24,
      behavior: "smooth",
    });

    settingsPages.forEach((page) => {
      const section = document.getElementById(`settings_page${page}`);
      section.style.display =
        page === button.dataset.settingspage ? "flex" : "none";
    });
  });
});

document.querySelector('.settingsbuttonTab[data-settingspage="G"]').click();

document.getElementById("tabSettings").addEventListener("wheel", (event) => {
  event.preventDefault();
  event.currentTarget.scrollBy({
    left: event.deltaY,
    behavior: "smooth",
  });
});

function getElementPath(element) {
  return element.dataset.settingsAction || null;
}

function getStoredColor(id, fallback) {
  let value;
  if (Object.hasOwn(CAPTION_SETTING_FIELDS, id)) {
    const settings = JSON.parse(localStorage.getItem("captionSettings") || "{}");
    value = settings[CAPTION_SETTING_FIELDS[id]];
  } else {
    value = localStorage.getItem(getSettingsStorageKey(id));
  }

  return isValidColor(value) ? value : fallback;
}

const inlineActions = new Map([
  ["resetColor()", "resetColor"],
  ["resetColorScopes();", "resetColorScopes"],
  ["audiotest()", "audiotest"],
  ["audiotestSurround()", "audiotestSurround"],
  ["ipcRenderer.send('map')", "openMap"],
  ["document.getElementById('fontFamily').value = `Roboto`; updateCaptionSettings();", "resetCaptionFont"],
  ["document.getElementById('bgColor').value = `#000000`; updateCaptionSettings();", "resetCaptionBackground"],
  ["document.getElementById('textColor').value = `#ffffff`; updateCaptionSettings();", "resetCaptionText"],
  ["document.getElementById('strokeColor').value = `#000000`; updateCaptionSettings();", "resetCaptionStroke"],
  ["document.getElementById('edgeStyle').value = `none`; updateCaptionSettings();", "resetCaptionEdge"],
]);

settingsPanel.addEventListener(
  "click",
  (event) => {
    const colorInput = event.target.closest('input[type="color"]');
    if (colorInput && settingsPanel.contains(colorInput)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const currentColor = getStoredColor(colorInput.id, colorInput.value);
      colorInput.value = currentColor;
      ipcRenderer.send("open-color-dialog", currentColor, colorInput.id);
      return;
    }

    const button = event.target.closest("button");
    if (!button || !settingsPanel.contains(button)) return;

    if (button.id === "closesettings") {
      event.preventDefault();
      event.stopImmediatePropagation();
      ipcRenderer.send("close-settings-window");
      return;
    }

    if (button.matches(".settingsbuttonTab")) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    ipcRenderer.send("settings-window-control", {
      eventType: "click",
      id: button.id || null,
      action:
        getElementPath(button) ||
        inlineActions.get(button.getAttribute("onclick")) ||
        null,
    });
  },
  true,
);

ipcRenderer.on("settings-color-selected", (_event, id, color) => {
  const input = settingsPanel.querySelector(`#${CSS.escape(id)}`);
  if (!(input instanceof HTMLInputElement) || input.type !== "color") return;

  input.value = color;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});

["input", "change"].forEach((eventType) => {
  settingsPanel.addEventListener(eventType, (event) => {
    const control = event.target;
    if (!control.id) return;

    ipcRenderer.send("settings-window-control", {
      eventType,
      id: control.id,
      value: control.value,
      checked:
        control instanceof HTMLInputElement && control.type === "checkbox"
          ? control.checked
          : undefined,
      options:
        control instanceof HTMLSelectElement
          ? Array.from(control.options, (option) => ({
              value: option.value,
              label: option.textContent,
              disabled: option.disabled,
            }))
          : undefined,
    });
  });
});

function updateControl(element, item) {
  if (!element) return;

  if (item.options && element instanceof HTMLSelectElement) {
    const optionsChanged =
      element.options.length !== item.options.length ||
      Array.from(element.options).some(
        (option, index) =>
          option.value !== item.options[index].value ||
          option.textContent !== item.options[index].label,
      );

    if (optionsChanged) {
      element.replaceChildren(
        ...item.options.map((option) => {
          const node = document.createElement("option");
          node.value = option.value;
          node.textContent = option.label;
          node.disabled = Boolean(option.disabled);
          return node;
        }),
      );
    }
  }

  if (item.value !== undefined && item.value !== null && "value" in element) {
    let value = String(item.value);
    if (element instanceof HTMLInputElement && element.type === "color") {
      if (isValidColor(value)) {
        element.value = value;
      } else {
        console.warn(`Ignoring invalid saved color for "${element.id}".`, value);
        element.value =
          DEFAULT_COLOR_VALUES[element.id] ||
          (isValidColor(element.value) ? element.value : "#000000");
      }
    } else {
      element.value = value;
    }
  }
  if (item.checked !== undefined && "checked" in element) {
    element.checked =
      item.checked === true ||
      item.checked === "true" ||
      item.checked === "1";
  }
  if ("disabled" in element && item.disabled !== undefined) {
    element.disabled = Boolean(item.disabled);
  }
  if ("hidden" in element && item.hidden !== undefined) {
    element.hidden = Boolean(item.hidden);
  }
  if (item.title !== undefined && "title" in element) {
    element.title = item.title;
  }
  if (item.src !== undefined && "src" in element) {
    element.src = item.src;
  }
  if (item.html !== undefined && element instanceof HTMLElement) {
    element.innerHTML = item.html;
  }
  if (item.display !== undefined && element instanceof HTMLElement) {
    element.style.display = item.display;
  }
  if (item.previewStyle !== undefined && element instanceof HTMLElement) {
    element.style.cssText = item.previewStyle;
  }
  if (item.textContent !== undefined && element.childElementCount === 0) {
    element.textContent = item.textContent;
  }
}

function applySettingsState(state) {
  if (!state) return;

  document.body.className = state.bodyClass || "";
  for (const [name, value] of Object.entries(state.bodyData || {})) {
    document.body.dataset[name] = value;
  }
  for (const [name, value] of Object.entries(state.rootData || {})) {
    document.documentElement.dataset[name] = value;
  }
  for (const [name, value] of Object.entries(state.rootVariables || {})) {
    document.documentElement.style.setProperty(name, value);
  }

  for (const [id, value] of Object.entries(state.values || {})) {
    const element = settingsPanel.querySelector(`#${CSS.escape(id)}`);
    let resolvedValue = value;
    if (
      element instanceof HTMLInputElement &&
      element.type === "color" &&
      value !== null &&
      value !== undefined &&
      !isValidColor(String(value))
    ) {
      console.warn(
        `Restoring default color for "${id}" from invalid saved value.`,
        value,
      );
      resolvedValue =
        DEFAULT_COLOR_VALUES[id] ||
        (isValidColor(element.value) ? element.value : "#000000");
      ipcRenderer.send("settings-window-control", {
        eventType: "change",
        id,
        value: resolvedValue,
      });
    }
    const storedValue =
      element instanceof HTMLInputElement && element.type === "checkbox"
        ? { checked: resolvedValue }
        : { value: resolvedValue };
    updateControl(element, storedValue);
  }

  for (const item of state.runtime || []) {
    updateControl(settingsPanel.querySelector(`#${CSS.escape(item.id)}`), item);
  }
}

ipcRenderer.on("settings-window-sync-state", (_event, state) => {
  applySettingsState(state);
});

ipcRenderer.on("settings-window-state-update", (_event, update) => {
  if (update?.id) {
    updateControl(
      settingsPanel.querySelector(`#${CSS.escape(update.id)}`),
      update,
    );
  }
});

ipcRenderer.send("settings-window-ready", {
  controlIds: Array.from(settingsPanel.querySelectorAll("[id]"), (element) => element.id),
  storageKeys: Array.from(
    new Set(
      Array.from(
        settingsPanel.querySelectorAll("input[id], select[id], textarea[id]"),
        (element) => getSettingsStorageKey(element.id),
      ),
    ),
  ),
});

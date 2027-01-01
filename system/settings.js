const {
  CAPTION_SETTING_FIELDS: SETTINGS_CAPTION_FIELDS,
  VIDEO_SETTING_FIELDS: SETTINGS_VIDEO_FIELDS,
} = require("./system/settings-storage.js");

function mixHexColors(color1, color2, ratio = 0.5) {
  const hexToRgb = (hex) => {
    hex = hex.replace(/^#/, "");
    if (hex.length === 3)
      hex = hex
        .split("")
        .map((c) => c + c)
        .join("");
    const bigint = parseInt(hex, 16);
    return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
  };

  const rgbToHex = (rgb) =>
    "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");

  const rgb1 = hexToRgb(color1);
  const rgb2 = hexToRgb(color2);
  const mixed = rgb1.map((c, i) => c * (1 - ratio) + rgb2[i] * ratio);

  return rgbToHex(mixed);
}

function hexToNormalFilter(hex) {
  hex = hex.replace(/^#/, "");
  if (hex.length === 3)
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");

  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;

  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
  }

  let h = 0;
  if (delta !== 0) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  // Use fixed-point precision to avoid snapping
  const brightness = +(l + 0.5).toFixed(2) * 100;
  const saturation = +s.toFixed(2) * 150;
  const hue = Math.round(h); // You can also use Math.floor(h) for smoother transitions

  return `brightness(${Math.round(brightness)}%) saturate(${Math.round(saturation)}%) hue-rotate(${hue}deg)`;
}

function applyAccentColor(hex) {
  const isValidHex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
  if (!isValidHex.test(hex)) {
    console.warn(`Invalid hex code: "${hex}". Accent color not applied.`);
    return;
  }

  const lightMix = mixHexColors(hex, "#242424", 0.5);
  const darkMix = mixHexColors(hex, "#f7f7f7", 0.5);

  removeStyle(); // Remove previous style before applying new one

  const style = document.createElement("style");
  style.id = "accent-style"; // Unique ID for removal

  const rgb1 = hexToRgbColor(lightMix);
  const color1 = new Color(...rgb1);
  const solver1 = new Solver(color1);
  const result1 = solver1.solve();

  const rgb2 = hexToRgbColor(darkMix);
  const color2 = new Color(...rgb2);
  const solver2 = new Solver(color2);
  const result2 = solver2.solve();

  style.innerHTML = `
  :root {
    --defaultcolorlight: ${lightMix};
    --defaultcolordark: ${darkMix};
    --defaultcolorlight-secondary: ${generatePalette(lightMix).secondary};
    --defaultcolordark-secondary: ${generatePalette(darkMix).secondary};
    --defaultcolorlight-tertiary: ${generatePalette(lightMix).tertiary};
    --defaultcolordark-tertiary: ${generatePalette(darkMix).tertiary};
  }


  @media (prefers-color-scheme: light) {
    :root {
      --filter-imgcolor: ${result1.css}
    }
  }

  @media (prefers-color-scheme: dark) {
    :root {
      --filter-imgcolor: ${result2.css}
    }
  }
`;

  document.head.appendChild(style);
}

function removeStyle() {
  const existingStyle = document.getElementById("accent-style");
  if (existingStyle) {
    existingStyle.remove();
  }
}

let preservesPitchGlobal;
let isAudioWatermark = false;

function preservesPitch(boolean) {
  preservesPitchGlobal = boolean;
  document.getElementById("mediaA").preservesPitch = boolean;
  document.getElementById("mediaB").preservesPitch = boolean;
  document.getElementById("mediaC").preservesPitch = boolean;
  document.getElementById("mediaD").preservesPitch = boolean;
  document.getElementById("media1").preservesPitch = boolean;
  document.getElementById("media2").preservesPitch = boolean;
}

function loadSettings() {
  const useAccentColor = localStorage.getItem("useAccentColor") === "true";
  const usePerformanceMode =
    localStorage.getItem("usePerformanceMode") === "true";
  const accentColor = localStorage.getItem("accentColor") || "#ff0000";
  const timestretch = localStorage.getItem("timestretch") === "true";

  preservesPitch(timestretch);

  if (useAccentColor) applyAccentColor(accentColor);
  applyPerformanceMode(usePerformanceMode);
  ipcRenderer.send("colorsavestate");
}

function applyPerformanceMode(enabled) {
  const backdrop = document.getElementById("topbar_backdrop");
  backdrop?.classList.toggle("topbar_onPerformance", enabled);
  document.body.classList.toggle("transparent", !enabled);
}

function saveSettings() {
  const useAccentColor = localStorage.getItem("useAccentColor") === "true";
  const usePerformanceMode =
    localStorage.getItem("usePerformanceMode") === "true";
  const accentColor = localStorage.getItem("accentColor") || "#ff0000";
  const timestretch = localStorage.getItem("timestretch") === "true";

  preservesPitch(timestretch);

  if (useAccentColor) {
    applyAccentColor(accentColor);
  } else {
    removeStyle();
  }

  applyPerformanceMode(usePerformanceMode);
  ipcRenderer.send("colorsavestate");
}

function saveExtVisualiserSettings() {
  const first = document.getElementById("ExtVisualiserFirstColor").value;
  const end = document.getElementById("ExtVisualiserEndColor").value;
  localStorage.setItem("ExtVisualiserFirstColor", first);
  localStorage.setItem("ExtVisualiserEndColor", end);
  sendColor(first, end);
}

function sendColor(firstColor, endColor) {
  ipcRenderer.send("sendcolor", firstColor, endColor);
}

function sendBGColor(bgColor) {
  ipcRenderer.send("sendbgcolor", bgColor);
}

let micLightColor = getColor("micLight", "#ff4343");
let micDarkColor = getColor("micDark", "#ef6950");
let samplerLightColor = getColor("samplerLight", "#ffb900");
let samplerDarkColor = getColor("samplerDark", "#d7b760");
let listenLightColor = getColor("listenLight", "#00b294");
let listenDarkColor = getColor("listenDark", "#94eaef");

document.addEventListener("DOMContentLoaded", loadSettings);

// Load saved color or fallback
function getColor(key, fallback) {
  return localStorage.getItem(key) || fallback;
}

// Save color
function saveColor(key, value) {
  localStorage.setItem(key, value);
  updateColor();
  window.UPDATECOLORS?.();
}

// Check if dark mode
function isDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resetColor() {
  const defaults = {
    micLight: "#ff4343",
    micDark: "#ef6950",
    samplerLight: "#ffb900",
    samplerDark: "#d7b760",
    listenLight: "#00b294",
    listenDark: "#94eaef",
  };
  for (const [key, value] of Object.entries(defaults)) {
    localStorage.setItem(key, value);
    window.SFXSTUDIO_SETTINGS_UPDATE?.(key, { value });
  }
  updateColor();
  window.UPDATECOLORS?.();
}

function resetAccentColor() {
  localStorage.setItem("accentColor", "#ff0000");
  localStorage.setItem("useAccentColor", "false");
  window.SFXSTUDIO_SETTINGS_UPDATE?.("accentColor", { value: "#ff0000" });
  window.SFXSTUDIO_SETTINGS_UPDATE?.("useAccentColor", { checked: false });
  saveSettings();
}

function updateColor() {
  micLightColor = getColor("micLight", "#ff4343");
  micDarkColor = getColor("micDark", "#ef6950");
  samplerLightColor = getColor("samplerLight", "#ffb900");
  samplerDarkColor = getColor("samplerDark", "#d7b760");
  listenLightColor = getColor("listenLight", "#00b294");
  listenDarkColor = getColor("listenDark", "#94eaef");
}

function setRangeById(bool, id) {
  const range = document.getElementById(id);
  if (bool === 1) {
    let val = Math.max(
      parseFloat(range.value) + (range.step ? parseFloat(range.step) : 0.01),
      0,
    );
    range.value = val;
  } else {
    let val = Math.max(
      parseFloat(range.value) - (range.step ? parseFloat(range.step) : 0.01),
      0,
    );
    range.value = val;
  }
}

updateColor();

window.addEventListener("settings-control-change", ({ detail }) => {
  if (
    ["useAccentColor", "usePerformanceMode", "accentColor", "timestretch"].includes(
      detail.id,
    )
  ) {
    saveSettings();
  } else if (
    ["micLight", "micDark", "samplerLight", "samplerDark", "listenLight", "listenDark"].includes(
      detail.id,
    )
  ) {
    saveColor(detail.id, detail.value);
  }
});

window.addEventListener("settings-action", ({ detail }) => {
  if (detail.action === "resetColor") resetColor();
  else if (detail.action === "resetColorScopes") resetColorScopes();
  else if (detail.id === "resetAccentColor") resetAccentColor();
});

ipcRenderer.on("force-acrylic-updated", () => {
  alert(
    "Please restart app to take effect.",
    "Background Material Changed.",
    true,
    false,
    false,
  );
});

window.addEventListener("settings-control-change", ({ detail }) => {
  if (detail.id === "forceAcrylicToggle") {
    ipcRenderer.send("set-force-acrylic", detail.value);
  }
});

ipcRenderer.on("acrylictoggle", (_event, material) => {
  window.SFXSTUDIO_SETTINGS_UPDATE?.("forceAcrylicToggle", {
    value: String(material),
  });
});

const SETTINGS_DEFAULT_VIDEO_SETTINGS = {
  brightness: 100, // %
  contrast: 100, // %
  saturation: 100, // %
  hue: 0, // deg
};

// Load from localStorage or use defaults
function loadVideoSettings() {
  return (
    JSON.parse(localStorage.getItem("videoAdjustmentSettings")) ||
    SETTINGS_DEFAULT_VIDEO_SETTINGS
  );
}

function saveVideoSettings(adjustmentsettings) {
  localStorage.setItem(
    "videoAdjustmentSettings",
    JSON.stringify(adjustmentsettings),
  );
}

function applyVideoSettings(video, adjustmentsettings) {
  const { brightness, contrast, saturation, hue, blur } = adjustmentsettings;
  video.style.filter = `
        brightness(${brightness}%)
        contrast(${contrast}%)
        saturate(${saturation}%)
        hue-rotate(${hue}deg)
    `;
}

function sendVideoSettingsToMain(adjustmentsettings) {
  ipcRenderer.send("video-adjustment-settings", adjustmentsettings);
}

let adjustmentsettings = loadVideoSettings();

applyVideoSettings(document.getElementById("media1"), adjustmentsettings);
applyVideoSettings(document.getElementById("media2"), adjustmentsettings);
sendVideoSettingsToMain(adjustmentsettings);

const savedReduceMotion = localStorage.getItem("reduceMotion");
const savedHighContrast = localStorage.getItem("HighContrast");
document.body.dataset.reduce = savedReduceMotion === "true" ? "true" : "false";
document.body.dataset.contrast = savedHighContrast === "true" ? "true" : "false";

window.addEventListener("settings-control-change", ({ detail }) => {
  if (detail.id === "reduce-motion-toggle") {
    document.body.dataset.reduce =
      detail.checked === true ? "true" : "false";
  } else if (detail.id === "contrast-toggle") {
    document.body.dataset.contrast =
      detail.checked === true ? "true" : "false";
  } else if (detail.id === "hwToggle") {
    ipcRenderer.send("set-hw-acceleration", detail.checked === true);
  } else if (detail.id === "themeSelect") {
    updateTheme(detail.value);
  } else if (detail.id === "metercolorSelect") {
    document.body.dataset.metertheme = detail.value;
  } else if (detail.id === "imageRenderingSelect") {
    selectOption(detail.value);
  }

  if (Object.hasOwn(SETTINGS_VIDEO_FIELDS, detail.id)) {
    adjustmentsettings[detail.id] = Number(detail.value);
    applyVideoSettings(document.getElementById("media1"), adjustmentsettings);
    applyVideoSettings(document.getElementById("media2"), adjustmentsettings);
    saveVideoSettings(adjustmentsettings);
    sendVideoSettingsToMain(adjustmentsettings);
  }
});

ipcRenderer.on("hw-acceleration-updated", (_, enabled) => {
  if (enabled) {
    alert(
      `Hardware acceleration has been enabled. Please restart the application for the changes to take effect.`,
      "GPU acceleration enabled",
      true,
      false,
    );
  } else {
    alert(
      `Hardware acceleration has been disabled. Please restart the application for the changes to take effect.`,
      "GPU acceleration disabled",
      true,
      false,
    );
  }
});

ipcRenderer.on("hwtoggle", (event, bool) => {
  window.SFXSTUDIO_SETTINGS_UPDATE?.("hwToggle", { checked: bool });
});

// Save settings
function decimalToHexAlpha(decimal) {
  // Clamp between 0 and 1 just in case
  const value = Math.round(Math.min(Math.max(decimal, 0), 1) * 255);
  // Convert to 2-digit hex
  return value.toString(16).padStart(2, "0").toUpperCase();
}

function saveCaptionSettings(data) {
  localStorage.setItem("captionSettings", JSON.stringify(data));
}

function applyCaptionSettings(data) {
  let getCaption = document.getElementById("captionStyle");
  if (!getCaption) {
    getCaption = document.createElement("style");
    getCaption.id = "captionStyle";
    document.head.appendChild(getCaption);
  }
  const captionBGOpacity = data.captionBGOpacity;
  const hexAlpha = decimalToHexAlpha(captionBGOpacity); // "80"

  let getOSD = document.getElementById("osdStyle");
  if (!getOSD) {
    getOSD = document.createElement("style");
    getOSD.id = "osdStyle";
    document.head.appendChild(getOSD);
  }
  const osdBGOpacity = data.osdBGOpacity;
  const hexAlpha2 = decimalToHexAlpha(osdBGOpacity); // "80"

  const textShadow =
    data.edgeStyle === "outline"
      ? `
                2px  0   0 ${data.strokeColor},
                -2px  0   0 ${data.strokeColor},
                0   2px  0 ${data.strokeColor},
                0  -2px  0 ${data.strokeColor},
                2px  2px 0 ${data.strokeColor},
                -2px  2px 0 ${data.strokeColor},
                2px -2px 0 ${data.strokeColor},
                -2px -2px 0 ${data.strokeColor}
            `
      : data.edgeStyle === "dropshadow"
        ? "2px 2px 3px rgba(0,0,0,0.6)"
        : data.edgeStyle === "default"
          ? `
                    2px  0   0 ${data.strokeColor},
                    -2px  0   0 ${data.strokeColor},
                    0   2px  0 ${data.strokeColor},
                    0  -2px  0 ${data.strokeColor},
                    2px  2px 0 ${data.strokeColor},
                    -2px  2px 0 ${data.strokeColor},
                    2px -2px 0 ${data.strokeColor},
                    -2px -2px 0 ${data.strokeColor},
                    4px 4px 4px rgba(0,0,0,0.6)
                `
          : "none";

  const captionPreviewStyle = `
        color: ${data.textColor};
        background: ${data.backgroundColor}${hexAlpha};
        font-family: ${data.fontFamily}, sans-serif;
        text-shadow: ${textShadow};
    `;

  const osdPreviewStyle = `
        color: ${data.textColor};
        background: ${data.backgroundColor}${hexAlpha2};
        font-family: ${data.fontFamily}, sans-serif;
        text-shadow: ${textShadow};
    `;

  getCaption.style.cssText = captionPreviewStyle;
  getOSD.style.cssText = osdPreviewStyle;
  window.SFXSTUDIO_SETTINGS_UPDATE?.("captionStyle", {
    previewStyle: captionPreviewStyle,
  });
  window.SFXSTUDIO_SETTINGS_UPDATE?.("osdStyle", {
    previewStyle: osdPreviewStyle,
  });
}

// Load settings
function loadCaptionSettings() {
  return (
    JSON.parse(localStorage.getItem("captionSettings")) || {
      fontFamily: "Roboto",
      textColor: "#ffffff",
      backgroundColor: "#000000",
      edgeStyle: "default",
      captionBGOpacity: "0",
      osdBGOpacity: "0",
      strokeColor: "#000000",
    }
  );
}

const settingsdata = loadCaptionSettings();

function sendcaptionsdata() {
  applyCaptionSettings(settingsdata);
  ipcRenderer.send("caption-settings-updated", settingsdata);
}

function testOSD() {
  const text = `
        <span id="overlaytextbold">Test On-screen display</span><br><br>
        On-screen display will look like this.<br>
        Supports HTML Text Formatting on the other hand.
    `;
  ipcRenderer.send("show-text", text);
}

document.addEventListener("DOMContentLoaded", sendcaptionsdata);

function updateCaptionSetting(field, value) {
  settingsdata[field] = value;
  saveCaptionSettings(settingsdata);
  applyCaptionSettings(settingsdata);
  ipcRenderer.send("caption-settings-updated", settingsdata);

  const controlId = Object.keys(SETTINGS_CAPTION_FIELDS).find(
    (id) => SETTINGS_CAPTION_FIELDS[id] === field,
  );
  if (controlId) {
    window.SFXSTUDIO_SETTINGS_UPDATE?.(controlId, { value });
  }
}

window.addEventListener("settings-control-change", ({ detail }) => {
  const field = SETTINGS_CAPTION_FIELDS[detail.id];
  if (field) updateCaptionSetting(field, detail.value);
});

window.addEventListener("settings-action", async ({ detail }) => {
  if (detail.id === "testOSD") {
    testOSD();
    return;
  }

  const resetFields = {
    resetCaptionFont: ["fontFamily", "Roboto"],
    resetCaptionBackground: ["bgColor", "#000000"],
    resetCaptionText: ["textColor", "#ffffff"],
    resetCaptionStroke: ["strokeColor", "#000000"],
    resetCaptionEdge: ["edgeStyle", "none"],
  };
  if (resetFields[detail.action]) {
    const [controlId, value] = resetFields[detail.action];
    updateCaptionSetting(SETTINGS_CAPTION_FIELDS[controlId], value);
  }
});

const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

function updateTheme(mode) {
  document.documentElement.removeAttribute("data-theme");

  if (mode === "dark" || mode === "light") {
    document.documentElement.setAttribute("data-theme", mode);
  } else {
    // "system" mode → no data-theme → let prefers-color-scheme decide
    document.documentElement.removeAttribute("data-theme");
  }

  localStorage.setItem("themeMode", mode);
  ipcRenderer.send("changeNativeTheme", mode);
}

const savedTheme = localStorage.getItem("themeMode") || "system";
updateTheme(savedTheme);

// System theme listener
prefersDark.addEventListener("change", () => {
  if (localStorage.getItem("themeMode") === "system") {
    updateTheme("system");
  }
});

window.addEventListener("settings-control-change", ({ detail }) => {
  if (detail.id === "themeSelect") updateTheme(detail.value);
});

window.SCOPECOLOR = [
  localStorage.getItem("SCOPE_COLOR0") || "#dfff93",
  localStorage.getItem("SCOPE_COLOR1") || "#fc007e",
];
window.SCOPECOLOR["def0"] = "#dfff93";
window.SCOPECOLOR["def1"] = "#fc007e";

function resetColorScopes() {
  for (const [id, key, value] of [
    ["SFXSTUDIO_SCOPE_COLOR0", "SCOPE_COLOR0", window.SCOPECOLOR.def0],
    ["SFXSTUDIO_SCOPE_COLOR1", "SCOPE_COLOR1", window.SCOPECOLOR.def1],
  ]) {
    localStorage.setItem(key, value);
    window.SFXSTUDIO_SETTINGS_UPDATE?.(id, { value });
    window.SCOPECOLOR[id.endsWith("0") ? 0 : 1] = value;
  }
  window.UPDATECOLORS?.();
}

window.addEventListener("settings-control-change", ({ detail }) => {
  if (detail.id === "SFXSTUDIO_SCOPE_COLOR0") {
    window.SCOPECOLOR[0] = detail.value;
    window.UPDATECOLORS?.();
  } else if (detail.id === "SFXSTUDIO_SCOPE_COLOR1") {
    window.SCOPECOLOR[1] = detail.value;
    window.UPDATECOLORS?.();
  } else if (detail.id === "metercolorSelect") {
    document.body.dataset.metertheme = detail.value;
  }
});

document.body.dataset.metertheme =
  localStorage.getItem("METER_COLOR") || "default";

const IMAGE_RENDERING_KEY = "vjdyfm_imageRendering";
const IMAGE_RENDERING_CHANNEL = "image-rendering-change";

const IMAGE_RENDERING_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "smooth", label: "Smooth" },
  { value: "high-quality", label: "High Quality" },
  { value: "pixelated", label: "Pixelated" },
  { value: "crisp-edges", label: "Crisp Edges" },
];

function getImageRendering() {
  return localStorage.getItem(IMAGE_RENDERING_KEY) || "auto";
}

function saveToLocalStorage(value) {
  localStorage.setItem(IMAGE_RENDERING_KEY, value);
}

function selectOption(value) {
  if (!IMAGE_RENDERING_OPTIONS.some((option) => option.value === value)) {
    value = "auto";
  }

  saveToLocalStorage(value);

  // Send to Electron IPC
  ipcRenderer.send(IMAGE_RENDERING_CHANNEL, value);

  // Dispatch event for other scripts in this window
  window.dispatchEvent(
    new CustomEvent(IMAGE_RENDERING_CHANNEL, {
      detail: value,
    }),
  );

  return value;
}

window.addEventListener("image-rendering-change", (event) => {
  console.log("Image Rendering:", event.detail);
});

// Initialize when script loads
const imageRendering = getImageRendering();

selectOption(imageRendering);

// Optional: expose options for your select UI
window.IMAGE_RENDERING_OPTIONS = IMAGE_RENDERING_OPTIONS;
window.selectImageRendering = selectOption;
window.getImageRendering = getImageRendering;

window.addEventListener("settings-control-change", ({ detail }) => {
  if (detail.id === "imageRenderingSelect") selectOption(detail.value);
});

const fontNameInput = document.getElementById("TELEPROMPT_FONTNAME");
const fontScaleInput = document.getElementById("TELEPROMPT_FONTSCALE");
const fontPickerButton = document.getElementById("telepromptfont");

let fontSettings = [];

const TELEPROMPT_DEFAULTS = {
  fontFamily: "",
  fontScale: 1,
};

[fontNameInput, fontScaleInput].forEach((id) => {
  id.addEventListener("input", () => {
    if (!fontNameInput.value) {
      fontNameInput.value = "Roboto"
    }

    fontSettings = [
      fontNameInput.value, 
      fontScaleInput.value
    ];

    document.getElementById("TELEPROMPT_FONTSCALE_VALUE").textContent = Number(fontScaleInput.value).toFixed(1);

    document.documentElement.style.setProperty("--fallback", fontSettings[0]);
    document.documentElement.style.setProperty("--fontscale", fontSettings[1]);

    ipcRenderer.send("font-teleprompt", fontSettings);
    localStorage.setItem("TELEPROMPT_FONTNAME", fontSettings[0]);
    localStorage.setItem("TELEPROMPT_FONTSCALE", fontSettings[1]);
  });
});

fontPickerButton.addEventListener("click", async (e) => {
  document.querySelectorAll('[data-approle="fontselection"]').forEach(id => {
    id.disabled = true;
  })

  const font = await window.selectFont();
  if (!font) {
    document.querySelectorAll('[data-approle="fontselection"]').forEach(id => {
      id.disabled = false;
    })

    return;
  }

  fontNameInput.value = font[0];
  fontScaleInput.value = Number(font[1] / 10);

  [fontNameInput, fontScaleInput].forEach((id) => {
    id.dispatchEvent(new Event("input"));
  });

  document.querySelectorAll('[data-approle="fontselection"]').forEach(id => {
    id.disabled = false;
  })
});

fontSettings = [
  localStorage.getItem("TELEPROMPT_FONTNAME") || TELEPROMPT_DEFAULTS[0],
  localStorage.getItem("TELEPROMPT_FONTSCALE") || TELEPROMPT_DEFAULTS[1]
];

fontNameInput.value = fontSettings[0];
fontScaleInput.value = fontSettings[1];

[fontNameInput, fontScaleInput].forEach((id) => {
  id.dispatchEvent(new Event("input"));
});
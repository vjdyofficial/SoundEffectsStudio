
const { stat } = require("original-fs");

window.SFXSTUDIO_VSYNC = true;

const VSYNC = document.getElementById("VSYNC");

VSYNC.addEventListener("change", (e) => {
  const checked = e.target.checked;

  window.SFXSTUDIO_VSYNC = checked;
  localStorage.setItem("SFXSTUDIO_VSYNC", checked ? 1 : 0);
});

const savedVSYNC = localStorage.getItem("SFXSTUDIO_VSYNC") || 1;
VSYNC.checked = savedVSYNC == 1;
VSYNC.dispatchEvent(new Event("change"));

// --- Performance configuration ---
const maxPoints = 30;
const updateInterval = 500;

let lastPerformanceUpdate = performance.now();
let lastSampleUpdate = performance.now();

// --- Histories: initialized to zero ---
const createHistory = () => Array(maxPoints).fill(0);

let fpsHistory = createHistory();
let cpuHistory = createHistory();
let ramHistory = createHistory();
let gpuHistory = createHistory();

// --- CPU tracking ---
let prevCpu = os.cpus();
let lastCpuUpdate = 0;

let cpuCurrent = 0;
let cpuTarget = 0;

// --- RAM & GPU ---
let ramCurrent = 0;
let ramTarget = 0;

let gpuCurrent = 0;
let gpuTarget = 0;

// --- Sparkline helpers ---
function clampPercent(value) {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function getDatatypeGraphType(value) {
  const type = String(value || "l").toLowerCase();
  if (type === "p" || type === "pie") return "p";
  if (type === "b" || type === "bar") return "b";
  return "l";
}

const datatypeGraphicSelect = document.getElementById("datatype_font_graphic");
const savedDatatypeGraphic = localStorage.getItem("datatype_font_graphic");
if (datatypeGraphicSelect && savedDatatypeGraphic !== null) {
  datatypeGraphicSelect.value = savedDatatypeGraphic;
}
window.DATATYPEFONT_ = getDatatypeGraphType(
  datatypeGraphicSelect?.value || savedDatatypeGraphic || window.DATATYPEFONT_ || "l"
);

if (datatypeGraphicSelect) {
  datatypeGraphicSelect.addEventListener("change", () => {
    localStorage.setItem("datatype_font_graphic", datatypeGraphicSelect.value);
    window.DATATYPEFONT_ = getDatatypeGraphType(datatypeGraphicSelect.value);
    updatePerformanceText();
  });
}

function formatDatatypeGraph(history) {
  const type = getDatatypeGraphType(window.DATATYPEFONT_);
  if (type === "p") return `{p:${history[history.length - 1] || 0}}`;
  return `{${type}:${history.join(",")}}`;
}

function updateHistory(history, value) {
  history.push(clampPercent(value));

  if (history.length > maxPoints) {
    history.shift();
  }

  return formatDatatypeGraph(history);
}

// --- Datatype display ---
function updateSparkline(id, history) {
  const element = document.getElementById(id);

  if (!element) return;

  element.textContent = formatDatatypeGraph(history);
}

// --- CPU tracking ---
function getRealCPU() {
  const cpus = os.cpus();

  let idleDiff = 0;
  let totalDiff = 0;

  for (let i = 0; i < cpus.length; i++) {
    const prev = prevCpu[i].times;
    const curr = cpus[i].times;

    idleDiff += curr.idle - prev.idle;

    totalDiff +=
      Object.values(curr).reduce((a, v) => a + v, 0) -
      Object.values(prev).reduce((a, v) => a + v, 0);
  }

  prevCpu = cpus;

  return totalDiff
    ? clampPercent(100 - (idleDiff / totalDiff) * 100)
    : 0;
}

// --- RAM tracking ---
function getRAM() {
  const used = os.totalmem() - os.freemem();

  return clampPercent((used / os.totalmem()) * 100);
}

// --- GPU tracking ---
function getGPU() {
  // Replace with a real GPU monitoring module later.
  return clampPercent(Math.random() * 50 + 10);
}

// --- FPS tracking ---
let lastFrame = performance.now();
let fps = 0;

function getFPS() {
  const now = performance.now();

  fps = Math.min(144, Math.max(0, 1000 / (now - lastFrame)));

  lastFrame = now;

  return fps;
}

// --- Performance text updates ---
function updatePerformanceText() {
  document.getElementById("fpsText").textContent = Math.round(fps);
  document.getElementById("cpuText").textContent = `${Math.round(cpuCurrent)}%`;
  document.getElementById("ramText").textContent = `${Math.round(ramCurrent)}%`;
  document.getElementById("gpuText").textContent = `${Math.round(gpuCurrent)}%`;

  // Datatype sparklines
  updateSparkline("fpsSparkline", fpsHistory);
  updateSparkline("cpuSparkline", cpuHistory);
  updateSparkline("ramSparkline", ramHistory);
  updateSparkline("gpuSparkline", gpuHistory);

  // Warning colors
  const isDarkMode = matchMedia("(prefers-color-scheme: dark)").matches;

  const warnColor = isDarkMode ? "#ffad5c" : "#aa6644";
  const highColor = isDarkMode ? "#ff5c77" : "#774455";

  document.getElementById("cpuText").style.color =
    cpuTarget > 90 ? highColor :
    cpuTarget > 80 ? warnColor : "inherit";

  document.getElementById("ramText").style.color =
    ramTarget > 90 ? highColor :
    ramTarget > 80 ? warnColor : "inherit";
}

// --- Main performance loop ---
function update() {
  const now = performance.now();

  // FPS measurement remains frame-based
  getFPS();

  // CPU, RAM and GPU sampling
  if (now - lastCpuUpdate >= updateInterval) {
    cpuTarget = getRealCPU();
    ramTarget = getRAM();
    gpuTarget = getGPU();

    lastCpuUpdate = now;
  }

  // Smooth transitions
  cpuCurrent += (cpuTarget - cpuCurrent) * 0.1;
  ramCurrent += (ramTarget - ramCurrent) * 0.1;
  gpuCurrent += (gpuTarget - gpuCurrent) * 0.1;

  // Update history and UI every 500ms
  if (now - lastSampleUpdate >= updateInterval) {

    // FPS normalized to 0–100 using 144 FPS
    const normalizedFPS = (fps / 144) * 100;

    updateHistory(fpsHistory, normalizedFPS);
    updateHistory(cpuHistory, cpuCurrent);
    updateHistory(ramHistory, ramCurrent);
    updateHistory(gpuHistory, gpuCurrent);

    updatePerformanceText();

    lastSampleUpdate = now;
  }

  // Existing application update callbacks
  const frames = window.SFXSTUDIO_VSYNC
    ? 1
    : (1000 / window.SFXSTUDIO_FRAMERATEVALUE);

  if (now - lastPerformanceUpdate >= frames) {
    window.FUNCTION_UPDATE[2]();
  }

  if (now - lastPerformanceUpdate >= 1000 / window.SFXSTUDIO_FRAMERATEVALUE) {
    window.FUNCTION_UPDATE[0]();
    window.FUNCTION_UPDATE[1]();

    lastPerformanceUpdate = now;
  }

  requestAnimationFrame(update);
}

update();


function getTimeOfDayLabel(hour) {
  // Define thresholds in descending order
  const timeLabels = [
    {
      threshold: 21,
      label_eng: "night",
      label_tgl: "gabi",
      label_bcl: "pagkabanggi",
      label_id: "malam",
      label_ceb: "gabi",
    },
    {
      threshold: 19,
      label_eng: "evening",
      label_tgl: "gabi",
      label_bcl: "banggi",
      label_id: "sore",
      label_ceb: "gabii",
    },
    {
      threshold: 18,
      label_eng: "dusk",
      label_tgl: "bago maggabi",
      label_bcl: "pagtakop kang aldaw",
      label_id: "senja",
      label_ceb: "takipsilim",
    },
    {
      threshold: 17,
      label_eng: "sunset",
      label_tgl: "malimlim",
      label_bcl: "pagsalop",
      label_id: "matahari terbenam",
      label_ceb: "pagsalop sa adlaw",
    },
    {
      threshold: 13,
      label_eng: "afternoon",
      label_tgl: "hapon",
      label_bcl: "hapon",
      label_id: "siang",
      label_ceb: "hapon",
    },
    {
      threshold: 12,
      label_eng: "noon",
      label_tgl: "tanghali",
      label_bcl: "udto",
      label_id: "tengah hari",
      label_ceb: "udto",
    },
    {
      threshold: 10,
      label_eng: "before noon",
      label_tgl: "bago magtanghali",
      label_bcl: "bago magudto",
      label_id: "sebelum tengah hari",
      label_ceb: "buntag padulong udto",
    },
    {
      threshold: 8,
      label_eng: "day",
      label_tgl: "araw",
      label_bcl: "aldaw",
      label_id: "siang",
      label_ceb: "adlaw",
    },
    {
      threshold: 6,
      label_eng: "morning",
      label_tgl: "umaga",
      label_bcl: "aga",
      label_id: "pagi",
      label_ceb: "buntag",
    },
    {
      threshold: 5,
      label_eng: "sunrise",
      label_tgl: "bukang-liwayway",
      label_bcl: "pagsirang kang aldaw",
      label_id: "matahari terbit",
      label_ceb: "pagsubang sa adlaw",
    },
    {
      threshold: 4,
      label_eng: "dawn",
      label_tgl: "bukang-liwayway",
      label_bcl: "liwayway",
      label_id: "fajar",
      label_ceb: "kahayag sa kabuntagon",
    },
    {
      threshold: 0,
      label_eng: "midnight",
      label_tgl: "hatinggabi",
      label_bcl: "matanga",
      label_id: "tengah malam",
      label_ceb: "tungang gabi-i",
    },
  ];

  // Find first threshold that matches the current hour
  const found = timeLabels.find((entry) => hour >= entry.threshold);

  const lang = `label_${dayLanguageSelect.value}`;
  return found ? found[lang] : "midnight";
}

// Get month name from array
const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Get month name from array
const monthNamesLong = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

let clockBlink = false;

const eventCountdown = new EventCountdownModule();

function updateInfoDashboard() {
  const eventElement = document.getElementById("infoDashboardEvent");
  const countdownElement = document.getElementById("infoDashboardCountdown");
  const dateElement = document.getElementById("infoDashboardDate");
  const countdown = eventCountdown.getCountdown();
  eventElement.textContent = countdown.title;

  if (countdown.countdown === 0) {
    countdownElement.textContent = "Today";
  } else {
    countdownElement.innerHTML = `${countdown.countdown} 
    <span>${countdown.countdown === 1 ? "day" : "days"}</span>`;
  }

  if (countdown.date) {
    dateElement.textContent = countdown.date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  } else {
    dateElement.textContent = "";
  }
}

function updateClock() {
  const now = new Date();
  const hours = now.getHours().toString().padStart(2, "0");
  const minutes = now.getMinutes().toString().padStart(2, "0");
  const seconds = now.getSeconds().toString().padStart(2, "0");
  clockBlink = !clockBlink;
  const day = now.getDate();
  const monthshort = monthNames[now.getMonth()];
  const month = monthNamesLong[now.getMonth()];
  const blink = clockBlink ? `:` : ` `;
  var visiblilities = ["visible", "visible"]; /* FOR SECONDS | FOR MERIDIEM */

  function getTimeFormat() {
    switch (document.getElementById("timeFormatSelect").value) {
      case "12h":
        visiblilities = ["hidden", "hidden"];
        return `${(((now.getHours() + 11) % 12) + 1).toString().padStart(2, "0")}${blink}${minutes}`;
      case "12h-noampm":
        visiblilities = ["visible", "hidden"];
        return `${(((now.getHours() + 11) % 12) + 1).toString().padStart(2, "0")}${blink}${minutes}`;
      case "12h-sec":
        visiblilities = ["visible", "visible"];
        return `${(((now.getHours() + 11) % 12) + 1).toString().padStart(2, "0")}${blink}${minutes}`;
      case "12h-sec-noampm":
        visiblilities = ["visible", "hidden"];
        return `${(((now.getHours() + 11) % 12) + 1).toString().padStart(2, "0")}${blink}${minutes}`;
      case "24h":
        visiblilities = ["hidden", "hidden"];
        return `${hours}${blink}${minutes}`;
      case "24h-sec":
        visiblilities = ["visible", "hidden"];
        return `${hours}${blink}${minutes}`;
      default:
        return `${hours}${blink}${minutes}`;
    }
  }

  function getDateFormat() {
    switch (dateSelect.value) {
      case "dd-mmm":
        return `${day} ${monthshort}`;
      case "mmm-dd":
        return `${monthshort} ${day}`;
      case "dd-mmmm":
        return `${day} ${month}`;
      case "mmmm-dd":
        return `${month} ${day}`;
      default:
        return `${day} ${month}`;
    }
  }

  document.getElementById("clockText").textContent = getTimeFormat();
  document.getElementById("dateText").textContent = getDateFormat();
  document.getElementById("meridiem").textContent =
    `${now.getHours() >= 12 ? "PM" : "AM"}`;
  document.getElementById("seconds").textContent = seconds;
  document.getElementById("seconds").style.visibility = visiblilities[0];
  document.getElementById("meridiem").style.visibility = visiblilities[1];
  document.getElementById("daytypeText").textContent =
    `${getTimeOfDayLabel(Number(hours)).toUpperCase()}`;
  const dayIcon = document.getElementById("dayIcon");
  if (now.getHours() >= 6 && now.getHours() < 18) {
    dayIcon.src = "icons/monosource/light_mode.svg";
    dayIcon.alt = "Light Mode Icon";
  } else {
    dayIcon.src = "icons/monosource/dark_mode.svg";
    dayIcon.alt = "Dark Mode Icon";
  }

  updateInfoDashboard();
  setTimeout(updateClock, 1000);
}

updateClock();

const svgPath = "images/battery/";
const batteryDiv = document.getElementById("batterylevel");

const batteryStates = [
  "battery_android_alert",
  "battery_android_0",
  "battery_android_1",
  "battery_android_2",
  "battery_android_3",
  "battery_android_4",
  "battery_android_5",
  "battery_android_6",
  "battery_android_full",
];

let lowannounce = 0;
let criticalannounce = true;
let isChargingSoundPlaying = true;
let isDisChargingSoundPlaying = true;

function getBatteryState(level, isCharging) {
  const batteryElem = document.getElementById("batteryText");
  const percent = level * 100;
  const finalValue =
    Math.round(percent) === Math.floor(percent)
      ? Math.floor(percent)
      : Math.round(percent);

  document.getElementById("batteryIconDiv").title =
    `Battery Level: ${parseInt(percent)}%${isCharging ? " - on Charging" : ""}`;
  batteryElem.textContent = `${finalValue}`;

  if (isCharging) {
    document.getElementById("batteryIconCharging").style.display = "inline";
  } else {
    document.getElementById("batteryIconCharging").style.display = "none";
  }

  if (level <= 0.2)
    return isCharging ? "battery_android_0" : "battery_android_alert";
  if (percent >= 95) return "battery_android_full";
  const index = Math.floor(percent / (100 / 7)); // 0–6
  return `battery_android_${index}`;
}

async function initBattery() {
  if (!("getBattery" in navigator)) {
    console.warn("Battery API not supported");
    // hide battery div if no API
    batteryDiv.style.display = "none";
    return;
  }

  const battery = await navigator.getBattery();
  const img = document.getElementById("batteryIcon");
  batteryDiv.style.display = "flex"; // show battery info

  function update() {
    if (battery.level === 1 && battery.charging) {
      batteryDiv.style.display = "none";
      return;
    } else {
      batteryDiv.style.display = "flex";
    }

    const stateId = getBatteryState(battery.level, battery.charging);
    img.src = `${svgPath}${stateId}.svg`;
  }

  update();
  battery.addEventListener("levelchange", update);
  battery.addEventListener("chargingchange", update);
}

initBattery();

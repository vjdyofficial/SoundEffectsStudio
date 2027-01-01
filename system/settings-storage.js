const SETTINGS_STORAGE_KEYS = Object.freeze({
  micLight: "micLight",
  micDark: "micDark",
  samplerLight: "samplerLight",
  samplerDark: "samplerDark",
  listenLight: "listenLight",
  listenDark: "listenDark",
  SFXSTUDIO_SCOPE_COLOR0: "SCOPE_COLOR0",
  SFXSTUDIO_SCOPE_COLOR1: "SCOPE_COLOR1",
  useAccentColor: "useAccentColor",
  usePerformanceMode: "usePerformanceMode",
  accentColor: "accentColor",
  timestretch: "timestretch",
  forceAcrylicToggle: "forceAcrylic",
  timeFormatSelect: "timeFormat",
  dateFormatSelect: "dateFormat",
  dayLanguageSelect: "dayLanguage",
  "reduce-motion-toggle": "reduceMotion",
  "contrast-toggle": "HighContrast",
  themeSelect: "themeMode",
  metercolorSelect: "METER_COLOR",
  imageRenderingSelect: "vjdyfm_imageRendering",
  audioCtx_sampleRate_selection: "audioCtx_sampleRate",
  audioCtx_latencyhint_selection: "audioCtx_latencyHint",
  latencySlider: "audioCtx_latencyNumber",
  skipFramesSelector: "framerate",
  FFTSizeSelector: "fftbarsize",
  VISUALIZER_SPEC_COLOR: "SFXSTUDIO_VISUALIZER_SPEC_COLOR",
  VSYNC: "SFXSTUDIO_VSYNC",
  PITCHSHIFT_SWITCH: "SFXSTUDIO_FX_PITCHSHIFT_SWITCH",
  virtualizer_ENCODED: "virtualizer_ENCODED",
  REVERSECONNECTION: "SFXSTUDIO_REVERSECONNECTION",
  UpmixCheckbox: "UpmixEnabled",
  upmixValue: "UpmixValue",
  meterVoltageSelect: "meterVoltageSelect",
  meterModeSelect: "meterMode",
  SFXSTUDIO_RECORDER_WATERMARK: "SFXSTUDIO_RECORDER_WATERMARK",
  SFXSTUDIO_RECORDER_LIMITER: "SFXSTUDIO_RECORDER_LIMITER",
  SFXSTUDIO_RECORDER_MINUTELIMIT: "SFXSTUDIO_RECORDER_MINUTELIMIT",
  SFXSTUDIO_RECORDER_MINUTESPLIT: "SFXSTUDIO_RECORDER_MINUTESPLIT",
  SFXSTUDIO_RECORDER_CHANNEL: "SFXSTUDIO_RECORDER_CHANNEL",
  SFXSTUDIO_RECORDER_PCMSIGN: "SFXSTUDIO_RECORDER_PCMSIGN",
  outputSelector: "preferredOutputDevice",
  micSelector: "preferredMicId",
  listenSelector: "preferredListenId",
  scaleSlider: "forceScale",
  datatype_font_graphic: "datatype_font_graphic",
  TELEPROMPT_FONTNAME: "TELEPROMPT_FONTNAME",
  TELEPROMPT_FONTSCALE: "TELEPROMPT_FONTSCALE",
  latInput: "weatherSettings:latitude",
  lonInput: "weatherSettings:longitude",
});

const CAPTION_SETTING_FIELDS = Object.freeze({
  fontFamily: "fontFamily",
  textColor: "textColor",
  bgColor: "backgroundColor",
  edgeStyle: "edgeStyle",
  captionBGOpacity: "captionBGOpacity",
  osdBGOpacity: "osdBGOpacity",
  strokeColor: "strokeColor",
});

const VIDEO_SETTING_FIELDS = Object.freeze({
  brightness: "brightness",
  contrast: "contrast",
  saturation: "saturation",
  hue: "hue",
});

function getSettingsStorageKey(id) {
  if (Object.hasOwn(CAPTION_SETTING_FIELDS, id)) return "captionSettings";
  if (Object.hasOwn(VIDEO_SETTING_FIELDS, id)) return "videoAdjustmentSettings";
  return SETTINGS_STORAGE_KEYS[id] || `settings:${id}`;
}

module.exports = {
  CAPTION_SETTING_FIELDS,
  SETTINGS_STORAGE_KEYS,
  VIDEO_SETTING_FIELDS,
  getSettingsStorageKey,
};

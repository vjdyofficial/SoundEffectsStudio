let isonContextMenu = false;

[
  "mediaArtAlbum_A",
  "mediaArtAlbum_B",
  "mediaArtAlbum_C",
  "mediaArtAlbum_D",
  "mediaArtAlbum_1",
  "mediaArtAlbum_2",
].forEach((id) => {
  const el = document.getElementById(id);

  el.addEventListener("contextmenu", (ev) => {
    registerContextMenu(ev, el, [
      {
        icon: "icons/monosource/image.svg",
        icontint: true,
        label: "Save as PNG Image",
        action: () => {
          saveMedia(el);
        }, // pass element, not ID
      },
      {
        icon: "icons/monosource/info.svg",
        icontint: true,
        label: "Metadata Info",
        action: () => {
          showMediaInfo(String(id).replace("mediaArtAlbum_", ""));
        }, // pass element, not ID
      },
    ]);
  });
});

["media1", "media2"].forEach((id) => {
  const el = document.getElementById(id);

  el.addEventListener("contextmenu", (ev) => {
    registerContextMenu(ev, el, [
      {
        icon: "icons/monosource/picture_in_picture.svg",
        icontint: true,
        label: "Picture-in-picture",
        action: () => {
          requestPIP(el);
        },
      },
      {
        icon: "icons/monosource/fullscreen.svg",
        icontint: true,
        label: "Fullscreen",
        action: () => {
          requestFullscreen(el);
        },
      },
    ]);
  });
});

["bbcode_remove"].forEach((id) => {
  const el = document.getElementById(id);

  el.addEventListener("click", (ev) => {
    registerContextMenuonButton(ev, el, [
      { titleholder: "Remove Format" },
      {
        label: "Basic Formats",
        action: () => {
          stripSelectedBBCode(textarea, 1);
        },
      },
      {
        label: "Text Color",
        action: () => {
          stripSelectedBBCode(textarea, 2);
        },
      },
      {
        label: "Background Color",
        action: () => {
          stripSelectedBBCode(textarea, 11);
        },
      },
      {
        label: "Font Family",
        action: () => {
          stripSelectedBBCode(textarea, 3);
        },
      },
      {
        label: "Font Size",
        action: () => {
          stripSelectedBBCode(textarea, 12);
        },
      },
      {
        label: "Font Variable",
        action: () => {
          stripSelectedBBCode(textarea, 4);
        },
      },
      {
        label: "Letter Spacing",
        action: () => {
          stripSelectedBBCode(textarea, 5);
        },
      },
      {
        label: "Scale X and Y",
        action: () => {
          stripSelectedBBCode(textarea, 6);
        },
      },
      {
        label: "Shadow",
        action: () => {
          stripSelectedBBCode(textarea, 7);
        },
      },
      {
        label: "Blur",
        action: () => {
          stripSelectedBBCode(textarea, 13);
        },
      },
      {
        label: "Stroke",
        action: () => {
          stripSelectedBBCode(textarea, 14);
        },
      },
      {
        label: "Group Content",
        action: () => {
          stripSelectedBBCode(textarea, 8);
        },
      },
      {
        label: "Breaks and Lines",
        action: () => {
          stripSelectedBBCode(textarea, 15);
        },
      },
      {
        label: "Animation",
        action: () => {
          stripSelectedBBCode(textarea, 9);
        },
      },
      {
        label: "Alignment",
        action: () => {
          stripSelectedBBCode(textarea, 10);
        },
      },
      {
        label: "All",
        action: () => {
          stripSelectedBBCode(textarea, 20);
        },
      },
    ]);
  });
});

const ipcMenu = require("electron").ipcRenderer;

ipcMenu.on("menu", (event, string) => {
  switch (string) {
    case "OPTIONS_IMPORT":
      openMediaFile();
      break;
    case "OPTIONS_EJECTALL":
      document.getElementById("ejectBtnA").click();
      document.getElementById("ejectBtnB").click();
      document.getElementById("ejectBtnC").click();
      document.getElementById("ejectBtnD").click();
      document.getElementById("ejectBtn1").click();
      document.getElementById("ejectBtn2").click();
      break;
    case "OPTIONS_EJECTAUDIO":
      document.getElementById("ejectBtnA").click();
      document.getElementById("ejectBtnB").click();
      document.getElementById("ejectBtnC").click();
      document.getElementById("ejectBtnD").click();
      break;
    case "OPTIONS_EJECTVIDEO":
      document.getElementById("ejectBtn1").click();
      document.getElementById("ejectBtn2").click();
      break;
    case "OPTIONS_SYSTEM_RESTART":
      choice({
        title: "Confirmation",
        message: "Are you sure you want to restart your computer?",
        onConfirm: () => {
          if (
            (audioCtx && audioCtx.state == "running") ||
            audioCtx.state == "suspended"
          ) {
            audioCtx.close();
            window.TYPE_FUNCTION = "RESTART";
          }
        },
      });
      break;
    case "OPTIONS_SYSTEM_SHUTDOWN":
      choice({
        title: "Confirmation",
        message: "Are you sure you want to restart your computer?",
        onConfirm: () => {
          if (
            (audioCtx && audioCtx.state == "running") ||
            audioCtx.state == "suspended"
          ) {
            audioCtx.close();
            window.TYPE_FUNCTION = "SHUTDOWN";
          }
        },
      });
      break;
    case "OPTIONS_SYSTEM_HIBERNATE":
      choice({
        title: "Confirmation",
        message: "Are you sure you want to restart your computer?",
        onConfirm: () => {
          if (
            (audioCtx && audioCtx.state == "running") ||
            audioCtx.state == "suspended"
          ) {
            audioCtx.close();
            window.TYPE_FUNCTION = "HIBERNATE";
          }
        },
      });
      break;
    case "OPTIONS_APP_RESTART":
      restartFunc();
      break;
    case "OPTIONS_APP_EXIT":
      closeFunc();
      break;
    case "AUDIO_OPENMIXER_MODERN":
      ipcRenderer.send("window-action", "windows-openvolumemixer");
      break;
    case "AUDIO_OPENMIXER_LEGACY":
      ipcRenderer.send("window-action", "windows-legacy-openvolumemixer");
      break;
    case "AUDIO_SOUNDS_MODERN":
      ipcRenderer.send("window-action", "windows-soundsettings");
      break;
    case "AUDIO_SOUNDS_LEGACY":
      ipcRenderer.send("window-action", "windows-legacy-soundsettings");
      break;
    case "CONTENT_SAMPLER":
      choice({
        title: "You are about to download a sound effects pack",
        message:
          "The app will download a sample pack from the separate repository on GitHub," +
          " By clicking 'Yes', you are agree to remove existiing Sound Effects to update (if you have already). " +
          "or download for first setup.",
        onConfirm: () => {
          document.getElementById("downloadDialog").show();
          startUpdate(0);
        },
      });
      break;
    case "CONTENT_LOOPER":
      choice({
        title: "You are about to download a looper pack",
        message:
          "The app will download a looper pack from the separate repository on GitHub," +
          " By clicking 'Yes', you are agree to remove existiing Looper Pack to update (if you have already). " +
          "or download for first setup.",
        onConfirm: () => {
          document.getElementById("downloadDialog").show();
          startUpdate(1);
        },
      });
      break;
    case "CONTENT_DASHBOARD_REFRESH":
      clearInfo();
      break;
    case "VIEW_MEDIABROWSER":
      ipcRenderer.send("open_mediabrowser");
      break;
    case "VIEW_CONSOLE":
      ipcRenderer.send("open_devconsole");
      break;
    case "VIEW_SYSTEMRENDERER":
      ipcRenderer.send("open_systemRenderer");
      break;
    case "VIEW_EXTERNALTV_ENABLE":
      const el1 = document.getElementById("toggleVisualiserCheckbox");
      el1.checked = !el1.checked;
      document
        .getElementById("toggleVisualiserCheckbox")
        .dispatchEvent(new Event("change", { bubbles: true }));
      break;
    case "VIEW_EXTERNALTV_ENABLE_LYRIC":
      const el2 = document.getElementById("toggleLyricCheckbox");
      el2.checked = !el2.checked;
      document
        .getElementById("toggleLyricCheckbox")
        .dispatchEvent(new Event("change", { bubbles: true }));
      break;
    case "VIEW_EXTERNALTV_CAST":
      window.SFXSTUDIO_CAST();
      break;
    case "VIEW_EXTERNALTV_CAST_OUTPUT":
      window.SFXSTUDIO_CHANGE_OUTPUT();
      break;
    case "HELP_LINKTREE":
      window.open("https://linktr.ee/vjdyofficial", "_blank");
      break;
    case "HELP_OFFICIALPAGE":
      window.open("https://vjdyofficial.github.io", "_blank");
      break;
    case "HELP_GUIDE":
      window.open(
        "https://vjdyofficial.github.io/docs/sfxstudio.html",
        "_blank",
      );
      break;
    case "HELP_SENDISSUE":
      window.open(
        "https://github.com/vjdyofficial/SoundEffectsStudio/issues",
        "_blank",
      );
      break;
    case "SETTINGS":
      dropdownClose();
      ipcRenderer.send("open-settings-window");
      ipcRenderer.send('menuchecks', "SETTINGS", true);
      break;
    case "WORKBENCH":
      ipcRenderer.send("close-settings-window");
      ipcRenderer.send("menuchecks", "SETTINGS", false);
      break;
    default:
      break;
  }
});

document.getElementById("visualisercard").addEventListener("click", (ev) => {
  registerContextMenu(ev, "visualisercard", [
    { titleholder: "Type" },
    {
      type: "radio",
      icon: "icons/monosource/visulaiser.svg",
      icontint: true,
      label: "Spectrum",
      checked: VISUALIZER_TYPE == 0,
      onchange: (v) => {
        clearBeforeSetVisualizer(0);
      },
    },
    {
      type: "radio",
      icon: "icons/monosource/spectrogram.svg",
      icontint: true,
      label: "Spectrogram",
      checked: VISUALIZER_TYPE == 1,
      onchange: (v) => {
        clearBeforeSetVisualizer(1);
      },
    },
    {
      type: "radio",
      icon: "icons/monosource/osc.svg",
      icontint: true,
      label: "Oscillioscope",
      checked: VISUALIZER_TYPE == 2,
      onchange: (v) => {
        clearBeforeSetVisualizer(2);
      },
    },
    {
      type: "radio",
      icon: "icons/monosource/sampler.svg",
      icontint: true,
      label: "Waveform",
      checked: VISUALIZER_TYPE == 3,
      onchange: (v) => {
        clearBeforeSetVisualizer(3);
      },
    },
  ]);
});

["surround_spectator"].forEach((id) => {
  const el = document.getElementById(id);
  ["contextmenu"].forEach((listener) => {
    el.addEventListener(listener, (ev) => {
      registerContextMenu(event, el, [
        {
          label: !ituTest.running ? "Start BLITS Test" : "Stop BLITS Test",
          icon: "icons/monosource/surround_sound.svg",
          icontint: true,
          action: () => {
            audiotestSurround();
          },
        },
        { titleholder: "Channel Label" },
        {
          type: "radio",
          label: "Name",
          checked: SURROUND_CHANNEL_NAMING == 0,
          onchange: (v) => {
            setNames(0);
          },
        },
        {
          type: "radio",
          label: "Channel Number",
          checked: SURROUND_CHANNEL_NAMING == 2,
          onchange: (v) => {
            setNames(2);
          },
        },
        {
          type: "radio",
          label: "Windows Code",
          checked: SURROUND_CHANNEL_NAMING == 1,
          onchange: (v) => {
            setNames(1);
          },
        },
        {
          type: "radio",
          label: "DaVinci Resolve",
          checked: SURROUND_CHANNEL_NAMING == 3,
          onchange: (v) => {
            setNames(3);
          },
        },
        {
          type: "radio",
          label: "Standard Identifiers",
          checked: SURROUND_CHANNEL_NAMING == 4,
          onchange: (v) => {
            setNames(4);
          },
        },
      ]);
    });
  });
});

[".ANDROMEDA_METERS"].forEach((id) => {
  const el = document.querySelector(id);
  ["contextmenu"].forEach((listener) => {
    el.addEventListener(listener, (ev) => {
      registerContextMenu(ev, el, [
        { titleholder: "Type" },
        {
          type: "radio",
          label: "Horizontal",
          checked:
            document.querySelector(".ANDROMEDA_METERS").dataset.orientation ==
            "portrait",
          onchange: (v) => {
            localStorage.setItem("ANDROMEDA_METERS", "portrait");
            document.querySelector(".ANDROMEDA_METERS").dataset.orientation =
              "portrait";
          },
        },
        {
          type: "radio",
          label: "Vertical",
          checked:
            document.querySelector(".ANDROMEDA_METERS").dataset.orientation ==
            "landscape",
          onchange: (v) => {
            localStorage.setItem("ANDROMEDA_METERS", "landscape");
            document.querySelector(".ANDROMEDA_METERS").dataset.orientation =
              "landscape";
          },
        },
      ]);
    });
  });
});

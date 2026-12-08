
const { parentPort } = require("worker_threads");
const { spawn } = require("child_process");
const ffprobe = require("@derhuerst/ffprobe-static");

function createStatsInfo(file, ffprobePath) {
  return new Promise((resolve, reject) => {
    const args = [
      "-v", "quiet",
      "-print_format", "json",
      "-show_streams",
      "-show_format",
      file,
    ];

    const process = spawn(ffprobePath, args);

    let stdout = "";
    let stderr = "";

    process.stdout.on("data", data => stdout += data.toString());
    process.stderr.on("data", data => stderr += data.toString());

    process.on("error", reject);

    process.on("close", code => {
      if (code !== 0) {
        reject(new Error(stderr || `ffprobe exited with code ${code}`));
        return;
      }

      try {
        const data = JSON.parse(stdout);

        const streams = data.streams
          .filter(stream =>
            stream.codec_type === "audio" ||
            stream.codec_type === "video"
          )
          .map(stream => {
            if (stream.codec_type === "audio") {
              return {
                type: "audio",
                index: stream.index,
                codec: stream.codec_name,
                codecLong: stream.codec_long_name,
                sampleRate: stream.sample_rate
                  ? Number(stream.sample_rate) : null,
                channels: stream.channels ?? null,
                channelLayout: stream.channel_layout ?? null,
                bitrate: stream.bit_rate
                  ? Number(stream.bit_rate) : null,
                bitsPerSample:
                  stream.bits_per_sample ??
                  stream.bits_per_raw_sample ?? null,
                duration: stream.duration
                  ? Number(stream.duration) : null,
                language: stream.tags?.language ?? null,
                title: stream.tags?.title ?? null,
              };
            }

            return {
              type: "video",
              index: stream.index,
              codec: stream.codec_name,
              codecLong: stream.codec_long_name,
              width: stream.width ?? null,
              height: stream.height ?? null,
              frameRate: stream.r_frame_rate ?? null,
              bitrate: stream.bit_rate
                ? Number(stream.bit_rate) : null,
              duration: stream.duration
                ? Number(stream.duration) : null,
              pixelFormat: stream.pix_fmt ?? null,
              profile: stream.profile ?? null,
              language: stream.tags?.language ?? null,
              title: stream.tags?.title ?? null,
            };
          });

        resolve({
          format: {
            name: data.format?.format_name ?? null,
            longName: data.format?.format_long_name ?? null,
            duration: data.format?.duration
              ? Number(data.format.duration) : null,
            size: data.format?.size
              ? Number(data.format.size) : null,
            bitrate: data.format?.bit_rate
              ? Number(data.format.bit_rate) : null,
          },
          streams,
        });
      } catch (error) {
        reject(error);
      }
    });
  });
}

function createStatsAdvanced(file) {
  return new Promise((resolve, reject) => {
    const args = [
      "-v", "quiet",
      "-print_format", "json",
      "-show_format",
      "-show_streams",
      file,
    ];

    const process = spawn(ffprobe, args);

    let stdout = "";
    let stderr = "";

    process.stdout.on("data", data => stdout += data.toString());
    process.stderr.on("data", data => stderr += data.toString());

    process.on("error", reject);

    process.on("close", code => {
      if (code !== 0) {
        reject(new Error(
          `ffprobe exited with code ${code}\n${stderr}`
        ));
        return;
      }

      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error);
      }
    });
  });
}

// Worker message handler
parentPort.on("message", async ({ id, action, file, ffprobePath }) => {
  try {
    let result;

    switch (action) {
      case "statsInfo":
        result = await createStatsInfo(file, ffprobePath || ffprobe);
        break;

      case "statsAdvanced":
        result = await createStatsAdvanced(file);
        break;

      default:
        throw new Error(`Unknown action: ${action}`);
    }

    parentPort.postMessage({
      id,
      success: true,
      result,
    });

  } catch (error) {
    parentPort.postMessage({
      id,
      success: false,
      error: error.message,
    });
  }
});

// node check-video.mjs <file.mp4> [--min 20] [--max 600] [--vertical]
// Fails (exit 1) unless the file is a real H.264 video with an audio track, plays for between --min and --max seconds,
// has the expected size (1920x1080, or 1080x1920 with --vertical) and is not a near-blank recording.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const min = opt("--min", 20), max = opt("--max", 600), vertical = args.includes("--vertical");
const fail = (m) => { console.error(`check-video: FAIL ${file ?? ""}: ${m}`); process.exit(1); };
if (!file) fail("no file given");
if (!existsSync(file)) fail("file does not exist");
let info;
try { info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", file]).toString()); }
catch (e) { fail("ffprobe could not read it: " + String(e.message).split("\n")[0]); }
const v = info.streams.find((s) => s.codec_type === "video"), a = info.streams.find((s) => s.codec_type === "audio");
const d = Number(info.format?.duration ?? 0);
if (!v) fail("no video stream");
if (v.codec_name !== "h264") fail(`video codec is ${v.codec_name}, expected h264`);
if (!a) fail("no audio (narration) track");
const [W, H] = vertical ? [1080, 1920] : [1920, 1080];
if (v.width !== W || v.height !== H) fail(`size ${v.width}x${v.height}, expected ${W}x${H}`);
if (!(d >= min)) fail(`only ${d.toFixed(1)} s long (minimum ${min} s)`);
if (d > max) fail(`${d.toFixed(1)} s long (maximum ${max} s)`);
const bytesPerSec = statSync(file).size / d;
if (bytesPerSec < 20000) fail(`only ${Math.round(bytesPerSec / 1000)} kB per second: the recording is almost blank`);
console.log(`check-video: ok ${file} ${v.width}x${v.height} ${d.toFixed(1)} s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);

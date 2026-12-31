// 유튜브 주소 → 영상 다운로드(내 컴퓨터의 downloads 폴더에 저장) + 저장된 영상 제공
// Vite 개발/미리보기 서버에 붙는 미들웨어 플러그인이다.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DOWNLOAD_DIR = path.join(ROOT, "downloads");
const LOCAL_YTDLP = path.join(ROOT, "tools", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const VIDEO_EXT = new Set([".mp4", ".webm", ".mkv", ".mov"]);
const MIME = { ".mp4": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska", ".mov": "video/quicktime" };
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be"]);

function ytdlpCommand() {
  return fs.existsSync(LOCAL_YTDLP) ? LOCAL_YTDLP : "yt-dlp";
}

function parseYoutubeUrl(text) {
  try {
    const url = new URL(String(text).trim());
    if (!["http:", "https:"].includes(url.protocol) || !YT_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 10_000) { reject(new Error("요청이 너무 커요.")); req.destroy(); }
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function listVideos() {
  if (!fs.existsSync(DOWNLOAD_DIR)) return [];
  return fs.readdirSync(DOWNLOAD_DIR)
    .filter((name) => VIDEO_EXT.has(path.extname(name).toLowerCase()))
    .map((name) => {
      const stat = fs.statSync(path.join(DOWNLOAD_DIR, name));
      return { file: name, size: stat.size, savedAt: stat.mtimeMs };
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

// yt-dlp 실행. 같은 영상이 이미 있으면 다시 받지 않고 그 파일을 돌려준다.
function download(url) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    const args = [
      "--no-playlist",
      "--no-progress",
      "--restrict-filenames",
      "--windows-filenames",
      // 자세 분석에는 소리가 필요 없으므로 영상 전용 스트림(H.264 우선, 720p 이하)을 받는다. ffmpeg 불필요.
      "-f", "bv*[ext=mp4][vcodec^=avc1][height<=720]/bv*[ext=mp4][height<=720]/b[ext=mp4][height<=720]/b[height<=720]/b",
      "-o", path.join(DOWNLOAD_DIR, "%(title).80B [%(id)s].%(ext)s"),
      "--js-runtimes", "node",
      // 경로는 한글 인코딩이 깨질 수 있어 출력하지 않고, 영상 ID로 저장된 파일을 찾는다
      "--print", "id",
      "--no-simulate", // --print만 쓰면 다운로드 없이 정보만 출력하므로 반드시 필요
      "--",
      url,
    ];
    const child = spawn(ytdlpCommand(), args, { windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => reject(new Error(
      e.code === "ENOENT" ? "yt-dlp를 찾을 수 없어요. tools 폴더에 yt-dlp.exe를 넣어 주세요." : e.message,
    )));
    child.on("close", (code) => {
      if (code !== 0) {
        const line = err.trim().split("\n").filter(Boolean).pop() ?? "알 수 없는 오류";
        return reject(new Error(`다운로드 실패: ${line}`));
      }
      const id = out.trim().split(/\r?\n/).filter(Boolean).pop();
      const found = listVideos().find((v) => id && v.file.includes(`[${id}]`));
      if (!found) return reject(new Error("저장된 파일을 찾지 못했어요."));
      resolve({ file: found.file });
    });
  });
}

// Range 요청을 지원하는 파일 전송 (영상 탐색에 필요)
function serveFile(req, res, name, asDownload) {
  const safe = path.basename(decodeURIComponent(name));
  if (asDownload) {
    // 휴대폰 등 접속한 기기에 파일로 저장 (한글 파일명 대응)
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(safe)}`);
  }
  const full = path.join(DOWNLOAD_DIR, safe);
  const ext = path.extname(safe).toLowerCase();
  if (!VIDEO_EXT.has(ext) || !fs.existsSync(full)) { res.statusCode = 404; return res.end(); }
  const { size } = fs.statSync(full);
  res.setHeader("Content-Type", MIME[ext]);
  res.setHeader("Accept-Ranges", "bytes");
  const match = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
  if (match) {
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.statusCode = 416; return res.end(); }
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Content-Length", end - start + 1);
    return fs.createReadStream(full, { start, end }).pipe(res);
  }
  res.setHeader("Content-Length", size);
  return fs.createReadStream(full).pipe(res);
}

function handler(req, res, next) {
  const pathname = (req.url ?? "").split("?")[0];
  (async () => {
    if (pathname === "/api/youtube" && req.method === "POST") {
      let url;
      try { url = parseYoutubeUrl(JSON.parse(await readBody(req)).url); } catch { url = null; }
      if (!url) return sendJson(res, 400, { error: "올바른 유튜브 주소를 입력해 주세요." });
      try {
        return sendJson(res, 200, await download(url));
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    }
    if (pathname === "/api/videos" && req.method === "GET") return sendJson(res, 200, listVideos());
    if (pathname.startsWith("/downloads/") && req.method === "GET") {
      const asDownload = new URL(req.url, "http://x").searchParams.has("download");
      return serveFile(req, res, pathname.slice("/downloads/".length), asDownload);
    }
    return next();
  })().catch((e) => sendJson(res, 500, { error: e.message }));
}

export default function youtubeDownloader() {
  return {
    name: "youtube-downloader",
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

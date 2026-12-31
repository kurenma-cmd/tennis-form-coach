import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import youtubeDownloader from "./server/youtube.js";
import coachApi from "./server/coach.js";

export default defineConfig({
  // GitHub Pages 배포 시 워크플로가 BASE_PATH=/<저장소이름>/ 을 지정한다
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), youtubeDownloader(), coachApi()],
  server: {
    // downloads 폴더의 영상이 바뀌어도 개발 서버가 새로고침되지 않도록 제외
    watch: { ignored: ["**/downloads/**", "**/tools/**", "**/coach-settings.json"] },
  },
  build: {
    rollupOptions: {
      // 앱 + 선수 데이터 변환 도구(/import.html)
      input: { main: "index.html", import: "import.html" },
    },
  },
});

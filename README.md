# textvideo (continued)

Desktop app cho phép biến truyện chữ thành video bằng Kling AI / Veo3 / Nano Banana / ElevenLabs — qua đăng nhập tài khoản, không dùng API key.

> **Phiên bản này** = baseline `dvdu02-ux/textvideo` (M0 → M7.3 đã merge) + 4 package mới M8–M11 (TTS, Lipsync, Compositor, Pipeline E2E).

## Yêu cầu

- Node.js 20+ (khuyến nghị 22 LTS)
- pnpm 9+
- **ffmpeg** (system PATH — bắt buộc cho M10 Compositor; có thể fall back sang `ffmpeg-static` nếu cài thêm)
- Python 3.11 (chỉ cần nếu muốn lipsync live-action — tuỳ chọn, fall back passthrough)
- Google Chrome (khuyến nghị, để Playwright dùng channel='chrome' giảm fingerprint suspicious)
- GPU 8GB+ VRAM cho LatentSync (tuỳ chọn)

## Cài đặt

```bash
pnpm install
```

`postinstall` sẽ tự diagnose môi trường (ffmpeg / python / chrome / venv) và in cảnh báo cho deps thiếu — không block install.

## Chạy dev

```bash
pnpm dev
```

## Build production

```bash
pnpm build
```

## Cấu trúc

```
textvideo-continued/
├── apps/
│   └── desktop/         Electron app (main + preload + renderer)
│       └── src/main/ipc/   auth, analyzer, accounts, series, chapters,
│                           characters, settings, keyframes, videos,
│                           pipeline (NEW)
├── packages/
│   ├── core/            Shared types, Zod schemas, constants, errors,
│   │                    parseLlmJson, visual-mode presets
│   ├── auth/            Playwright session manager (3 provider profile)
│   ├── llm-analyzer/    Gemini Web client + Story Bible 2-pass
│   ├── memory/          Series/Arc/Chapter/Episode + Character & Setting
│   │                    memory + Embeddings + RAG + Account pool
│   ├── imagegen/        Nano Banana adapter (stub) + KeyframeService
│   │                    + GeminiCritic + ImageStorage
│   ├── videogen/        Kling/Veo3 stub adapters + VideoService
│   │                    + VideoStorage + stub-mp4 generator
│   ├── storage/         Drizzle ORM v2 schema + migrations
│   ├── tts/             [NEW M8] WAV writer + StubTtsAdapter +
│   │                    ElevenLabsWebAdapter (skeleton) + SceneTtsService
│   ├── lipsync/         [NEW M9] PassthroughAdapter + LatentSyncAdapter
│   │                    (Python subprocess) + LipsyncRunner
│   ├── compositor/      [NEW M10] REAL ffmpeg pipeline:
│   │                    normalise per-scene + concat demuxer / xfade
│   │                    chain + intro/outro + faststart MP4
│   └── pipeline/        [NEW M11] PipelineRunner — keyframes → video
│                        → audio → lipsync → compose, with graceful
│                        fallbacks per stage
└── scripts/             postinstall.ts (env diagnose)
```

## Status

- [x] M0 — Bootstrap monorepo + Electron skeleton + visual-mode presets
- [x] M1 — Auth (Playwright session cho Google / Kling / ElevenLabs, stealth)
- [x] M2 — LLM analyzer (Gemini scrape, Story Bible 2-pass + cross-validate)
- [x] M3 — V2 schema + Character/Setting memory + Embedder + RAG + UI tabs
- [x] M4 — Auto-Analysis Pipeline (orchestrator + chapters/scenes IPC + UI)
- [x] M5 — Multi-account pool (≤ 10 account/provider) + Tab Tài khoản
- [x] M6 — Imagegen (Banana stub + KeyframeService + GeminiCritic)
- [x] M7.1–7.3 — Videogen (Kling/Veo3 stub) + VideoService + per-scene preview
- [x] **M8 — TTS** (StubTtsAdapter + ElevenLabsWebAdapter skeleton + SceneTtsService)
- [x] **M9 — Lipsync** (Passthrough + LatentSync subprocess + LipsyncRunner gating theo visualMode)
- [x] **M10 — Compositor** (REAL ffmpeg: normalise + concat demuxer / xfade chain + intro/outro)
- [x] **M11 — Pipeline E2E** (PipelineRunner + IPC `pipeline:render` + UI tab "Render video")
- [ ] M12 — Polish + installer (Win/Mac/Linux) + auto-update + telemetry

## Sử dụng

1. **Cài đặt**: `pnpm install` (tự rebuild better-sqlite3 cho Electron + diagnose env).
2. **Chạy dev**: `pnpm dev` → Electron app mở.
3. **Tạo Series + Chapter** ở tab "Truyện".
4. **Phân tích** truyện ở tab "Phân tích" (cần đăng nhập Google ở tab "Tài khoản" trước cho Gemini scrape).
5. **Render video** ở tab "Render video":
   - Chọn chương đã phân tích.
   - Chọn provider video (kling / veo3 / stub), aspect, crossfade, TTS signal.
   - Click "Render full video" → pipeline chạy tuần tự keyframes → video → audio → lipsync → compose.
   - Output MP4 nằm tại `<userData>/data/composites/<series>__<chapter>__<timestamp>.mp4`.

## Tests

```bash
pnpm test         # 243 tests trong 12 packages
pnpm typecheck    # check tất cả 12 packages
pnpm --filter desktop build   # production bundle
```

## Lưu ý quan trọng

- **TTS hiện là stub** (sinh WAV silence/sine theo duration). ElevenLabs scraper chỉ là skeleton — cần điền selector + login flow để bật.
- **Lipsync hiện là passthrough** cho 2D/3D mode. Cho live-action mode, cần `python/.venv` với LatentSync (`pnpm setup:python` chưa implement, làm thủ công: `python3 -m venv python/.venv && source python/.venv/bin/activate && pip install torch latentsync`).
- **Compositor là THẬT** — dùng ffmpeg system. Không có ffmpeg → throw runtime error.
- **Video adapters Kling/Veo3 hiện là stub** (sinh MP4 fake). Phải replace bằng web adapter thật ở M7.4 trước khi xuất video chất lượng.
- **Account pool** — ≤ 10 account/provider, xoay vòng giảm rủi ro ToS. Vẫn nên dùng proxy nếu chạy production.

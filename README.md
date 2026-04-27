# textvideo

Desktop app cho phép biến truyện chữ thành video bằng Kling AI / Veo3 / Nano Banana / ElevenLabs — qua đăng nhập tài khoản, không dùng API key.

## Yêu cầu

- Node.js 20+ (khuyến nghị 22 LTS)
- pnpm 9+
- Python 3.11 (sẽ tự setup venv khi cài lần đầu)
- ffmpeg (auto download qua `ffmpeg-static`)
- GPU 8GB+ VRAM cho lipsync (tuỳ chọn, có CPU fallback)

## Cài đặt

```bash
pnpm install
```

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
textvideo/
├── apps/
│   └── desktop/         Electron app (main + preload + renderer)
│       └── src/main/ipc/   auth, analyzer, accounts, series, chapters,
│                           characters, settings, keyframes, videos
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
│   └── storage/         Drizzle ORM v2 schema + migrations
└── scripts/             Postinstall, dev helpers
```

Các package chưa có (TODO): `tts` (ElevenLabs), `lipsync` (LatentSync),
`compositor` (ffmpeg merge cuối), `python/` (venv tự setup).

## Status

- [x] M0 — Bootstrap monorepo + Electron skeleton + visual-mode presets
- [x] M1 — Auth (Playwright session cho Google / Kling / ElevenLabs, stealth)
- [x] M2 — LLM analyzer (Gemini scrape, Story Bible 2-pass + cross-validate)
- [x] M3 — V2 schema + Character/Setting memory + Embedder + RAG + UI tabs
- [x] M4 — Auto-Analysis Pipeline (orchestrator + chapters/scenes IPC + UI)
- [x] M5 — Multi-account pool (≤ 10 account/provider) + Tab Tài khoản
- [x] M6 — Imagegen (Banana stub + KeyframeService + GeminiCritic)
- [x] M7.1–7.3 — Videogen (Kling/Veo3 stub) + VideoService + per-scene preview
- [ ] M8 — TTS (ElevenLabs scraper)
- [ ] M9 — Lipsync (LatentSync subprocess + Python venv tự setup)
- [ ] M10 — Compositor (ffmpeg ghép phim cuối + intro/outro)
- [ ] M11 — Pipeline E2E (analyzer → imagegen → videogen → tts → lipsync → compositor)
- [ ] M12 — Polish + installer (Win/Mac/Linux) + auto-update

> ⚠ Đa số adapter video/image hiện đang là **stub** (sinh MP4/PNG fake).
> Cần thay bằng adapter thật khi có account test, và thực thi M8–M11 để
> đạt được pipeline end-to-end ra video MP4 hoàn chỉnh.

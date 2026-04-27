import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { BrowserContext, Page } from 'playwright';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';

function findFullChromium(): string | null {
  const cacheDir = `${homedir()}/.cache/ms-playwright`;
  if (!existsSync(cacheDir)) return null;
  try {
    // Tìm folder chromium-XXXX (KHÔNG phải chromium_headless_shell-).
    const entries = readdirSync(cacheDir).filter(
      (n) => n.startsWith('chromium-') && !n.includes('headless'),
    );
    for (const entry of entries) {
      const candidate = `${cacheDir}/${entry}/chrome-linux64/chrome`;
      if (existsSync(candidate)) return candidate;
      const altCandidate = `${cacheDir}/${entry}/chrome-linux/chrome`;
      if (existsSync(altCandidate)) return altCandidate;
    }
  } catch {
    // ignore
  }
  return null;
}
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ProviderError } from '@textvideo/core';
import type {
  LaunchOptions,
  LoginStatusCallback,
  Provider,
  SessionManager,
} from './types.js';
import { PROVIDER_CONFIGS } from './providers.js';

// Apply stealth plugin once (anti-detection).
chromium.use(StealthPlugin());

export interface PlaywrightSessionManagerOptions {
  /**
   * Thư mục gốc cho profile (Electron `app.getPath('userData')` / 'profiles').
   * Mỗi provider sẽ có sub-folder riêng.
   */
  profileBasePath: string;
  /** Optional path Chrome thật (channel: 'chrome' tin tưởng hơn Chromium bare). */
  chromeExecutablePath?: string;
}

const DEFAULT_HEADLESS: Record<Provider, boolean> = {
  google: false, // Google detect Chromium headless rất gắt; mở headful để an toàn.
  kling: false,
  elevenlabs: true,
};

export class PlaywrightSessionManager implements SessionManager {
  private contexts = new Map<Provider, BrowserContext>();

  constructor(private opts: PlaywrightSessionManagerOptions) {
    if (!existsSync(opts.profileBasePath)) {
      mkdirSync(opts.profileBasePath, { recursive: true });
    }
  }

  getProfilePath(provider: Provider): string {
    return join(this.opts.profileBasePath, provider);
  }

  async isLoggedIn(provider: Provider): Promise<boolean> {
    const profilePath = this.getProfilePath(provider);
    if (!existsSync(profilePath)) return false;

    const ctx = await this.launchContext(provider, { headless: true });
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    try {
      const cfg = PROVIDER_CONFIGS[provider];
      return await cfg.isLoggedIn(page);
    } catch (e) {
      throw new ProviderError(provider, 'Lỗi khi kiểm tra session', e);
    } finally {
      await this.closeContext(provider);
    }
  }

  async login(provider: Provider, onStatus?: LoginStatusCallback): Promise<void> {
    const cfg = PROVIDER_CONFIGS[provider];
    onStatus?.({ phase: 'opening', message: `Đang mở cửa sổ đăng nhập ${cfg.label}…` });

    // Đảm bảo context cũ đã đóng để tránh xung đột.
    await this.closeContext(provider);

    const ctx = await this.launchContext(provider, { headless: false });
    const page = ctx.pages()[0] ?? (await ctx.newPage());

    try {
      await page.goto(cfg.loginUrl, { waitUntil: 'domcontentloaded' });
      onStatus?.({
        phase: 'awaiting_user',
        message: `Vui lòng đăng nhập ${cfg.label} trong cửa sổ vừa mở.`,
      });

      // Poll detect login completed every 2s, max 5 phút.
      const start = Date.now();
      const TIMEOUT_MS = 5 * 60 * 1000;
      let lastUrl = page.url();
      // eslint-disable-next-line no-constant-condition
      while (true) {
        if (page.isClosed()) {
          onStatus?.({ phase: 'cancelled', message: 'User đã đóng cửa sổ.' });
          throw new ProviderError(provider, 'Login cancelled');
        }
        const completed = await cfg.loginCompleted(page).catch(() => false);
        if (completed) break;

        const url = page.url();
        if (url !== lastUrl) {
          lastUrl = url;
          onStatus?.({
            phase: 'detecting',
            message: `Đang kiểm tra session…`,
          });
        }
        if (Date.now() - start > TIMEOUT_MS) {
          throw new ProviderError(provider, 'Login timeout (5 phút)');
        }
        await page.waitForTimeout(2000);
      }

      onStatus?.({ phase: 'success', message: `Đã đăng nhập ${cfg.label}.` });
    } catch (e) {
      onStatus?.({
        phase: 'failed',
        message: `Đăng nhập ${cfg.label} thất bại: ${(e as Error).message}`,
      });
      throw e;
    } finally {
      // Giữ profile, chỉ đóng context.
      await this.closeContext(provider);
    }
  }

  async launchContext(provider: Provider, opts?: LaunchOptions): Promise<BrowserContext> {
    const existing = this.contexts.get(provider);
    if (existing && !existing.pages().every((p) => p.isClosed())) {
      return existing;
    }

    const profilePath = this.getProfilePath(provider);
    if (!existsSync(profilePath)) mkdirSync(profilePath, { recursive: true });

    const headless = opts?.headless ?? DEFAULT_HEADLESS[provider];
    const executablePath = opts?.executablePath ?? this.opts.chromeExecutablePath;
    const viewport = opts?.viewport ?? { width: 1280, height: 800 };

    // Ưu tiên: explicit executablePath > Chrome thật từ channel > Chromium bundled.
    // Chrome thật chống bot tốt hơn, nhưng nếu chưa cài (pnpm exec playwright install chrome)
    // thì rơi về Chromium bundled (vẫn có stealth plugin).
    const launchOpts: Parameters<typeof chromium.launchPersistentContext>[1] = {
      headless,
      viewport,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-features=IsolateOrigins,site-per-process',
      ],
      ignoreDefaultArgs: ['--enable-automation'],
    };
    if (executablePath) {
      launchOpts.executablePath = executablePath;
    } else if (existsSync('/opt/google/chrome/chrome') || existsSync('/usr/bin/google-chrome-stable')) {
      launchOpts.channel = 'chrome';
    } else {
      // Auto-detect Chromium full build từ playwright cache (KHÔNG phải headless-shell).
      const fullChromium = findFullChromium();
      if (fullChromium) launchOpts.executablePath = fullChromium;
    }
    const ctx = await chromium.launchPersistentContext(profilePath, launchOpts);
    this.contexts.set(provider, ctx);
    return ctx;
  }

  async logout(provider: Provider): Promise<void> {
    await this.closeContext(provider);
    const profilePath = this.getProfilePath(provider);
    if (existsSync(profilePath)) {
      rmSync(profilePath, { recursive: true, force: true });
    }
  }

  async closeAll(): Promise<void> {
    for (const provider of this.contexts.keys()) {
      await this.closeContext(provider);
    }
  }

  private async closeContext(provider: Provider): Promise<void> {
    const ctx = this.contexts.get(provider);
    if (!ctx) return;
    try {
      await ctx.close();
    } catch {
      /* ignore */
    }
    this.contexts.delete(provider);
  }
}

/** Helper convenience: lấy 1 page mới trong context của provider. */
export async function newPage(ctx: BrowserContext): Promise<Page> {
  return ctx.newPage();
}

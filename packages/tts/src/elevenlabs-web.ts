// ElevenLabs Web adapter — driven by Playwright with a logged-in profile from
// @textvideo/auth. SKELETON ONLY: the real selectors must be filled in by the
// developer running with a real account, since the ElevenLabs UI changes
// frequently and we cannot test against it from CI.
//
// To enable: replace the throw in generate() with the actual click sequence
// and download capture. Until then the pipeline falls back to StubTtsAdapter.

import { ProviderError } from '@textvideo/core';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { AudioStorage } from './audio-storage.js';
import type { TtsAdapter, TtsRequest, TtsResult, TtsProvider } from './types.js';

export interface ElevenLabsWebAdapterOptions {
  seriesId: string;
  ownerId: string;
  /** Playwright BrowserContext from PlaywrightSessionManager.launchContext('elevenlabs'). */
  context: BrowserContext;
  /** Optional sample-rate target (informational, ElevenLabs returns its own). */
  expectedSampleRate?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export class ElevenLabsWebAdapter implements TtsAdapter {
  readonly provider: TtsProvider = 'elevenlabs';

  constructor(
    private readonly storage: AudioStorage,
    private readonly opts: ElevenLabsWebAdapterOptions,
  ) {}

  async generate(_req: TtsRequest): Promise<TtsResult> {
    // INTENTIONAL: do not auto-run scraping logic until a developer with a
    // real account fills in the selectors. The pipeline orchestrator detects
    // this and falls back to the stub adapter.
    throw new ProviderError(
      'elevenlabs',
      'ElevenLabsWebAdapter not implemented yet — fill in selectors in elevenlabs-web.ts. ' +
        'Falling back to StubTtsAdapter.',
    );
  }

  // --- Helpers (unused until generate() is implemented) -------------------

  protected async _newPage(): Promise<Page> {
    const page = await this.opts.context.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    return page;
  }

  protected async _typeAndSubmit(page: Page, text: string): Promise<void> {
    // SKELETON — selectors below are illustrative only.
    await page.goto('https://elevenlabs.io/app/speech-synthesis');
    await page.fill('textarea[name="text"]', text);
    await page.click('button:has-text("Generate")');
    await page.waitForSelector('audio', { state: 'visible' });
  }
}

/** Util — checks whether a Playwright Browser has a logged-in profile. */
export async function isElevenLabsLoggedIn(browser: Browser): Promise<boolean> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('https://elevenlabs.io/app/home', { timeout: DEFAULT_TIMEOUT_MS });
  const url = page.url();
  await context.close();
  return !url.includes('/sign-in');
}

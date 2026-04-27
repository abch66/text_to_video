import type { BrowserContext } from 'playwright';
import { ProviderError, RateLimitError, SessionExpiredError } from '@textvideo/core';
import { ImageStorage } from './image-storage.js';
import type { ImageGenAdapter, ImageGenRequest, ImageGenResult, ImageKind } from './types.js';

/**
 * Banana = Gemini Image Generation (a.k.a. "Nano Banana", model
 * `gemini-2.5-flash-image-preview`). UI flow trên gemini.google.com:
 *
 *   1. Mở chat (https://gemini.google.com/app).
 *   2. Bật image-gen mode bằng cách kèm câu "tạo ảnh" / "generate an image" trong prompt.
 *   3. Đợi Gemini stream xong, lấy <img> trong message cuối.
 *   4. Tải bytes ảnh xuống đĩa.
 *
 * ⚠️ Selectors có thể đổi khi Google update UI. Nếu fail, có thể quan sát flow
 *    bằng `DEBUG_GEMINI=1` (sẽ dump screenshot vào /tmp).
 *
 * Adapter này chỉ phụ thuộc Playwright BrowserContext — cùng cơ chế login như
 * `GeminiWebClient` ở `packages/llm-analyzer`. Nếu sau này có Imagen/AI Studio
 * API key, swap sang `BananaApiAdapter` mà không cần đổi caller.
 */
export class BananaWebAdapter implements ImageGenAdapter {
  readonly provider = 'banana';

  constructor(
    private readonly ctx: BrowserContext,
    private readonly storage: ImageStorage,
    private readonly defaults: { seriesId: string; kind: ImageKind; ownerId: string },
  ) {}

  async generateImage(req: ImageGenRequest, _opts?: { outputPath: string }): Promise<ImageGenResult> {
    const page = await this.ctx.newPage();
    try {
      await page.goto('https://gemini.google.com/app', { waitUntil: 'domcontentloaded' });

      if (page.url().includes('accounts.google.com/signin')) {
        throw new SessionExpiredError('google');
      }

      // Compose prompt: dụ Gemini nhả ảnh ngay turn này
      const composed = composeImagePrompt(req);

      const input = page
        .locator(
          'rich-textarea [contenteditable="true"], textarea[aria-label*="prompt" i], div[contenteditable="true"][role="textbox"]',
        )
        .first();
      await input.waitFor({ state: 'visible', timeout: 30_000 });
      await input.click();
      await page.keyboard.insertText(composed);

      const sendBtn = page
        .locator(
          'button[aria-label*="Send" i], button[aria-label*="Gửi" i], button[aria-label*="Submit" i]',
        )
        .first();
      await sendBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await sendBtn.click().catch(async () => {
        await input.press('Control+Enter');
      });

      // Đợi response done (Stop button biến mất)
      const stop = page.locator('button[aria-label*="Stop" i], button[aria-label*="Dừng" i]').first();
      await stop.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
      await stop.waitFor({ state: 'hidden', timeout: 5 * 60_000 });
      await page.waitForTimeout(1500);

      await detectRefusal(page);

      // Lấy <img> trong response cuối — Gemini UI render image-gen thành <img>
      // bên trong model-response. Có thể có nhiều hình; chọn cái cuối.
      const imgSrc = await page
        .locator('model-response img[src], message-content img[src]')
        .last()
        .getAttribute('src', { timeout: 15_000 })
        .catch(() => null);

      if (!imgSrc) {
        throw new ProviderError('google', 'Gemini không trả ảnh — có thể model rejected prompt');
      }

      const buf = await fetchImageBytes(imgSrc, page);
      const imagePath = this.storage.write({
        seriesId: this.defaults.seriesId,
        kind: this.defaults.kind,
        ownerId: this.defaults.ownerId,
        data: buf,
        ext: 'png',
      });

      return {
        imagePath,
        prompt: composed,
        seed: req.seed,
        provider: this.provider,
        cost: 0,
        metadata: { src: imgSrc.startsWith('data:') ? '<inline-data-url>' : imgSrc },
      };
    } finally {
      await page.close().catch(() => {});
    }
  }
}

function composeImagePrompt(req: ImageGenRequest): string {
  const parts = [
    `Generate an image (${req.aspectRatio ?? '16:9'}) of:`,
    req.prompt,
    req.negativePrompt ? `\nAvoid: ${req.negativePrompt}` : '',
    req.seed ? `\nSeed hint: ${req.seed}` : '',
    '\nReturn just the image, no extra commentary.',
  ];
  return parts.filter(Boolean).join('\n');
}

async function fetchImageBytes(src: string, page: import('playwright').Page): Promise<Buffer> {
  if (src.startsWith('data:')) {
    const idx = src.indexOf(',');
    if (idx === -1) throw new ProviderError('google', 'Invalid data: URL from Gemini');
    return Buffer.from(src.slice(idx + 1), 'base64');
  }
  // Use the page's fetch so that Google session cookies are attached
  const b64 = await page.evaluate(async (url) => {
    const res = await fetch(url);
    const ab = await res.arrayBuffer();
    let bin = '';
    const view = new Uint8Array(ab);
    for (let i = 0; i < view.byteLength; i++) bin += String.fromCharCode(view[i]!);
    return btoa(bin);
  }, src);
  return Buffer.from(b64, 'base64');
}

async function detectRefusal(page: import('playwright').Page): Promise<void> {
  const text = await page
    .locator('model-response, message-content')
    .last()
    .innerText({ timeout: 5_000 })
    .catch(() => '');
  if (/rate limit|too many requests|usage limit/i.test(text)) {
    throw new RateLimitError('google');
  }
  if (/can't generate|cannot create|policy violation/i.test(text) && !/<img/i.test(text)) {
    throw new ProviderError('google', `Gemini từ chối prompt: ${text.slice(0, 200)}`);
  }
}

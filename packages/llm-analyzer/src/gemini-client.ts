import type { BrowserContext, Page } from 'playwright';
import { ProviderError, RateLimitError, SessionExpiredError } from '@textvideo/core';

/**
 * Client tương tác với Gemini Web UI thông qua Playwright (account-login mode).
 *
 * Strategy: gửi prompt vào textarea, đợi response stream xong, copy text từ message cuối.
 *
 * ⚠️ Selectors có thể đổi khi Google update UI. Mọi locator dùng aria-label
 * hoặc role thay vì class CSS để giảm flaky.
 */
export class GeminiWebClient {
  constructor(private ctx: BrowserContext) {}

  async sendPrompt(prompt: string, opts?: { timeoutMs?: number }): Promise<string> {
    const timeoutMs = opts?.timeoutMs ?? 5 * 60 * 1000;
    const page = await this.openChat();

    try {
      // Phát hiện session expired sớm
      if (page.url().includes('accounts.google.com/signin')) {
        throw new SessionExpiredError('google');
      }

      // Locator textarea: Gemini dùng <rich-textarea> với contenteditable.
      // Fallback list: [aria-label*="prompt"], [contenteditable="true"], textarea.
      const input = page
        .locator('rich-textarea [contenteditable="true"], textarea[aria-label*="prompt" i], div[contenteditable="true"][role="textbox"]')
        .first();

      await input.waitFor({ state: 'visible', timeout: 30_000 });
      await input.click();
      // Type bằng keyboard (paste an toàn hơn nếu prompt dài)
      await page.keyboard.insertText(prompt);

      // Submit: Send button (aria-label="Send message" / "Gửi") hoặc Enter
      const sendBtn = page
        .locator(
          'button[aria-label*="Send" i], button[aria-label*="Gửi" i], button[aria-label*="Submit" i]'
        )
        .first();
      // Đảm bảo nút active (nếu Gemini disabled khi rỗng)
      await sendBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await sendBtn.click({ trial: false }).catch(async () => {
        // Fallback: nhấn Ctrl+Enter
        await input.press('Control+Enter');
      });

      // Wait response done: nút "Stop generating" xuất hiện rồi biến mất.
      const stopBtn = page.locator(
        'button[aria-label*="Stop" i], button[aria-label*="Dừng" i]'
      );
      // Có thể stopBtn không xuất hiện nếu response quá nhanh → tolerant
      await stopBtn.first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});

      // Đợi stop button biến mất → response done
      await stopBtn.first().waitFor({ state: 'hidden', timeout: timeoutMs });

      // Thêm 1.5s buffer cho stream cuối
      await page.waitForTimeout(1500);

      // Detect rate limit / refusal
      await this.detectRefusal(page);

      // Lấy response: ưu tiên Copy button (markdown đầy đủ, không có UI noise),
      // fallback sang innerText của model-response cuối cùng.
      let responseText = '';

      // Strategy 1: Click Copy button → đọc clipboard
      try {
        const copyBtn = page
          .locator(
            'button[aria-label*="Copy" i], button[aria-label*="Sao chép" i], button[data-test-id*="copy" i]',
          )
          .last();
        if (await copyBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
          await copyBtn.click();
          await page.waitForTimeout(500);
          const clip = await page
            .evaluate(() => navigator.clipboard.readText())
            .catch(() => '');
          if (clip && clip.length > 50) {
            responseText = clip;
          }
        }
      } catch {
        // ignore, fall through
      }

      // Strategy 2: innerText của model-response cuối cùng
      if (!responseText.trim()) {
        responseText = await page
          .locator('model-response, message-content, [data-message-id]')
          .last()
          .innerText({ timeout: 10_000 })
          .catch(() => '');
      }

      // Strategy 3: evaluate trực tiếp trên DOM, lọc bỏ "Show thinking" / nút UI
      if (!responseText.trim() || responseText.length < 100) {
        responseText = await page.evaluate(() => {
          const containers = Array.from(
            document.querySelectorAll('model-response, message-content'),
          );
          if (containers.length === 0) return '';
          const last = containers[containers.length - 1] as HTMLElement;
          // Loại bỏ các button "Show thinking", copy, share
          const clone = last.cloneNode(true) as HTMLElement;
          clone.querySelectorAll('button, [role="button"]').forEach((el) => el.remove());
          return clone.innerText;
        });
      }

      // Debug log: lưu raw response 200 char đầu để troubleshoot khi parse fail
      if (process.env.DEBUG_GEMINI) {
        const fs = await import('node:fs');
        fs.writeFileSync(`/tmp/gemini-raw-${Date.now()}.txt`, responseText);
      }

      if (!responseText.trim()) {
        throw new ProviderError(
          'google',
          'Không lấy được response từ Gemini (selector có thể đã đổi)',
        );
      }

      return responseText;
    } catch (e) {
      if (e instanceof SessionExpiredError || e instanceof RateLimitError) throw e;
      if (e instanceof ProviderError) throw e;
      throw new ProviderError('google', `Gemini sendPrompt thất bại: ${(e as Error).message}`, e);
    }
  }

  /**
   * Bắt đầu cuộc hội thoại mới (new chat) để mỗi prompt độc lập.
   * Gemini có nút "New chat" hoặc URL `/app` (root).
   */
  async newConversation(): Promise<Page> {
    const page = await this.openChat();
    await page.goto('https://gemini.google.com/app', { waitUntil: 'domcontentloaded' });
    return page;
  }

  private async openChat(): Promise<Page> {
    const pages = this.ctx.pages();
    let page = pages.find((p) => p.url().includes('gemini.google.com'));
    if (!page) {
      page = await this.ctx.newPage();
      await page.goto('https://gemini.google.com/app', { waitUntil: 'domcontentloaded' });
    }
    return page;
  }

  private async detectRefusal(page: Page): Promise<void> {
    const refusalText = await page
      .locator('text=/(I can.t help with that|I cannot|policy|từ chối)/i')
      .first()
      .isVisible({ timeout: 1_000 })
      .catch(() => false);
    if (refusalText) {
      throw new ProviderError(
        'google',
        'Gemini từ chối nội dung. Hãy thử rephrase hoặc bỏ chi tiết nhạy cảm.'
      );
    }

    // Rate limit detection
    const rateLimit = await page
      .locator('text=/(too many requests|rate limit|please wait|quá nhiều)/i')
      .first()
      .isVisible({ timeout: 500 })
      .catch(() => false);
    if (rateLimit) {
      throw new RateLimitError('google', 60 * 1000);
    }
  }
}

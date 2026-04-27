import type { ProviderConfig } from './types.js';

export const PROVIDER_CONFIGS: Record<'google' | 'kling' | 'elevenlabs', ProviderConfig> = {
  google: {
    id: 'google',
    label: 'Google (Gemini / Nano Banana / Veo3)',
    loginUrl: 'https://accounts.google.com/signin/v2/identifier?service=accountsettings',
    probeUrl: 'https://myaccount.google.com/',
    // Đã login khi vào myaccount.google.com mà KHÔNG bị redirect về accounts.google.com/signin
    isLoggedIn: async (page) => {
      try {
        await page.goto('https://myaccount.google.com/', {
          waitUntil: 'domcontentloaded',
          timeout: 15_000,
        });
        const url = page.url();
        if (url.includes('accounts.google.com/signin')) return false;
        // Ngoài ra, phần lớn account page có heading "Welcome"
        return true;
      } catch {
        return false;
      }
    },
    // Detect login completed: URL trở về myaccount/console-google. Headful + sticker check.
    loginCompleted: async (page) => {
      const url = page.url();
      return (
        url.startsWith('https://myaccount.google.com/') ||
        url.startsWith('https://gemini.google.com/') ||
        url.startsWith('https://aistudio.google.com/')
      );
    },
  },
  kling: {
    id: 'kling',
    label: 'Kling AI',
    loginUrl: 'https://app.klingai.com/global/user-center/account-info',
    probeUrl: 'https://app.klingai.com/global/user-center/account-info',
    isLoggedIn: async (page) => {
      try {
        await page.goto('https://app.klingai.com/global/user-center/account-info', {
          waitUntil: 'domcontentloaded',
          timeout: 15_000,
        });
        // Khi chưa login, Kling redirect về login modal hoặc landing. Khi đã login,
        // user-center hiển thị thông tin tài khoản với element data-testid hoặc text "Email".
        const hasUserPanel = await page
          .locator('text=/Email|Profile|Account/i')
          .first()
          .isVisible({ timeout: 5_000 })
          .catch(() => false);
        return hasUserPanel;
      } catch {
        return false;
      }
    },
    loginCompleted: async (page) => {
      const url = page.url();
      if (!url.startsWith('https://app.klingai.com/')) return false;
      // Sau khi login, modal đăng nhập sẽ đóng. Chờ user-panel.
      const hasUserPanel = await page
        .locator('text=/Email|Profile|Account/i')
        .first()
        .isVisible({ timeout: 1_000 })
        .catch(() => false);
      return hasUserPanel;
    },
  },
  elevenlabs: {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    loginUrl: 'https://elevenlabs.io/app/sign-in',
    probeUrl: 'https://elevenlabs.io/app/home',
    isLoggedIn: async (page) => {
      try {
        await page.goto('https://elevenlabs.io/app/home', {
          waitUntil: 'domcontentloaded',
          timeout: 15_000,
        });
        const url = page.url();
        if (url.includes('/sign-in')) return false;
        return true;
      } catch {
        return false;
      }
    },
    loginCompleted: async (page) => {
      const url = page.url();
      return url.startsWith('https://elevenlabs.io/app/') && !url.includes('/sign-in');
    },
  },
};

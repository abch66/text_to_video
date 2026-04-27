import type { BrowserContext, Page } from 'playwright';

export type Provider = 'google' | 'kling' | 'elevenlabs';
export const PROVIDERS: Provider[] = ['google', 'kling', 'elevenlabs'];

export interface ProviderConfig {
  id: Provider;
  label: string;
  loginUrl: string;
  /** URL để check session còn live. */
  probeUrl: string;
  /** Selector / cookie / function check user đã login chưa. */
  isLoggedIn: (page: Page) => Promise<boolean>;
  /** Để detect khi user đã hoàn tất login flow trong cửa sổ headful. */
  loginCompleted: (page: Page) => Promise<boolean>;
}

export interface LoginStatus {
  phase: 'opening' | 'awaiting_user' | 'detecting' | 'success' | 'failed' | 'cancelled';
  message: string;
}

export type LoginStatusCallback = (s: LoginStatus) => void;

export interface SessionManager {
  /** Đường dẫn profile dir cho 1 provider. */
  getProfilePath(provider: Provider): string;

  /** True nếu profile dir đã có và session hợp lệ (probe `probeUrl`). */
  isLoggedIn(provider: Provider): Promise<boolean>;

  /**
   * Mở cửa sổ trình duyệt headful để user đăng nhập.
   * Resolve khi `loginCompleted` trả true hoặc user đóng cửa sổ.
   */
  login(provider: Provider, onStatus?: LoginStatusCallback): Promise<void>;

  /** Launch persistent context để dùng cho automation (default headless cho Gemini/ElevenLabs, headful cho Kling). */
  launchContext(provider: Provider, opts?: LaunchOptions): Promise<BrowserContext>;

  /** Xoá profile (logout). */
  logout(provider: Provider): Promise<void>;
}

export interface LaunchOptions {
  /** Mặc định false cho `kling`, true cho `google` và `elevenlabs`. */
  headless?: boolean;
  /** Override viewport. */
  viewport?: { width: number; height: number };
  /** Path đến chrome executable (nếu user muốn dùng Chrome thật thay vì Chromium). */
  executablePath?: string;
}

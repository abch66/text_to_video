import { useEffect, useState } from 'react';

type Provider = 'google' | 'kling' | 'elevenlabs';

const PROVIDER_LABEL: Record<Provider, string> = {
  google: 'Google (Gemini · Nano Banana · Veo3)',
  kling: 'Kling AI',
  elevenlabs: 'ElevenLabs',
};

interface ProviderState {
  loading: boolean;
  loggedIn: boolean | null;
  status?: string;
  error?: string;
}

export default function AuthPanel() {
  const [state, setState] = useState<Record<Provider, ProviderState>>({
    google: { loading: false, loggedIn: null },
    kling: { loading: false, loggedIn: null },
    elevenlabs: { loading: false, loggedIn: null },
  });

  const refresh = async (p: Provider) => {
    setState((s) => ({ ...s, [p]: { ...s[p], loading: true, error: undefined } }));
    try {
      const ok = await window.api.auth.isLoggedIn(p);
      setState((s) => ({ ...s, [p]: { loading: false, loggedIn: ok } }));
    } catch (e) {
      setState((s) => ({
        ...s,
        [p]: { loading: false, loggedIn: false, error: (e as Error).message },
      }));
    }
  };

  useEffect(() => {
    void refresh('google');
    void refresh('kling');
    void refresh('elevenlabs');
  }, []);

  const login = async (p: Provider) => {
    setState((s) => ({
      ...s,
      [p]: { ...s[p], loading: true, error: undefined, status: 'Đang mở…' },
    }));
    const off = window.api.auth.onLoginStatus(p, (status) => {
      setState((s) => ({ ...s, [p]: { ...s[p], status: status.message } }));
    });
    try {
      await window.api.auth.login(p);
      await refresh(p);
    } catch (e) {
      setState((s) => ({
        ...s,
        [p]: { loading: false, loggedIn: false, error: (e as Error).message },
      }));
    } finally {
      off();
    }
  };

  const logout = async (p: Provider) => {
    setState((s) => ({ ...s, [p]: { ...s[p], loading: true } }));
    await window.api.auth.logout(p);
    await refresh(p);
  };

  return (
    <section>
      <h2 className="text-lg font-semibold mb-3">Đăng nhập tài khoản</h2>
      <p className="text-sm text-slate-400 mb-4">
        App cần 3 tài khoản (1 Google dùng cho cả Gemini, Nano Banana, Veo3). Đăng nhập 1 lần,
        cookie lưu mã hoá trên máy bạn.
      </p>

      <div className="space-y-2">
        {(Object.keys(PROVIDER_LABEL) as Provider[]).map((p) => {
          const s = state[p];
          return (
            <div
              key={p}
              className="flex items-center justify-between gap-4 rounded border border-slate-800 px-4 py-3"
            >
              <div className="flex-1 min-w-0">
                <div className="font-medium">{PROVIDER_LABEL[p]}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {s.loading
                    ? s.status ?? 'Đang xử lý…'
                    : s.loggedIn === null
                      ? 'Đang kiểm tra…'
                      : s.loggedIn
                        ? 'Đã đăng nhập'
                        : 'Chưa đăng nhập'}
                  {s.error ? <span className="text-red-400 ml-2">· {s.error}</span> : null}
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <span
                  className={`inline-block w-2.5 h-2.5 rounded-full ${
                    s.loggedIn === true
                      ? 'bg-emerald-500'
                      : s.loggedIn === false
                        ? 'bg-slate-600'
                        : 'bg-amber-500'
                  }`}
                />
                {s.loggedIn === true ? (
                  <button
                    onClick={() => logout(p)}
                    disabled={s.loading}
                    className="text-xs px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50"
                  >
                    Đăng xuất
                  </button>
                ) : (
                  <button
                    onClick={() => login(p)}
                    disabled={s.loading}
                    className="text-xs px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50"
                  >
                    Đăng nhập
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-500 mt-3">
        ⚠️ Việc tự động hoá trình duyệt có thể vi phạm điều khoản dịch vụ của các nhà cung cấp.
        Tài khoản có thể bị tạm khoá. Sử dụng dưới rủi ro của bạn.
      </p>
    </section>
  );
}

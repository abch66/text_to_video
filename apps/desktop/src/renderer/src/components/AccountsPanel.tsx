import { useEffect, useState } from 'react';
import type {
  AccountEntity,
  AccountProvider,
  AccountSummary,
  AccountUsageEntry,
  AccountStatus,
} from '@textvideo/memory';

const PROVIDER_LABEL: Record<AccountProvider, string> = {
  kling: 'Kling AI (video)',
  veo3: 'Veo 3 (Google · video + audio)',
  google: 'Google (Gemini · Banana)',
  elevenlabs: 'ElevenLabs (TTS)',
};

const STATUS_LABEL: Record<AccountStatus, string> = {
  active: 'Đang dùng',
  cooldown: 'Cooldown',
  disabled: 'Tắt',
  banned: 'Bị khoá',
  expired: 'Hết hạn',
};

const STATUS_COLOR: Record<AccountStatus, string> = {
  active: 'bg-emerald-500',
  cooldown: 'bg-amber-500',
  disabled: 'bg-slate-600',
  banned: 'bg-rose-500',
  expired: 'bg-rose-500',
};

interface CreateForm {
  provider: AccountProvider;
  email: string;
  label: string;
  creditBalance: number;
  monthlyCredits: number;
}

const PROVIDER_DEFAULT_CREDITS: Record<AccountProvider, { balance: number; monthly: number }> = {
  kling: { balance: 1000, monthly: 0 },
  veo3: { balance: 0, monthly: 100 },
  google: { balance: 0, monthly: 0 },
  elevenlabs: { balance: 0, monthly: 10000 },
};

export default function AccountsPanel() {
  const [items, setItems] = useState<AccountEntity[]>([]);
  const [summaries, setSummaries] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CreateForm>({
    provider: 'kling',
    email: '',
    label: '',
    creditBalance: PROVIDER_DEFAULT_CREDITS.kling.balance,
    monthlyCredits: PROVIDER_DEFAULT_CREDITS.kling.monthly,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [usage, setUsage] = useState<AccountUsageEntry[]>([]);
  const [creditEdit, setCreditEdit] = useState<string>('');

  const refresh = async () => {
    setLoading(true);
    try {
      const [list, sum] = await Promise.all([
        window.api.accounts.list(),
        window.api.accounts.summarize(),
      ]);
      setItems(list);
      setSummaries(sum);
      if (selectedId && !list.some((a) => a.id === selectedId)) {
        setSelectedId(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setUsage([]);
      setCreditEdit('');
      return;
    }
    void (async () => {
      const list = await window.api.accounts.listUsage(selectedId, { limit: 30 });
      setUsage(list);
      const acc = items.find((a) => a.id === selectedId);
      if (acc) setCreditEdit(String(acc.creditBalance));
    })();
  }, [selectedId, items]);

  const updateForm = (patch: Partial<CreateForm>) => {
    setForm((f) => {
      const next = { ...f, ...patch };
      if (patch.provider) {
        const def = PROVIDER_DEFAULT_CREDITS[patch.provider];
        next.creditBalance = def.balance;
        next.monthlyCredits = def.monthly;
      }
      return next;
    });
  };

  const onCreate = async () => {
    setError(null);
    try {
      await window.api.accounts.create({
        provider: form.provider,
        email: form.email.trim() || undefined,
        label: form.label.trim() || undefined,
        creditBalance: form.creditBalance,
        monthlyCredits: form.monthlyCredits,
      });
      setCreating(false);
      setForm({
        provider: form.provider,
        email: '',
        label: '',
        creditBalance: PROVIDER_DEFAULT_CREDITS[form.provider].balance,
        monthlyCredits: PROVIDER_DEFAULT_CREDITS[form.provider].monthly,
      });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onDelete = async (id: string) => {
    if (!confirm('Xoá tài khoản này? Lịch sử sử dụng cũng sẽ bị xoá.')) return;
    await window.api.accounts.delete(id);
    if (selectedId === id) setSelectedId(null);
    await refresh();
  };

  const onToggleStatus = async (acc: AccountEntity) => {
    const next: AccountStatus = acc.status === 'active' ? 'disabled' : 'active';
    await window.api.accounts.setStatus(acc.id, next);
    await refresh();
  };

  const onSyncCredits = async (acc: AccountEntity) => {
    const next = Number(creditEdit);
    if (!Number.isFinite(next) || next < 0) {
      setError('Credit phải là số ≥ 0');
      return;
    }
    await window.api.accounts.syncCredits(acc.id, Math.floor(next));
    await refresh();
  };

  const selected = items.find((a) => a.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Tài khoản & Pool</h2>
          <p className="text-xs text-slate-500 mt-1">
            Quản lý tài khoản Kling / Veo3 dùng để sinh video. Pool tự pick tài khoản theo
            round-robin + cooldown khi pipeline chạy.
          </p>
        </div>
        <button
          onClick={() => setCreating((c) => !c)}
          className="rounded-md bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-sm"
        >
          {creating ? 'Huỷ' : '+ Thêm tài khoản'}
        </button>
      </header>

      {/* Provider summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(['kling', 'veo3', 'google', 'elevenlabs'] as AccountProvider[]).map((p) => {
          const s = summaries.find((x) => x.provider === p);
          return (
            <div
              key={p}
              className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-sm"
            >
              <div className="text-xs text-slate-500 uppercase">{p}</div>
              <div className="mt-1 font-medium">{PROVIDER_LABEL[p]}</div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums">
                  {s?.totalCredits ?? 0}
                </span>
                <span className="text-xs text-slate-500">credit khả dụng</span>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {s ? `${s.active}/${s.total} active` : 'Chưa có tài khoản'}
                {s && s.cooldown > 0 ? ` · ${s.cooldown} cooldown` : null}
              </div>
            </div>
          );
        })}
      </div>

      {error && <div className="text-sm text-rose-400">Lỗi: {error}</div>}

      {creating && (
        <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">
              Provider
              <select
                value={form.provider}
                onChange={(e) => updateForm({ provider: e.target.value as AccountProvider })}
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              >
                <option value="kling">Kling AI</option>
                <option value="veo3">Veo 3</option>
                <option value="google">Google (Gemini · Banana)</option>
                <option value="elevenlabs">ElevenLabs</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Nhãn (tuỳ chọn)
              <input
                value={form.label}
                onChange={(e) => updateForm({ label: e.target.value })}
                placeholder="vd: Kling A · 1000cr"
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-slate-400 col-span-2">
              Email (tuỳ chọn — ghi để dễ phân biệt)
              <input
                value={form.email}
                onChange={(e) => updateForm({ email: e.target.value })}
                placeholder="vd: kling.acc1@example.com"
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-slate-400">
              Credit balance ban đầu
              <input
                type="number"
                min={0}
                value={form.creditBalance}
                onChange={(e) => updateForm({ creditBalance: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs text-slate-400">
              Credit / tháng (Veo3, ElevenLabs, ...)
              <input
                type="number"
                min={0}
                value={form.monthlyCredits}
                onChange={(e) => updateForm({ monthlyCredits: Number(e.target.value) || 0 })}
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          <button
            onClick={onCreate}
            className="rounded-md bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-sm"
          >
            Tạo tài khoản
          </button>
        </div>
      )}

      {/* Account list + detail */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-6">
        <div>
          <h3 className="text-sm font-medium mb-2 text-slate-300">
            Danh sách ({items.length})
          </h3>
          {loading ? (
            <div className="text-sm text-slate-400">Đang tải...</div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
              Chưa có tài khoản nào. Bấm "+ Thêm tài khoản" để bắt đầu.
            </div>
          ) : (
            <ul className="space-y-2">
              {items.map((a) => (
                <li
                  key={a.id}
                  onClick={() => setSelectedId(a.id)}
                  className={`rounded-lg border p-3 cursor-pointer transition text-sm ${
                    selectedId === a.id
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block w-2 h-2 rounded-full ${STATUS_COLOR[a.status]}`}
                      title={STATUS_LABEL[a.status]}
                    />
                    <span className="font-medium truncate">
                      {a.label || a.email || a.id}
                    </span>
                    <span className="text-xs text-slate-500 uppercase ml-auto">
                      {a.provider}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1 flex gap-3">
                    <span>{a.creditBalance} credit</span>
                    {a.monthlyCredits > 0 && (
                      <span>
                        {a.monthlyCreditsUsed}/{a.monthlyCredits} tháng
                      </span>
                    )}
                    <span>· dùng {a.totalUsed} lần</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-sm font-medium mb-2 text-slate-300">Chi tiết</h3>
          {!selected ? (
            <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-500">
              Chọn một tài khoản để xem chi tiết.
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-4 space-y-4 text-sm">
              <div>
                <div className="text-xs text-slate-500 uppercase">{selected.provider}</div>
                <div className="font-medium mt-0.5">
                  {selected.label || selected.email || selected.id}
                </div>
                {selected.email && selected.label ? (
                  <div className="text-xs text-slate-400 mt-0.5">{selected.email}</div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Trạng thái</span>
                  <div className="mt-0.5">
                    <span
                      className={`inline-block w-2 h-2 rounded-full mr-1.5 ${STATUS_COLOR[selected.status]}`}
                    />
                    {STATUS_LABEL[selected.status]}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Tổng đã dùng</span>
                  <div className="mt-0.5 tabular-nums">{selected.totalUsed} lần</div>
                </div>
                <div>
                  <span className="text-slate-500">Credit còn</span>
                  <div className="mt-0.5 tabular-nums">{selected.creditBalance}</div>
                </div>
                <div>
                  <span className="text-slate-500">Tháng này</span>
                  <div className="mt-0.5 tabular-nums">
                    {selected.monthlyCreditsUsed}
                    {selected.monthlyCredits > 0 ? ` / ${selected.monthlyCredits}` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Lần cuối dùng</span>
                  <div className="mt-0.5">
                    {selected.lastUsedAt ? formatDate(selected.lastUsedAt) : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Sync gần nhất</span>
                  <div className="mt-0.5">
                    {selected.lastBalanceCheckAt
                      ? formatDate(selected.lastBalanceCheckAt)
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="flex items-end gap-2">
                <label className="text-xs text-slate-400 flex-1">
                  Cập nhật credit balance
                  <input
                    type="number"
                    min={0}
                    value={creditEdit}
                    onChange={(e) => setCreditEdit(e.target.value)}
                    className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
                  />
                </label>
                <button
                  onClick={() => onSyncCredits(selected)}
                  className="rounded-md bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs"
                >
                  Đồng bộ
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => onToggleStatus(selected)}
                  className="rounded-md bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs"
                >
                  {selected.status === 'active' ? 'Tắt tài khoản' : 'Bật tài khoản'}
                </button>
                <button
                  onClick={() => onDelete(selected.id)}
                  className="rounded-md bg-rose-700 hover:bg-rose-600 px-3 py-1.5 text-xs ml-auto"
                >
                  Xoá
                </button>
              </div>

              {usage.length > 0 && (
                <div>
                  <h4 className="text-xs font-medium text-slate-400 mb-1">
                    Lịch sử ({usage.length})
                  </h4>
                  <ul className="space-y-1 max-h-48 overflow-y-auto text-xs">
                    {usage.map((u) => (
                      <li
                        key={u.id}
                        className="flex items-center justify-between gap-2 border-b border-slate-800/60 py-1"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                              u.success ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          <span className="text-slate-400 shrink-0">
                            {formatDate(u.usedAt)}
                          </span>
                          <span className="truncate">{u.operation}</span>
                        </div>
                        <span className="tabular-nums text-slate-300 shrink-0">
                          {u.cost} cr
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Giới hạn 10 tài khoản / provider. Pool tự pick least-recently-used có credit ≥ 1 và
        cooldown đã hết. Chưa tự đồng bộ credit từ provider — nhập tay khi cần.
      </p>
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

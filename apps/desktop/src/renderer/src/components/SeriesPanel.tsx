import { useEffect, useState } from 'react';

interface SeriesRecord {
  id: string;
  name: string;
  description: string | null;
  visualMode: string;
  style: string;
  defaultVideoProvider: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface Props {
  selectedSeriesId: string | null;
  onSelectSeries: (id: string | null) => void;
}

export default function SeriesPanel({ selectedSeriesId, onSelectSeries }: Props) {
  const [items, setItems] = useState<SeriesRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newVisualMode, setNewVisualMode] = useState<'live_action' | '3d' | '2d'>('2d');
  const [newProvider, setNewProvider] = useState('kling-1.5-std');
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const list = (await window.api.series.list()) as SeriesRecord[];
      setItems(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const onCreate = async () => {
    if (!newName.trim()) return;
    try {
      const created = (await window.api.series.create({
        name: newName.trim(),
        visualMode: newVisualMode,
        defaultVideoProvider: newProvider,
      })) as SeriesRecord;
      setNewName('');
      setCreating(false);
      await refresh();
      onSelectSeries(created.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onDelete = async (id: string) => {
    if (!confirm('Xoá truyện này? Hành động không thể hoàn tác.')) return;
    await window.api.series.delete(id);
    if (selectedSeriesId === id) onSelectSeries(null);
    await refresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Truyện ({items.length})</h2>
        <button
          onClick={() => setCreating((c) => !c)}
          className="rounded-md bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-sm"
        >
          {creating ? 'Huỷ' : '+ Thêm truyện'}
        </button>
      </div>

      {creating && (
        <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-4 space-y-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên truyện (vd: Đường Bá Chủ)"
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">
              Phong cách
              <select
                value={newVisualMode}
                onChange={(e) => setNewVisualMode(e.target.value as 'live_action' | '3d' | '2d')}
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              >
                <option value="2d">2D Anime</option>
                <option value="3d">3D Realistic</option>
                <option value="live_action">Live-action</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Provider mặc định
              <select
                value={newProvider}
                onChange={(e) => setNewProvider(e.target.value)}
                className="mt-1 w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              >
                <option value="kling-1.5-std">Kling 1.5 Std</option>
                <option value="kling-2.0-master">Kling 2.0 Master</option>
                <option value="veo3">Veo 3 (audio bundled)</option>
              </select>
            </label>
          </div>
          <button
            onClick={onCreate}
            disabled={!newName.trim()}
            className="rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 px-3 py-1.5 text-sm"
          >
            Tạo
          </button>
        </div>
      )}

      {error && <div className="text-sm text-rose-400">Lỗi: {error}</div>}

      {loading ? (
        <div className="text-sm text-slate-400">Đang tải...</div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
          Chưa có truyện nào. Bấm "+ Thêm truyện" để bắt đầu.
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => (
            <li
              key={s.id}
              onClick={() => onSelectSeries(s.id)}
              className={`rounded-lg border p-3 cursor-pointer transition ${
                selectedSeriesId === s.id
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : 'border-slate-700 hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-slate-500">
                    {s.visualMode} · {s.defaultVideoProvider} · {s.status}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(s.id);
                  }}
                  className="text-xs text-slate-500 hover:text-rose-400"
                >
                  Xoá
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

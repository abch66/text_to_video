import { useEffect, useState } from 'react';

interface SettingEntity {
  id: string;
  seriesId: string;
  parentSettingId: string | null;
  name: string;
  description: string;
  category: string | null;
  atmosphere: string | null;
}

interface SettingTreeNode extends SettingEntity {
  children: SettingTreeNode[];
}

interface SettingReference {
  id: string;
  settingId: string;
  angle: string;
  variant: string | null;
  imagePath: string | null;
  status: string;
}

interface Props {
  seriesId: string;
}

export default function BackgroundsPanel({ seriesId }: Props) {
  const [tree, setTree] = useState<SettingTreeNode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refs, setRefs] = useState<SettingReference[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newParent, setNewParent] = useState<string>('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [rendering, setRendering] = useState<Set<string>>(new Set());
  const [renderingAll, setRenderingAll] = useState(false);

  const refresh = async () => {
    const t = (await window.api.settings.tree(seriesId)) as SettingTreeNode[];
    setTree(t);
  };

  useEffect(() => {
    refresh();
    setSelectedId(null);
    setRefs([]);
  }, [seriesId]);

  useEffect(() => {
    if (!selectedId) {
      setRefs([]);
      setThumbs({});
      return;
    }
    (async () => {
      const r = (await window.api.settings.listReferences(selectedId)) as SettingReference[];
      setRefs(r);
      await loadThumbs(r);
    })();
  }, [selectedId]);

  const loadThumbs = async (rs: SettingReference[]) => {
    const next: Record<string, string> = {};
    await Promise.all(
      rs
        .filter((r) => r.imagePath && r.status === 'ready')
        .map(async (r) => {
          try {
            const url = await window.api.keyframes.readImageDataUrl(r.imagePath as string);
            next[r.id] = url;
          } catch {
            // file may have been deleted; skip
          }
        }),
    );
    setThumbs(next);
  };

  const onCreate = async () => {
    if (!newName.trim()) return;
    const created = await window.api.settings.create({
      seriesId,
      name: newName.trim(),
      description: newDesc,
      parentSettingId: newParent || null,
    });
    setNewName('');
    setNewDesc('');
    setNewParent('');
    setCreating(false);
    await refresh();
    setSelectedId((created as SettingEntity).id);
  };

  const onEnsureAngles = async () => {
    if (!selectedId) return;
    const r = (await window.api.settings.ensureDefaultAngles(selectedId)) as SettingReference[];
    setRefs(r);
  };

  const onRenderRef = async (refId: string) => {
    setRendering((s) => new Set(s).add(refId));
    try {
      await window.api.keyframes.renderSettingAngle(refId, { mode: 'stub' });
      if (!selectedId) return;
      const fresh = (await window.api.settings.listReferences(selectedId)) as SettingReference[];
      setRefs(fresh);
      await loadThumbs(fresh);
    } finally {
      setRendering((s) => {
        const n = new Set(s);
        n.delete(refId);
        return n;
      });
    }
  };

  const onRenderAll = async () => {
    if (!selectedId) return;
    setRenderingAll(true);
    try {
      await window.api.keyframes.renderSettingAllAngles(selectedId, { mode: 'stub' });
      const fresh = (await window.api.settings.listReferences(selectedId)) as SettingReference[];
      setRefs(fresh);
      await loadThumbs(fresh);
    } finally {
      setRenderingAll(false);
    }
  };

  const onDelete = async () => {
    if (!selectedId) return;
    if (!confirm('Xoá bối cảnh này và mọi bối cảnh con bên trong?')) return;
    await window.api.settings.delete(selectedId);
    setSelectedId(null);
    await refresh();
  };

  const flattenForParentSelect = (nodes: SettingTreeNode[], depth = 0): { id: string; label: string }[] => {
    const out: { id: string; label: string }[] = [];
    for (const n of nodes) {
      out.push({ id: n.id, label: '— '.repeat(depth) + n.name });
      out.push(...flattenForParentSelect(n.children, depth + 1));
    }
    return out;
  };

  const findById = (nodes: SettingTreeNode[], id: string): SettingTreeNode | null => {
    for (const n of nodes) {
      if (n.id === id) return n;
      const c = findById(n.children, id);
      if (c) return c;
    }
    return null;
  };

  const selected = selectedId ? findById(tree, selectedId) : null;

  const renderNode = (n: SettingTreeNode, depth: number) => (
    <div key={n.id}>
      <div
        onClick={() => setSelectedId(n.id)}
        style={{ paddingLeft: `${depth * 16 + 12}px` }}
        className={`py-1.5 pr-3 text-sm cursor-pointer border-l-2 ${
          selectedId === n.id
            ? 'border-indigo-500 bg-indigo-500/10 text-indigo-200'
            : 'border-transparent hover:bg-slate-900/50 text-slate-300'
        }`}
      >
        {n.name}
        {n.category && <span className="text-xs text-slate-500 ml-2">{n.category}</span>}
      </div>
      {n.children.map((c) => renderNode(c, depth + 1))}
    </div>
  );

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Left: tree */}
      <div className="col-span-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-md font-semibold">Bối cảnh</h3>
          <button
            onClick={() => setCreating((c) => !c)}
            className="text-xs rounded-md bg-indigo-600 hover:bg-indigo-500 px-2 py-1"
          >
            {creating ? 'Huỷ' : '+ Thêm'}
          </button>
        </div>

        {creating && (
          <div className="rounded-lg border border-slate-700 bg-slate-900/50 p-3 space-y-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên (vd: Lạc gia phủ)"
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              autoFocus
            />
            <textarea
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mô tả ngắn..."
              rows={2}
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
            />
            <select
              value={newParent}
              onChange={(e) => setNewParent(e.target.value)}
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
            >
              <option value="">— Cấp gốc (no parent) —</option>
              {flattenForParentSelect(tree).map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              onClick={onCreate}
              disabled={!newName.trim()}
              className="rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 px-3 py-1.5 text-sm w-full"
            >
              Tạo
            </button>
          </div>
        )}

        <div className="rounded-lg border border-slate-700 bg-slate-900/30 py-2">
          {tree.length === 0 ? (
            <div className="px-3 py-4 text-sm text-slate-500 text-center">Chưa có bối cảnh nào.</div>
          ) : (
            tree.map((n) => renderNode(n, 0))
          )}
        </div>
      </div>

      {/* Right: detail */}
      <div className="col-span-7">
        {!selected ? (
          <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
            Chọn một bối cảnh để xem chi tiết.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold">{selected.name}</h3>
                {selected.category && (
                  <div className="text-xs text-slate-500">{selected.category}</div>
                )}
                {selected.description && (
                  <p className="text-sm text-slate-400 mt-1">{selected.description}</p>
                )}
              </div>
              <button
                onClick={onDelete}
                className="text-xs text-slate-500 hover:text-rose-400"
              >
                Xoá
              </button>
            </div>

            <section>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-semibold text-slate-300">
                  Reference angles ({refs.length})
                </h4>
                <div className="flex gap-2">
                  <button
                    onClick={onEnsureAngles}
                    className="text-xs rounded-md bg-slate-700 hover:bg-slate-600 px-2 py-1"
                  >
                    Sinh 5 góc mặc định
                  </button>
                  <button
                    onClick={onRenderAll}
                    disabled={refs.length === 0 || renderingAll}
                    className="text-xs rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-500 px-2 py-1"
                  >
                    {renderingAll ? 'Đang sinh ảnh…' : 'Sinh ảnh tham chiếu'}
                  </button>
                </div>
              </div>
              {refs.length === 0 ? (
                <div className="text-xs text-slate-500">
                  Chưa có reference. Bấm "Sinh 5 góc mặc định" để tạo placeholder cho wide / gate / main_hall / courtyard / night, sau đó "Sinh ảnh tham chiếu" để Banana sinh PNG.
                </div>
              ) : (
                <ul className="grid grid-cols-2 gap-3">
                  {refs.map((r) => {
                    const isRendering = rendering.has(r.id) || (renderingAll && r.status !== 'ready');
                    return (
                      <li
                        key={r.id}
                        className="rounded-md border border-slate-700 bg-slate-900/50 p-3 text-xs space-y-2"
                      >
                        <div className="flex justify-between items-start">
                          <span className="font-medium text-sm">
                            {r.angle}
                            {r.variant && <span className="text-slate-500"> · {r.variant}</span>}
                          </span>
                          <span
                            className={
                              r.status === 'ready'
                                ? 'text-emerald-400'
                                : r.status === 'failed'
                                ? 'text-rose-400'
                                : r.status === 'generating'
                                ? 'text-amber-400'
                                : 'text-slate-500'
                            }
                          >
                            {r.status}
                          </span>
                        </div>

                        <div className="aspect-video w-full rounded border border-slate-800 bg-slate-950/60 overflow-hidden flex items-center justify-center">
                          {thumbs[r.id] ? (
                            <img
                              src={thumbs[r.id]}
                              alt={`${r.angle}${r.variant ? ' · ' + r.variant : ''}`}
                              className="w-full h-full object-cover"
                            />
                          ) : isRendering ? (
                            <span className="text-amber-400">đang sinh…</span>
                          ) : (
                            <span className="text-slate-600 italic">chưa có ảnh</span>
                          )}
                        </div>

                        <button
                          onClick={() => onRenderRef(r.id)}
                          disabled={isRendering || renderingAll}
                          className="w-full text-xs rounded-md bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 px-2 py-1"
                        >
                          {isRendering ? 'Đang sinh…' : r.imagePath ? 'Sinh lại' : 'Sinh ảnh'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

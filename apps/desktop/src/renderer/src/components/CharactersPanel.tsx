import { useEffect, useState } from 'react';

interface CharacterEntity {
  id: string;
  seriesId: string;
  name: string;
  aliases: string[];
  role: string;
  activeVersion: number;
  firstSeenChapter: number | null;
  lastSeenChapter: number | null;
  isLocked: boolean;
  notes: string | null;
}

interface CharacterVersion {
  id: string;
  characterId: string;
  versionNumber: number;
  chapterStart: number;
  chapterEnd: number | null;
  appearance: {
    age?: number | string;
    gender?: string;
    build?: string;
    hair?: string;
    eyes?: string;
    distinctive?: string[];
    outfit?: string;
  };
  cultivationLevel: string | null;
  status: string;
}

interface CharacterMemory {
  id: string;
  fact: string;
  chapterSeen: number;
  importance: number;
}

interface Props {
  seriesId: string;
}

export default function CharactersPanel({ seriesId }: Props) {
  const [chars, setChars] = useState<CharacterEntity[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<CharacterVersion[]>([]);
  const [memories, setMemories] = useState<CharacterMemory[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'protagonist' | 'antagonist' | 'supporting' | 'minor' | 'background'>('supporting');

  const refresh = async () => {
    const list = (await window.api.characters.list(seriesId)) as CharacterEntity[];
    setChars(list);
    if (selectedId && !list.find((c) => c.id === selectedId)) setSelectedId(null);
  };

  useEffect(() => {
    refresh();
    setSelectedId(null);
    setVersions([]);
    setMemories([]);
  }, [seriesId]);

  useEffect(() => {
    if (!selectedId) {
      setVersions([]);
      setMemories([]);
      return;
    }
    (async () => {
      const v = (await window.api.characters.listVersions(selectedId)) as CharacterVersion[];
      setVersions(v);
      const m = (await window.api.characters.getTopMemories(selectedId, Number.MAX_SAFE_INTEGER, 20)) as CharacterMemory[];
      setMemories(m);
    })();
  }, [selectedId]);

  const onCreate = async () => {
    if (!newName.trim()) return;
    const c = (await window.api.characters.create({
      seriesId,
      name: newName.trim(),
      aliases: [],
      role: newRole,
    })) as CharacterEntity;
    setNewName('');
    setCreating(false);
    await refresh();
    setSelectedId(c.id);
  };

  const selected = chars.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Left: list */}
      <div className="col-span-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-md font-semibold">Nhân vật ({chars.length})</h3>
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
              placeholder="Tên (vd: Lạc Nam)"
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
              autoFocus
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as typeof newRole)}
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm"
            >
              <option value="protagonist">Protagonist</option>
              <option value="antagonist">Antagonist</option>
              <option value="supporting">Supporting</option>
              <option value="minor">Minor</option>
              <option value="background">Background</option>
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

        <ul className="space-y-1">
          {chars.map((c) => (
            <li
              key={c.id}
              onClick={() => setSelectedId(c.id)}
              className={`rounded-md border px-3 py-2 text-sm cursor-pointer ${
                selectedId === c.id
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : 'border-slate-700 hover:border-slate-500'
              }`}
            >
              <div className="flex justify-between">
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-slate-500">{c.role}</span>
              </div>
              {c.aliases.length > 0 && (
                <div className="text-xs text-slate-500">aka: {c.aliases.join(', ')}</div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Right: detail */}
      <div className="col-span-7">
        {!selected ? (
          <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
            Chọn một nhân vật để xem chi tiết.
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-lg font-semibold">{selected.name}</h3>
                <span className="text-xs text-slate-500">{selected.role}</span>
                {selected.isLocked && <span className="text-xs text-amber-400">🔒 đã khoá</span>}
              </div>
              {selected.notes && <p className="text-sm text-slate-400 mt-1">{selected.notes}</p>}
              {selected.aliases.length > 0 && (
                <p className="text-xs text-slate-500 mt-1">Aliases: {selected.aliases.join(', ')}</p>
              )}
            </div>

            <section>
              <h4 className="text-sm font-semibold text-slate-300 mb-2">
                Phiên bản ngoại hình ({versions.length})
              </h4>
              {versions.length === 0 ? (
                <div className="text-xs text-slate-500">Chưa có phiên bản nào.</div>
              ) : (
                <ul className="space-y-2">
                  {versions.map((v) => (
                    <li key={v.id} className="rounded-md border border-slate-700 bg-slate-900/50 p-3 text-xs">
                      <div className="flex justify-between mb-1">
                        <span className="font-medium text-sm">
                          v{v.versionNumber} (ch {v.chapterStart}
                          {v.chapterEnd !== null ? `–${v.chapterEnd}` : '–'})
                        </span>
                        <span className="text-slate-500">{v.status}</span>
                      </div>
                      <div className="text-slate-400 space-y-0.5">
                        {v.appearance.age !== undefined && <div>Tuổi: {v.appearance.age}</div>}
                        {v.appearance.build && <div>Vóc dáng: {v.appearance.build}</div>}
                        {v.appearance.hair && <div>Tóc: {v.appearance.hair}</div>}
                        {v.appearance.eyes && <div>Mắt: {v.appearance.eyes}</div>}
                        {v.appearance.distinctive && v.appearance.distinctive.length > 0 && (
                          <div>Đặc điểm: {v.appearance.distinctive.join(', ')}</div>
                        )}
                        {v.appearance.outfit && <div>Trang phục: {v.appearance.outfit}</div>}
                        {v.cultivationLevel && <div>Cảnh giới: {v.cultivationLevel}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h4 className="text-sm font-semibold text-slate-300 mb-2">
                Ký ức quan trọng ({memories.length})
              </h4>
              {memories.length === 0 ? (
                <div className="text-xs text-slate-500">Chưa có ký ức nào.</div>
              ) : (
                <ul className="space-y-1">
                  {memories.map((m) => (
                    <li key={m.id} className="text-xs rounded-md border border-slate-700 bg-slate-900/50 px-3 py-2">
                      <span className="text-slate-500 mr-2">ch {m.chapterSeen}</span>
                      <span className="text-amber-400 mr-2">★{m.importance}</span>
                      <span>{m.fact}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { VisualMode } from '@textvideo/core';
import type {
  ChapterEntity,
  OrchestratorResult,
  CharacterResolution,
  SettingResolution,
  SceneEntity,
} from '@textvideo/memory';

interface Props {
  seriesId: string;
  sourceText: string;
  onSourceTextChange: (s: string) => void;
  visualMode: VisualMode;
  styleId: string;
}

export default function AnalyzePanel({
  seriesId,
  sourceText,
  onSourceTextChange,
  visualMode,
  styleId,
}: Props) {
  const [chapters, setChapters] = useState<ChapterEntity[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [orchestration, setOrchestration] = useState<OrchestratorResult | null>(null);
  const [chapter, setChapter] = useState<ChapterEntity | null>(null);
  const [scenes, setScenes] = useState<SceneEntity[]>([]);
  const [chapterTitle, setChapterTitle] = useState<string>('');
  const [chapterNumber, setChapterNumber] = useState<number | ''>('');

  const refreshChapters = async () => {
    try {
      const list = await window.api.chapters.list(seriesId);
      setChapters(list);
      const next = (list[list.length - 1]?.chapterNumber ?? 0) + 1;
      setChapterNumber(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void refreshChapters();
    setOrchestration(null);
    setChapter(null);
    setScenes([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId]);

  const run = async () => {
    if (!sourceText.trim()) {
      setError('Hãy paste truyện vào ô bên dưới trước.');
      return;
    }
    if (sourceText.length < 200) {
      setError('Truyện quá ngắn — cần ≥ 200 ký tự.');
      return;
    }
    setRunning(true);
    setError(null);
    setOrchestration(null);
    setChapter(null);
    setScenes([]);
    setProgress('Đang khởi động trình duyệt Gemini…');

    const off = window.api.analyzer.onProgress((p) => setProgress(p.message));
    try {
      const res = await window.api.chapters.analyze({
        seriesId,
        chapterNumber: chapterNumber === '' ? undefined : chapterNumber,
        title: chapterTitle.trim() || undefined,
        rawText: sourceText,
        visualMode,
        styleId,
      });
      setChapter(res.chapter);
      setOrchestration(res.orchestration);
      const chScenes = await window.api.chapters.scenes(res.chapter.id);
      setScenes(chScenes);
      setProgress(`Hoàn tất chương ${res.chapter.chapterNumber}.`);
      await refreshChapters();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      off();
      setRunning(false);
    }
  };

  const openChapter = async (id: string) => {
    setError(null);
    const ch = await window.api.chapters.get(id);
    if (!ch) return;
    setChapter(ch);
    onSourceTextChange(ch.rawText);
    const chScenes = await window.api.chapters.scenes(ch.id);
    setScenes(chScenes);
    setOrchestration(null);
  };

  const deleteChapter = async (id: string) => {
    if (!confirm('Xoá chương này (kèm tất cả scenes)?')) return;
    await window.api.chapters.delete(id);
    if (chapter?.id === id) {
      setChapter(null);
      setOrchestration(null);
      setScenes([]);
    }
    await refreshChapters();
  };

  return (
    <section className="space-y-6">
      <ChapterListHeader
        chapters={chapters}
        activeChapterId={chapter?.id ?? null}
        onOpen={openChapter}
        onDelete={deleteChapter}
      />

      <ChapterFormCard
        chapterNumber={chapterNumber}
        chapterTitle={chapterTitle}
        sourceText={sourceText}
        running={running}
        progress={progress}
        error={error}
        onChangeChapterNumber={setChapterNumber}
        onChangeChapterTitle={setChapterTitle}
        onChangeSourceText={onSourceTextChange}
        onRun={run}
      />

      {orchestration ? (
        <OrchestrationSummary
          orchestration={orchestration}
          chapter={chapter}
          scenes={scenes}
        />
      ) : chapter && scenes.length > 0 ? (
        <ChapterScenesView chapter={chapter} scenes={scenes} />
      ) : null}
    </section>
  );
}

function ChapterListHeader({
  chapters,
  activeChapterId,
  onOpen,
  onDelete,
}: {
  chapters: ChapterEntity[];
  activeChapterId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (chapters.length === 0) return null;
  return (
    <section>
      <h2 className="text-sm font-semibold text-slate-300 mb-2">
        Chương đã phân tích ({chapters.length})
      </h2>
      <div className="flex flex-wrap gap-2">
        {chapters.map((c) => (
          <div
            key={c.id}
            className={`rounded border text-xs flex items-center ${
              activeChapterId === c.id
                ? 'border-indigo-500 bg-indigo-500/10'
                : 'border-slate-700 bg-slate-900/40'
            }`}
          >
            <button
              onClick={() => onOpen(c.id)}
              className="px-3 py-1.5 hover:text-indigo-300"
              title={c.title}
            >
              <span className="text-slate-400">#{c.chapterNumber}</span>{' '}
              <span className="text-slate-200">{c.title}</span>
              <span className="text-slate-500 ml-2">[{c.status}]</span>
            </button>
            <button
              onClick={() => onDelete(c.id)}
              className="px-2 py-1.5 text-slate-500 hover:text-red-400"
              title="Xoá chương"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function ChapterFormCard({
  chapterNumber,
  chapterTitle,
  sourceText,
  running,
  progress,
  error,
  onChangeChapterNumber,
  onChangeChapterTitle,
  onChangeSourceText,
  onRun,
}: {
  chapterNumber: number | '';
  chapterTitle: string;
  sourceText: string;
  running: boolean;
  progress: string;
  error: string | null;
  onChangeChapterNumber: (n: number | '') => void;
  onChangeChapterTitle: (s: string) => void;
  onChangeSourceText: (s: string) => void;
  onRun: () => void;
}) {
  return (
    <section className="space-y-3">
      <div className="grid grid-cols-12 gap-3 items-end">
        <div className="col-span-2">
          <label className="block text-xs font-medium text-slate-400 mb-1">Chương #</label>
          <input
            type="number"
            min={1}
            value={chapterNumber}
            onChange={(e) =>
              onChangeChapterNumber(e.target.value === '' ? '' : Number(e.target.value))
            }
            className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-2 text-sm"
          />
        </div>
        <div className="col-span-7">
          <label className="block text-xs font-medium text-slate-400 mb-1">
            Tiêu đề (tự sinh nếu trống)
          </label>
          <input
            value={chapterTitle}
            onChange={(e) => onChangeChapterTitle(e.target.value)}
            placeholder="VD: Khởi đầu loạn thế"
            className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
          />
        </div>
        <div className="col-span-3 flex justify-end">
          <button
            onClick={onRun}
            disabled={running}
            className="px-5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium"
          >
            {running ? 'Đang phân tích…' : 'Phân tích chương'}
          </button>
        </div>
      </div>

      <textarea
        value={sourceText}
        onChange={(e) => onChangeSourceText(e.target.value)}
        rows={10}
        placeholder="Paste văn xuôi chương vào đây (≥ 200 ký tự)…"
        className="w-full rounded bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono"
      />
      <div className="text-xs text-slate-500">
        {sourceText.length.toLocaleString('vi-VN')} ký tự
      </div>

      {progress ? (
        <div className="text-xs text-slate-400">→ {progress}</div>
      ) : null}
      {error ? (
        <div className="text-sm text-red-400 p-2 rounded border border-red-900/40 bg-red-900/10">
          {error}
        </div>
      ) : null}
    </section>
  );
}

function OrchestrationSummary({
  orchestration,
  chapter,
  scenes,
}: {
  orchestration: OrchestratorResult;
  chapter: ChapterEntity | null;
  scenes: SceneEntity[];
}) {
  const created = orchestration.characterResolutions.filter((r) => r.kind === 'created');
  const matched = orchestration.characterResolutions.filter((r) => r.kind === 'matched');
  const versioned = orchestration.characterResolutions.filter((r) => r.kind === 'versioned');
  const settingsCreated = orchestration.settingResolutions.filter((r) => r.kind === 'created');
  const settingsMatched = orchestration.settingResolutions.filter((r) => r.kind === 'matched');

  return (
    <section className="space-y-4">
      <div className="rounded border border-emerald-700/40 bg-emerald-900/10 p-3 text-sm">
        <div className="font-semibold text-emerald-300">
          ✓ Phân tích xong{chapter ? ` — chương ${chapter.chapterNumber}: ${chapter.title}` : ''}
        </div>
        <div className="text-xs text-slate-400 mt-1">
          Nhân vật: {created.length} mới · {versioned.length} version mới · {matched.length} khớp.
          Bối cảnh: {settingsCreated.length} mới · {settingsMatched.length} khớp. Cảnh:{' '}
          {orchestration.scenesPersisted}.
        </div>
        {orchestration.warnings.length > 0 ? (
          <div className="text-xs text-amber-400 mt-2">
            {orchestration.warnings.length} cảnh báo:{' '}
            {orchestration.warnings.slice(0, 3).join(' · ')}
            {orchestration.warnings.length > 3 ? '…' : ''}
          </div>
        ) : null}
      </div>

      <CharacterResolutionsCard resolutions={orchestration.characterResolutions} />
      <SettingResolutionsCard resolutions={orchestration.settingResolutions} />
      {chapter ? <ChapterScenesView chapter={chapter} scenes={scenes} /> : null}
    </section>
  );
}

function CharacterResolutionsCard({ resolutions }: { resolutions: CharacterResolution[] }) {
  if (resolutions.length === 0) return null;
  const label = (r: CharacterResolution) => {
    if (r.kind === 'created') return ['✨', 'mới', 'text-emerald-400'] as const;
    if (r.kind === 'versioned') return ['↑', `v${r.previousVersion.versionNumber}→v${r.newVersion.versionNumber}`, 'text-amber-400'] as const;
    return ['✓', `v${r.version.versionNumber}`, 'text-slate-400'] as const;
  };
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-200 mb-2">
        Nhân vật ({resolutions.length})
      </h3>
      <ul className="space-y-1">
        {resolutions.map((r, i) => {
          const [icon, tag, color] = label(r);
          return (
            <li
              key={i}
              className="text-xs border border-slate-800 rounded px-3 py-2 flex items-start gap-3"
            >
              <span className={`${color} text-base leading-none w-6 text-center`}>{icon}</span>
              <div className="flex-1 min-w-0">
                <div className="text-slate-100">
                  <span className="font-medium">{r.character.name}</span>{' '}
                  <span className="text-slate-500">({r.character.role})</span>{' '}
                  <span className={`font-mono ${color}`}>{tag}</span>
                </div>
                {r.kind === 'versioned' ? (
                  <div className="text-slate-400 mt-0.5">
                    Đã tạo version mới — {r.changedFields.join(', ')}
                    {r.reason ? <span className="text-slate-500"> · {r.reason}</span> : null}
                  </div>
                ) : null}
                {r.kind === 'matched' ? (
                  <div className="text-slate-500 mt-0.5">
                    Khớp từ "{r.sourceMention}" (score {r.matchScore.toFixed(2)})
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SettingResolutionsCard({ resolutions }: { resolutions: SettingResolution[] }) {
  if (resolutions.length === 0) return null;
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-200 mb-2">
        Bối cảnh ({resolutions.length})
      </h3>
      <ul className="space-y-1">
        {resolutions.map((r, i) => (
          <li
            key={i}
            className="text-xs border border-slate-800 rounded px-3 py-2 flex items-start gap-3"
          >
            <span
              className={`text-base leading-none w-6 text-center ${
                r.kind === 'created' ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {r.kind === 'created' ? '✨' : '✓'}
            </span>
            <div className="flex-1 min-w-0">
              <span className="font-medium text-slate-100">{r.setting.name}</span>
              {r.kind === 'matched' ? (
                <span className="text-slate-500 ml-2">
                  khớp "{r.sourceMention}" ({r.matchScore.toFixed(2)})
                </span>
              ) : null}
              {r.setting.description ? (
                <div className="text-slate-400 mt-0.5">{r.setting.description}</div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChapterScenesView({
  chapter,
  scenes: initialScenes,
}: {
  chapter: ChapterEntity;
  scenes: SceneEntity[];
}) {
  const [scenes, setScenes] = useState<SceneEntity[]>(initialScenes);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [videoPending, setVideoPending] = useState<Set<string>>(new Set());
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchVideoRunning, setBatchVideoRunning] = useState(false);
  const [videoProvider, setVideoProvider] = useState<'kling' | 'veo3'>('kling');

  useEffect(() => {
    setScenes(initialScenes);
  }, [initialScenes]);

  const totalDuration = useMemo(
    () => scenes.reduce((acc, s) => acc + s.durationHintSec, 0),
    [scenes]
  );

  const loadThumbs = async (list: SceneEntity[]) => {
    const next: Record<string, string> = {};
    await Promise.all(
      list
        .filter((s) => s.keyframeStartPath)
        .map(async (s) => {
          try {
            const url = await window.api.keyframes.readImageDataUrl(s.keyframeStartPath as string);
            next[s.id] = url;
          } catch {
            // ignore
          }
        })
    );
    setThumbs(next);
  };

  useEffect(() => {
    void loadThumbs(scenes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, scenes.map((s) => s.keyframeStartPath ?? '').join('|')]);

  const onRenderOne = async (sceneId: string) => {
    setPending((s) => new Set(s).add(sceneId));
    try {
      await window.api.keyframes.renderScene(sceneId, 'start', { mode: 'stub' });
      const fresh = await window.api.chapters.scenes(chapter.id);
      setScenes(fresh);
    } finally {
      setPending((s) => {
        const n = new Set(s);
        n.delete(sceneId);
        return n;
      });
    }
  };

  const onRenderAll = async () => {
    setBatchRunning(true);
    try {
      await window.api.keyframes.renderChapterScenes(chapter.id, 'start', { mode: 'stub' });
      const fresh = await window.api.chapters.scenes(chapter.id);
      setScenes(fresh);
    } finally {
      setBatchRunning(false);
    }
  };

  const loadVideoUrls = async (list: SceneEntity[]) => {
    const next: Record<string, string> = {};
    await Promise.all(
      list
        .filter((s) => s.videoPath)
        .map(async (s) => {
          try {
            const url = await window.api.videos.readDataUrl(s.videoPath as string);
            if (url) next[s.id] = url;
          } catch {
            // ignore
          }
        }),
    );
    setVideoUrls(next);
  };

  useEffect(() => {
    void loadVideoUrls(scenes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, scenes.map((s) => s.videoPath ?? '').join('|')]);

  const onRenderVideo = async (sceneId: string) => {
    setVideoPending((s) => new Set(s).add(sceneId));
    try {
      await window.api.videos.renderScene(sceneId, { mode: 'stub', provider: videoProvider });
      const fresh = await window.api.chapters.scenes(chapter.id);
      setScenes(fresh);
    } finally {
      setVideoPending((s) => {
        const n = new Set(s);
        n.delete(sceneId);
        return n;
      });
    }
  };

  const onRenderAllVideos = async () => {
    setBatchVideoRunning(true);
    try {
      await window.api.videos.renderChapter(chapter.id, { mode: 'stub', provider: videoProvider });
      const fresh = await window.api.chapters.scenes(chapter.id);
      setScenes(fresh);
    } finally {
      setBatchVideoRunning(false);
    }
  };

  if (scenes.length === 0) return null;
  const readyCount = scenes.filter((s) => s.keyframeStartPath).length;
  const videoCount = scenes.filter((s) => s.videoPath).length;
  return (
    <section>
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h3 className="text-sm font-semibold text-slate-200">
          Cảnh ({scenes.length}, ~{totalDuration}s · chương {chapter.chapterNumber}) · Keyframes:{' '}
          {readyCount}/{scenes.length} · Video: {videoCount}/{scenes.length}
        </h3>
        <div className="flex gap-2 items-center">
          <select
            value={videoProvider}
            onChange={(e) => setVideoProvider(e.target.value as 'kling' | 'veo3')}
            className="text-xs rounded bg-slate-800 border border-slate-700 px-1.5 py-1 text-slate-200"
            title="Provider sinh video"
          >
            <option value="kling">Kling</option>
            <option value="veo3">Veo 3</option>
          </select>
          <button
            onClick={onRenderAll}
            disabled={batchRunning || batchVideoRunning}
            className="text-xs rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-500 px-2 py-1"
          >
            {batchRunning ? 'Đang sinh keyframes…' : 'Sinh keyframe tất cả cảnh'}
          </button>
          <button
            onClick={onRenderAllVideos}
            disabled={batchVideoRunning || batchRunning || readyCount === 0}
            className="text-xs rounded-md bg-fuchsia-600 hover:bg-fuchsia-500 disabled:bg-slate-700 disabled:text-slate-500 px-2 py-1"
            title={readyCount === 0 ? 'Cần keyframe trước khi sinh video' : `Sinh video bằng ${videoProvider}`}
          >
            {batchVideoRunning ? 'Đang sinh video…' : 'Sinh video tất cả cảnh'}
          </button>
        </div>
      </div>
      <ul className="space-y-2 max-h-[28rem] overflow-y-auto">
        {scenes.map((sc) => {
          const isPending = pending.has(sc.id) || (batchRunning && !sc.keyframeStartPath);
          const isVideoPending = videoPending.has(sc.id) || (batchVideoRunning && !sc.videoPath);
          return (
            <li key={sc.id} className="text-xs border border-slate-800 rounded p-2">
              <div className="flex gap-3">
                <div className="w-32 shrink-0 aspect-video rounded border border-slate-800 bg-slate-950/60 overflow-hidden flex items-center justify-center relative">
                  {thumbs[sc.id] ? (
                    <img
                      src={thumbs[sc.id]}
                      alt={`scene ${sc.orderIndex}`}
                      className="w-full h-full object-cover"
                    />
                  ) : isPending ? (
                    <span className="text-amber-400">đang sinh…</span>
                  ) : (
                    <span className="text-slate-600 italic">no keyframe</span>
                  )}
                  {sc.videoPath ? (
                    <span
                      className="absolute bottom-0 right-0 m-0.5 rounded-sm bg-fuchsia-700/90 px-1 text-[9px] uppercase tracking-wide"
                      title={`video: ${sc.videoPath}`}
                    >
                      ▶ video
                    </span>
                  ) : null}
                </div>
                <div className="w-40 shrink-0 aspect-video rounded border border-slate-800 bg-slate-950/60 overflow-hidden flex items-center justify-center text-[10px]">
                  {videoUrls[sc.id] ? (
                    <video
                      src={videoUrls[sc.id]}
                      controls
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  ) : sc.videoPath ? (
                    <span className="text-fuchsia-400 italic">stub video (.mp4)</span>
                  ) : isVideoPending ? (
                    <span className="text-amber-400">đang sinh video…</span>
                  ) : (
                    <span className="text-slate-600 italic">no video</span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <div className="text-slate-100 font-medium">
                      #{sc.orderIndex} — {sc.title}{' '}
                      <span className="text-slate-500">
                        ({sc.durationHintSec}s, {sc.characters.length} nv)
                      </span>
                    </div>
                    <div className="flex gap-2 items-center">
                      <span
                        className={
                          sc.status === 'ready'
                            ? 'text-emerald-400'
                            : sc.status === 'failed'
                            ? 'text-rose-400'
                            : sc.status === 'generating'
                            ? 'text-amber-400'
                            : 'text-slate-500'
                        }
                      >
                        {sc.status}
                      </span>
                      {sc.criticScore !== null && sc.criticScore !== undefined ? (
                        <span
                          className={
                            sc.criticPassed ? 'text-emerald-400' : 'text-amber-400'
                          }
                        >
                          ★ {sc.criticScore.toFixed(1)}
                        </span>
                      ) : null}
                      <button
                        onClick={() => onRenderOne(sc.id)}
                        disabled={isPending || batchRunning}
                        className="text-[10px] rounded-md bg-slate-700 hover:bg-slate-600 disabled:bg-slate-800 disabled:text-slate-500 px-2 py-0.5"
                      >
                        {isPending
                          ? '…'
                          : sc.keyframeStartPath
                          ? 'Sinh lại'
                          : 'Sinh keyframe'}
                      </button>
                      <button
                        onClick={() => onRenderVideo(sc.id)}
                        disabled={
                          isVideoPending ||
                          batchVideoRunning ||
                          batchRunning ||
                          !sc.keyframeStartPath
                        }
                        className="text-[10px] rounded-md bg-fuchsia-700 hover:bg-fuchsia-600 disabled:bg-slate-800 disabled:text-slate-500 px-2 py-0.5"
                        title={
                          !sc.keyframeStartPath
                            ? 'Cần keyframe trước'
                            : `Sinh video bằng ${videoProvider}`
                        }
                      >
                        {isVideoPending
                          ? '…'
                          : sc.videoPath
                          ? 'Sinh lại video'
                          : 'Sinh video'}
                      </button>
                    </div>
                  </div>
                  <div className="text-slate-300 mt-1">{sc.summary}</div>
                  {sc.errorMessage ? (
                    <div className="text-rose-400 mt-1">err: {sc.errorMessage}</div>
                  ) : null}
                  {sc.dialogues.length > 0 ? (
                    <ul className="mt-1 space-y-0.5 pl-3">
                      {sc.dialogues.map((d, i) => (
                        <li key={i} className="text-slate-400">
                          <span className="text-slate-500">{d.characterName}:</span> {d.text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

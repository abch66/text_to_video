import { useEffect, useMemo, useState } from 'react';
import type { ChapterEntity } from '@textvideo/memory';

interface ProgressEvent {
  type: string;
  sceneId?: string;
  stage?: string;
  message?: string;
  outputPath?: string;
}

interface Props {
  seriesId: string;
  visualMode: '2d' | '3d' | 'live_action';
}

const STAGES = ['keyframes', 'video', 'audio', 'lipsync', 'compose'] as const;
type Stage = typeof STAGES[number];

type StageStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export default function PipelinePanel({ seriesId, visualMode }: Props) {
  const [chapters, setChapters] = useState<ChapterEntity[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const [readiness, setReadiness] = useState<{ ffmpegAvailable: boolean; pythonRoot: string } | null>(null);
  const [outputPath, setOutputPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState({
    videoProvider: 'kling' as 'kling' | 'veo3' | 'stub',
    aspectRatio: '16:9' as '16:9' | '9:16' | '1:1',
    crossfadeSec: 0.5,
    forceRegenerate: false,
    ttsSignal: 'silence' as 'silence' | 'sine',
  });

  // Derived state — last status per (sceneId, stage)
  const sceneStates = useMemo(() => {
    const map: Record<string, Record<Stage, StageStatus>> = {};
    for (const e of events) {
      if (!e.sceneId || !e.stage) continue;
      const stage = e.stage as Stage;
      map[e.sceneId] ??= {
        keyframes: 'pending',
        video: 'pending',
        audio: 'pending',
        lipsync: 'pending',
        compose: 'pending',
      };
      if (e.type === 'scene_stage_start') map[e.sceneId]![stage] = 'running';
      if (e.type === 'scene_stage_done') map[e.sceneId]![stage] = 'done';
      if (e.type === 'scene_stage_skipped') map[e.sceneId]![stage] = 'skipped';
      if (e.type === 'scene_stage_failed') map[e.sceneId]![stage] = 'failed';
    }
    return map;
  }, [events]);

  useEffect(() => {
    void window.api.chapters.list(seriesId).then(setChapters);
    void window.api.pipeline.isReady().then((r) => {
      setReadiness({ ffmpegAvailable: r.ffmpegAvailable, pythonRoot: r.pythonRoot });
    });
  }, [seriesId]);

  async function onRender() {
    if (!selectedChapterId) return;
    setRunning(true);
    setEvents([]);
    setError(null);
    setOutputPath(null);

    const result = await window.api.pipeline.render(selectedChapterId, {
      mode: 'stub',
      videoProvider: opts.videoProvider,
      visualMode,
      aspectRatio: opts.aspectRatio,
      crossfadeSec: opts.crossfadeSec,
      forceRegenerate: opts.forceRegenerate,
      ttsSignal: opts.ttsSignal,
    });

    if (result.channel) {
      const off = window.api.pipeline.onProgress(result.channel, (e) => {
        setEvents((prev) => [...prev, e as ProgressEvent]);
      });
      // Detach when run finishes (we don't strictly need it because `render`
      // resolves AFTER all events, but cleanup is good hygiene.)
      setTimeout(off, 200);
    }

    if (result.ok && result.result) {
      setOutputPath(result.result.outputPath);
    } else if (result.error) {
      setError(result.error);
    }
    setRunning(false);
  }

  const ffmpegBadge = readiness
    ? readiness.ffmpegAvailable
      ? <span className="text-emerald-400">ffmpeg OK</span>
      : <span className="text-amber-400">ffmpeg MISSING — compose sẽ lỗi runtime</span>
    : <span className="text-slate-500">checking…</span>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold mb-2">Render video hoàn chỉnh (M11)</h2>
        <p className="text-xs text-slate-400 max-w-3xl">
          Chạy pipeline E2E cho 1 chương: keyframes → video clip → audio (TTS) → lipsync (chỉ live-action)
          → ghép cuối bằng ffmpeg → MP4.
        </p>
        <div className="text-xs mt-1">{ffmpegBadge}</div>
      </div>

      <div className="space-y-2">
        <label className="block text-sm font-medium">Chương</label>
        <select
          value={selectedChapterId ?? ''}
          onChange={(e) => setSelectedChapterId(e.target.value || null)}
          className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
        >
          <option value="">— chọn chương —</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              Ch {c.chapterNumber}: {c.title ?? '(no title)'}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Video provider</label>
          <select
            value={opts.videoProvider}
            onChange={(e) => setOpts({ ...opts, videoProvider: e.target.value as typeof opts.videoProvider })}
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5"
          >
            <option value="kling">Kling (stub)</option>
            <option value="veo3">Veo3 (stub)</option>
            <option value="stub">Stub plain</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Aspect</label>
          <select
            value={opts.aspectRatio}
            onChange={(e) => setOpts({ ...opts, aspectRatio: e.target.value as typeof opts.aspectRatio })}
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5"
          >
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Crossfade (s)</label>
          <input
            type="number"
            step="0.1"
            min="0"
            max="3"
            value={opts.crossfadeSec}
            onChange={(e) => setOpts({ ...opts, crossfadeSec: Number(e.target.value) })}
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">TTS stub</label>
          <select
            value={opts.ttsSignal}
            onChange={(e) => setOpts({ ...opts, ttsSignal: e.target.value as typeof opts.ttsSignal })}
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5"
          >
            <option value="silence">Silence</option>
            <option value="sine">Sine 220Hz</option>
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={opts.forceRegenerate}
          onChange={(e) => setOpts({ ...opts, forceRegenerate: e.target.checked })}
        />
        Render lại tất cả stage kể cả nếu đã có path (force regenerate)
      </label>

      <button
        onClick={onRender}
        disabled={!selectedChapterId || running}
        className="rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-5 py-2 text-sm font-medium"
      >
        {running ? 'Đang render…' : 'Render full video'}
      </button>

      {error && (
        <div className="rounded-md border border-rose-700 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          Lỗi: {error}
        </div>
      )}

      {outputPath && (
        <div className="rounded-md border border-emerald-700 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
          Xong! Output: <span className="font-mono text-xs">{outputPath}</span>
        </div>
      )}

      {/* Stage matrix */}
      {Object.keys(sceneStates).length > 0 && (
        <div className="overflow-x-auto">
          <table className="text-xs w-full">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="text-left py-2 pr-3">Scene</th>
                {STAGES.map((s) => (
                  <th key={s} className="text-left py-2 px-3">{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(sceneStates).map(([sceneId, stages]) => (
                <tr key={sceneId} className="border-b border-slate-900">
                  <td className="py-1.5 pr-3 font-mono text-slate-400">{sceneId.slice(0, 8)}…</td>
                  {STAGES.map((s) => (
                    <td key={s} className="py-1.5 px-3">
                      <StatusBadge status={stages[s]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Raw event log */}
      {events.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-slate-400">Sự kiện ({events.length})</summary>
          <div className="mt-2 max-h-64 overflow-y-auto bg-slate-950/50 border border-slate-800 rounded p-2 font-mono">
            {events.slice(-200).map((e, i) => (
              <div key={i} className="text-slate-500">
                [{e.type}] {e.stage ?? ''} {e.sceneId ? e.sceneId.slice(0, 8) : ''} {e.message ?? ''}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: StageStatus }) {
  const colors: Record<StageStatus, string> = {
    pending: 'bg-slate-800 text-slate-500',
    running: 'bg-amber-900/60 text-amber-300 animate-pulse',
    done: 'bg-emerald-900/60 text-emerald-300',
    skipped: 'bg-slate-800 text-slate-400',
    failed: 'bg-rose-900/60 text-rose-300',
  };
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 ${colors[status]}`}>{status}</span>
  );
}

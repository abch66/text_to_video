import { useState } from 'react';
import { VISUAL_MODE_PRESETS } from '@textvideo/core';
import type { VisualMode } from '@textvideo/core';
import AuthPanel from './components/AuthPanel.js';
import AnalyzePanel from './components/AnalyzePanel.js';
import SeriesPanel from './components/SeriesPanel.js';
import CharactersPanel from './components/CharactersPanel.js';
import BackgroundsPanel from './components/BackgroundsPanel.js';
import AccountsPanel from './components/AccountsPanel.js';
import PipelinePanel from './components/PipelinePanel.js';

type Tab = 'series' | 'characters' | 'backgrounds' | 'analyze' | 'render' | 'accounts';

export default function App() {
  const [tab, setTab] = useState<Tab>('series');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string | null>(null);

  // Analyze tab state (kept for the demo workflow)
  const [visualMode, setVisualMode] = useState<VisualMode>('live_action');
  const [style, setStyle] = useState<string>(VISUAL_MODE_PRESETS.live_action.defaultStyle);
  const [sourceText, setSourceText] = useState<string>('');
  const preset = VISUAL_MODE_PRESETS[visualMode];
  const changeMode = (m: VisualMode) => {
    setVisualMode(m);
    setStyle(VISUAL_MODE_PRESETS[m].defaultStyle);
  };

  const TABS: { id: Tab; label: string; needsSeries: boolean }[] = [
    { id: 'series', label: 'Truyện', needsSeries: false },
    { id: 'characters', label: 'Nhân vật', needsSeries: true },
    { id: 'backgrounds', label: 'Bối cảnh', needsSeries: true },
    { id: 'analyze', label: 'Phân tích', needsSeries: true },
    { id: 'render', label: 'Render video', needsSeries: true },
    { id: 'accounts', label: 'Tài khoản', needsSeries: false },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">
          TextVideo <span className="text-slate-500 text-sm font-normal">v0.1 (M3)</span>
        </h1>
        {selectedSeriesId && (
          <div className="text-xs text-slate-500">
            Series ID: <span className="font-mono">{selectedSeriesId}</span>
          </div>
        )}
      </header>

      <nav className="border-b border-slate-800 px-6 flex gap-1">
        {TABS.map((t) => {
          const disabled = t.needsSeries && !selectedSeriesId;
          return (
            <button
              key={t.id}
              onClick={() => !disabled && setTab(t.id)}
              disabled={disabled}
              className={`px-4 py-3 text-sm border-b-2 transition ${
                tab === t.id
                  ? 'border-indigo-500 text-indigo-300'
                  : disabled
                  ? 'border-transparent text-slate-600 cursor-not-allowed'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
              title={disabled ? 'Chọn một truyện trước' : ''}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {tab === 'series' && (
          <SeriesPanel
            selectedSeriesId={selectedSeriesId}
            onSelectSeries={setSelectedSeriesId}
          />
        )}

        {tab === 'characters' && selectedSeriesId && (
          <CharactersPanel seriesId={selectedSeriesId} />
        )}

        {tab === 'backgrounds' && selectedSeriesId && (
          <BackgroundsPanel seriesId={selectedSeriesId} />
        )}

        {tab === 'render' && selectedSeriesId && (
          <PipelinePanel seriesId={selectedSeriesId} visualMode={visualMode} />
        )}

        {tab === 'accounts' && (
          <div className="space-y-10">
            <AccountsPanel />
            <div className="border-t border-slate-800 pt-8">
              <AuthPanel />
            </div>
          </div>
        )}

        {tab === 'analyze' && selectedSeriesId && (
          <div className="space-y-8">
            <section>
              <h2 className="text-lg font-semibold mb-3">Phong cách hình ảnh</h2>
              <div className="grid grid-cols-3 gap-3">
                {(Object.keys(VISUAL_MODE_PRESETS) as VisualMode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => changeMode(m)}
                    className={`rounded-lg border px-4 py-3 text-left transition ${
                      visualMode === m
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="font-medium">{VISUAL_MODE_PRESETS[m].label}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      {VISUAL_MODE_PRESETS[m].description}
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <label className="block text-sm font-medium mb-2">Preset</label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
              >
                {preset.styles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 mt-1">
                Lipsync: {preset.lipsyncEnabled ? 'Bật (người thật)' : 'Tắt (hoạt hình)'} · Kling
                model: {preset.preferredKlingModel}
              </p>
            </section>

            <AnalyzePanel
              seriesId={selectedSeriesId}
              sourceText={sourceText}
              onSourceTextChange={setSourceText}
              visualMode={visualMode}
              styleId={style}
            />
          </div>
        )}
      </main>
    </div>
  );
}

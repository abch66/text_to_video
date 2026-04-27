// Heuristic detection of "should we create a new character version?"
// Compares two appearance descriptions and looks for keyword markers
// indicating significant change (cultivation breakthrough, body change, etc.).

import type { Appearance } from './types.js';
import { normalizeName } from './fuzzy.js';

// Keywords (Vietnamese + diacritics-stripped) that signal a major change.
const CHANGE_KEYWORDS = [
  // cultivation breakthroughs
  'dot pha', // đột phá
  'thang cap',
  'tien cap',
  'chuyen cap',
  'pha quan',
  'than cap',
  'long phat',
  'nhap dao',
  'truc co', // Trúc Cơ
  'kim dan',
  'nguyen anh',
  'hoa than',
  'phan hu',
  // body changes
  'tang chieu cao',
  'cao len',
  'gia di',
  'gia hon',
  'tre lai',
  'hoi xuan',
  'mat di', // mất đi
  'phuc hoi',
  'lanh lam', // lành lặn
  'lanh seo',
  'mat seo',
  'them seo',
  'cu', // cụt (mất chi)
  'cut tay',
  'cut chan',
  // hair / eyes
  'cat toc',
  'thay toc',
  'bac dau',
  'bac toc',
  'mat thay',
  'mat moi',
  'mat co khi',
  // outfit / status
  'thay ao',
  'doi y phuc',
  'lot xac',
  'thay hinh',
  // events
  'tro lai',
  'hoi sinh',
  'tai sinh',
  'bi giam',
  'thoat nan',
];

export interface VersionChangeSignal {
  triggered: boolean;
  matchedKeywords: string[];
  changedFields: string[]; // appearance fields that differ
  reason: string;
  confidence: number; // 0-1
}

export type VersionDetectMode = 'strict' | 'balanced';

export interface DetectVersionOptions {
  /**
   * 'strict'   — ANY differing structured field or distinctive marker triggers
   *              a new version (used by the auto-analysis pipeline so users
   *              never have to confirm).
   * 'balanced' — historical default: requires >=2 fields, >=2 distinctive
   *              shifts, or a narrative keyword match. Conservative.
   */
  mode?: VersionDetectMode;
  narrativeText?: string;
}

/**
 * Compare current vs new appearance, plus an optional narrative diff text,
 * and decide whether a new version should be proposed.
 *
 * Default mode is 'balanced' for backwards compatibility.
 */
export function detectVersionChange(
  prev: Appearance,
  next: Appearance,
  optsOrNarrative?: string | DetectVersionOptions
): VersionChangeSignal {
  const opts: DetectVersionOptions =
    typeof optsOrNarrative === 'string'
      ? { narrativeText: optsOrNarrative }
      : optsOrNarrative ?? {};
  const mode: VersionDetectMode = opts.mode ?? 'balanced';
  const narrativeText = opts.narrativeText;
  const matchedKeywords: string[] = [];
  const changedFields: string[] = [];
  const reasons: string[] = [];

  // Compare structured fields
  const fields: Array<keyof Appearance> = [
    'age',
    'gender',
    'build',
    'hair',
    'eyes',
    'skin',
    'outfit',
  ];
  for (const f of fields) {
    const a = prev[f];
    const b = next[f];
    if (a !== undefined && b !== undefined && String(a) !== String(b)) {
      changedFields.push(f);
    } else if (a === undefined && b !== undefined) {
      changedFields.push(f);
    }
  }

  // Distinctive markers: appearance-level set diff
  const prevMarks = new Set((prev.distinctive ?? []).map((s) => s.toLowerCase()));
  const nextMarks = new Set((next.distinctive ?? []).map((s) => s.toLowerCase()));
  const removed = [...prevMarks].filter((m) => !nextMarks.has(m));
  const added = [...nextMarks].filter((m) => !prevMarks.has(m));
  if (removed.length > 0 || added.length > 0) {
    changedFields.push('distinctive');
    if (removed.length > 0) reasons.push(`bỏ: ${removed.join(', ')}`);
    if (added.length > 0) reasons.push(`thêm: ${added.join(', ')}`);
  }

  // Keyword scan in narrative (if provided) — signals breakthrough / body change
  if (narrativeText) {
    const norm = normalizeName(narrativeText);
    for (const kw of CHANGE_KEYWORDS) {
      if (norm.includes(kw)) {
        matchedKeywords.push(kw);
      }
    }
  }

  // Decide: trigger if (a) keyword found OR (b) >=2 fields changed OR (c) distinctive markers shifted significantly
  const distinctiveShift = removed.length + added.length;
  const significantFieldChange = changedFields.length >= 2;
  const triggered =
    mode === 'strict'
      ? changedFields.length > 0 || matchedKeywords.length > 0
      : matchedKeywords.length > 0 ||
        significantFieldChange ||
        distinctiveShift >= 2;

  // Confidence: combine signals
  let confidence = 0;
  if (matchedKeywords.length > 0) confidence += 0.4 + Math.min(0.3, matchedKeywords.length * 0.1);
  if (significantFieldChange) confidence += 0.3;
  if (distinctiveShift >= 2) confidence += 0.2;
  if (changedFields.length === 1 && distinctiveShift === 0 && matchedKeywords.length === 0) {
    confidence = Math.min(confidence, 0.3); // single minor field change = low confidence
  }
  confidence = Math.min(1, confidence);

  const reason = [
    matchedKeywords.length > 0 ? `Từ khoá: ${matchedKeywords.join(', ')}` : null,
    changedFields.length > 0 ? `Trường thay đổi: ${changedFields.join(', ')}` : null,
    reasons.length > 0 ? reasons.join('; ') : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return {
    triggered,
    matchedKeywords,
    changedFields,
    reason,
    confidence,
  };
}

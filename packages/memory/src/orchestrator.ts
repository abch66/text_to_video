// AnalyzerOrchestrator — wires the LLM analyzer output (StoryBible + Scene[])
// into the memory layer. Idempotent per chapter: re-running it on the same
// chapter wipes prior scenes and re-resolves entities (still keeps existing
// character / setting rows so versions accumulate).
//
// Behaviour for characters:
//   - resolveMention against existing characters in the series (fuzzy + alias).
//   - If no match  → createCharacter + initial Version.
//   - If match     → compare appearance to active version. In **strict** mode
//                    ANY differing field triggers a new Version automatically.
//                    No user prompts — system records what it picked.
//
// Behaviour for settings:
//   - resolveMention against existing settings in the series.
//   - If no match  → createSetting (no versioning for settings yet).
//
// Returns a structured summary the UI displays as a "what-just-happened" log.

import type { StoryBible } from '@textvideo/core';

import { CharacterRepository } from './character-repo.js';
import { SettingRepository } from './setting-repo.js';
import { ChapterRepository } from './chapter-repo.js';
import { SceneRepository, type SceneCharacterRef, type SceneDialogue } from './scene-repo.js';
import { detectVersionChange, type VersionDetectMode } from './version-detect.js';
import type {
  CharacterEntity,
  CharacterVersion,
  Appearance,
} from './types.js';
import type { SettingEntity } from './setting-types.js';

export interface OrchestratorSceneInput {
  index: number;
  settingName: string;
  characterNames: string[];
  summary: string;
  actionDescription: string;
  dialogues: { characterName: string; text: string }[];
  narration: string | null;
  estimatedDurationSec: number;
  moodHint?: string;
  cameraHint?: string;
  motionHint?: string;
  shotType?: string;
}

export type CharacterResolution =
  | {
      kind: 'created';
      character: CharacterEntity;
      version: CharacterVersion;
    }
  | {
      kind: 'matched';
      character: CharacterEntity;
      version: CharacterVersion;
      sourceMention: string;
      matchScore: number;
    }
  | {
      kind: 'versioned';
      character: CharacterEntity;
      previousVersion: CharacterVersion;
      newVersion: CharacterVersion;
      changedFields: string[];
      reason: string;
      sourceMention: string;
      matchScore: number;
    };

export type SettingResolution =
  | { kind: 'created'; setting: SettingEntity }
  | {
      kind: 'matched';
      setting: SettingEntity;
      sourceMention: string;
      matchScore: number;
    };

export interface OrchestratorResult {
  chapterId: string;
  chapterNumber: number;
  characterResolutions: CharacterResolution[];
  settingResolutions: SettingResolution[];
  scenesPersisted: number;
  warnings: string[];
}

export interface OrchestratorOptions {
  versionDetectMode?: VersionDetectMode;
  fuzzyThreshold?: number;
}

/**
 * Map a core `Character.appearance` (loose, optional fields) onto the memory
 * package's stricter `Appearance` shape. Diacritics are preserved.
 */
function appearanceFromCore(
  c: StoryBible['characters'][number]
): Appearance {
  const a = c.appearance ?? {};
  const ageRaw = (a as { age?: unknown }).age;
  const age =
    typeof ageRaw === 'number'
      ? ageRaw
      : typeof ageRaw === 'string'
        ? ageRaw
        : undefined;
  const gender = (a as { gender?: string }).gender;
  return {
    age,
    gender: gender === 'male' || gender === 'female' || gender === 'other' ? gender : undefined,
    build: a.build,
    hair: a.hair,
    eyes: a.eyes,
    skin: a.skin,
    outfit: (a as { outfitDefault?: string; outfit?: string }).outfitDefault ??
      (a as { outfit?: string }).outfit,
    distinctive: a.distinctive ?? [],
  };
}

export class AnalyzerOrchestrator {
  private characters: CharacterRepository;
  private settings: SettingRepository;
  private chapters: ChapterRepository;
  private scenes: SceneRepository;

  constructor(
    private deps: {
      characters: CharacterRepository;
      settings: SettingRepository;
      chapters: ChapterRepository;
      scenes: SceneRepository;
    }
  ) {
    this.characters = deps.characters;
    this.settings = deps.settings;
    this.chapters = deps.chapters;
    this.scenes = deps.scenes;
  }

  /**
   * Persist a chapter's analysis result.
   *
   * Caller is expected to have already created (or re-used) a chapter row;
   * we just need its id + number. This keeps the orchestrator pure with
   * respect to chapter creation policy (the IPC layer decides whether to
   * append or overwrite).
   */
  ingest(args: {
    seriesId: string;
    chapterId: string;
    chapterNumber: number;
    storyBible: StoryBible;
    scenes: OrchestratorSceneInput[];
    options?: OrchestratorOptions;
  }): OrchestratorResult {
    const { seriesId, chapterId, chapterNumber, storyBible } = args;
    const mode: VersionDetectMode = args.options?.versionDetectMode ?? 'strict';
    const threshold = args.options?.fuzzyThreshold ?? 0.7;
    const warnings: string[] = [];

    // 1. Resolve every character → final (id, versionId)
    const charResolutions: CharacterResolution[] = [];
    const charNameToVersion = new Map<string, { characterId: string; versionId: string }>();

    for (const c of storyBible.characters) {
      const newAppearance = appearanceFromCore(c);

      const match = this.characters.resolveMention(seriesId, c.name, threshold);
      if (!match) {
        // Brand-new character: create entity + initial version (v1).
        const created = this.characters.createCharacter({
          seriesId,
          name: c.name,
          aliases: c.aliases ?? [],
          role: c.role,
          firstSeenChapter: chapterNumber,
          voiceTraits: (c.voiceTraits ?? {}) as Record<string, unknown>,
        });
        const version = this.characters.createVersion({
          characterId: created.id,
          chapterStart: chapterNumber,
          appearance: newAppearance,
        });
        charResolutions.push({ kind: 'created', character: created, version });
        charNameToVersion.set(c.name, { characterId: created.id, versionId: version.id });
        continue;
      }

      const existing = this.characters.getCharacter(match.candidateId);
      if (!existing) {
        warnings.push(`fuzzy match returned id=${match.candidateId} but record missing`);
        continue;
      }

      const activeVersion = this.characters.getActiveVersion(existing.id, chapterNumber);
      if (!activeVersion) {
        // Character exists but has no version covering this chapter → create one.
        const version = this.characters.createVersion({
          characterId: existing.id,
          chapterStart: chapterNumber,
          appearance: newAppearance,
        });
        charResolutions.push({
          kind: 'versioned',
          character: existing,
          previousVersion: { ...version, versionNumber: 0 } as CharacterVersion,
          newVersion: version,
          changedFields: ['(no prior version)'],
          reason: 'No active version for this chapter',
          sourceMention: c.name,
          matchScore: match.score,
        });
        charNameToVersion.set(c.name, { characterId: existing.id, versionId: version.id });
        continue;
      }

      const signal = detectVersionChange(activeVersion.appearance, newAppearance, { mode });

      if (signal.triggered && !existing.isLocked && existing.autoVersionDetect) {
        const newVersion = this.characters.createVersion({
          characterId: existing.id,
          chapterStart: chapterNumber,
          appearance: newAppearance,
          appearanceDiff: signal.reason,
        });
        charResolutions.push({
          kind: 'versioned',
          character: existing,
          previousVersion: activeVersion,
          newVersion,
          changedFields: signal.changedFields,
          reason: signal.reason,
          sourceMention: c.name,
          matchScore: match.score,
        });
        charNameToVersion.set(c.name, { characterId: existing.id, versionId: newVersion.id });
      } else {
        charResolutions.push({
          kind: 'matched',
          character: existing,
          version: activeVersion,
          sourceMention: c.name,
          matchScore: match.score,
        });
        charNameToVersion.set(c.name, {
          characterId: existing.id,
          versionId: activeVersion.id,
        });
      }
    }

    // 2. Resolve every setting
    const settingResolutions: SettingResolution[] = [];
    const settingNameToId = new Map<string, string>();

    for (const s of storyBible.settings) {
      const match = this.settings.resolveMention(seriesId, s.name, threshold);
      if (!match) {
        const created = this.settings.createSetting({
          seriesId,
          name: s.name,
          description: s.description ?? '',
          firstSeenChapter: chapterNumber,
        });
        settingResolutions.push({ kind: 'created', setting: created });
        settingNameToId.set(s.name, created.id);
        continue;
      }
      const existing = this.settings.getSetting(match.candidateId);
      if (!existing) {
        warnings.push(`fuzzy setting match id=${match.candidateId} missing record`);
        continue;
      }
      settingResolutions.push({
        kind: 'matched',
        setting: existing,
        sourceMention: s.name,
        matchScore: match.score,
      });
      settingNameToId.set(s.name, existing.id);
    }

    // 3. Persist scenes (idempotent: wipe prior rows for the chapter)
    this.scenes.deleteByChapter(chapterId);
    let scenesPersisted = 0;
    for (const sc of args.scenes) {
      const settingId = settingNameToId.get(sc.settingName) ?? null;
      if (!settingId) {
        warnings.push(`scene #${sc.index} setting "${sc.settingName}" did not resolve`);
      }
      const characters: SceneCharacterRef[] = sc.characterNames.map((n) => {
        const ref = charNameToVersion.get(n);
        if (!ref) {
          warnings.push(`scene #${sc.index} character "${n}" did not resolve`);
          return { characterId: '', versionId: null, role: 'present' };
        }
        return { characterId: ref.characterId, versionId: ref.versionId, role: 'present' };
      }).filter((r) => r.characterId !== '');

      const dialogues: SceneDialogue[] = sc.dialogues.map((d) => {
        const ref = charNameToVersion.get(d.characterName);
        return {
          characterId: ref?.characterId ?? null,
          characterName: d.characterName,
          text: d.text,
        };
      });

      this.scenes.create({
        chapterId,
        orderIndex: sc.index,
        title: `Cảnh ${sc.index}`,
        summary: sc.summary,
        settingId,
        cameraHint: sc.cameraHint ?? sc.moodHint ?? null,
        motionHint: sc.motionHint ?? null,
        shotType: sc.shotType ?? null,
        narration: sc.narration ?? null,
        characters,
        dialogues,
        durationHintSec: Math.max(3, Math.min(20, Math.round(sc.estimatedDurationSec))),
      });
      scenesPersisted += 1;
    }

    // 4. Update chapter status + chapterBibleJson
    this.chapters.update(chapterId, {
      status: 'analyzed',
      chapterBibleJson: JSON.stringify({
        synopsis: storyBible.synopsis,
        characterIds: charResolutions
          .map((r) =>
            r.kind === 'created'
              ? r.character.id
              : r.kind === 'matched'
                ? r.character.id
                : r.character.id
          ),
        settingIds: settingResolutions.map((r) => r.setting.id),
        motifs: storyBible.motifs,
      }),
    });

    return {
      chapterId,
      chapterNumber,
      characterResolutions: charResolutions,
      settingResolutions,
      scenesPersisted,
      warnings,
    };
  }
}

import { z } from 'zod';
import { VisualModeSchema, VISUAL_MODE_PRESETS } from './visual-mode.js';

export const AspectRatioSchema = z.enum(['16:9', '9:16', '1:1']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ProjectSettingsSchema = z
  .object({
    style: z.string(),
    visualMode: VisualModeSchema,
    aspectRatio: AspectRatioSchema,
    languageHint: z.string().default('vi'),
  })
  .refine(
    // Fix C8
    (v) => VISUAL_MODE_PRESETS[v.visualMode].styles.some((s) => s.id === v.style),
    { message: 'style không thuộc visualMode', path: ['style'] },
  );
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const CharacterSchema = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  role: z.enum(['protagonist', 'antagonist', 'supporting', 'minor', 'background']),
  appearance: z.object({
    age: z.string().optional(),
    gender: z.string().optional(),
    build: z.string().optional(),
    hair: z.string().optional(),
    eyes: z.string().optional(),
    skin: z.string().optional(),
    distinctive: z.array(z.string()).default([]),
    outfitDefault: z.string().optional(),
  }),
  voiceTraits: z.object({
    tone: z.string().optional(),
    pace: z.string().optional(),
    accent: z.string().optional(),
    notes: z.string().optional(),
  }),
  seed: z.number().int(),
  voiceId: z.string().optional(),
});
export type Character = z.infer<typeof CharacterSchema>;

export const SettingSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  timeOfDay: z.string().optional(),
  weather: z.string().optional(),
});
export type Setting = z.infer<typeof SettingSchema>;

export const SceneSchema = z.object({
  id: z.string(),
  orderIndex: z.number().int(),
  title: z.string(),
  summary: z.string(),
  settingId: z.string().optional(),
  settingName: z.string().optional(),
  characterIds: z.array(z.string()).default([]),
  cameraHint: z.string().optional(),
  motionHint: z.string().optional(),
  narration: z.string().optional(),
  dialogues: z
    .array(
      z.object({
        characterId: z.string(),
        text: z.string(),
        emotion: z.string().optional(),
      }),
    )
    .default([]),
  durationHintSec: z.number().int().min(3).max(20).default(8),
});
export type Scene = z.infer<typeof SceneSchema>;

export const StoryBibleSchema = z.object({
  title: z.string(),
  logline: z.string(),
  synopsis: z.string().optional(),
  genre: z.string().optional(),
  tone: z.string().optional(),
  themes: z.array(z.string()).default([]),
  characters: z.array(CharacterSchema),
  settings: z.array(SettingSchema),
  motifs: z.array(z.string()).default([]),
  timelineNotes: z.string().optional(),
});
export type StoryBible = z.infer<typeof StoryBibleSchema>;

export const ProjectStatusSchema = z.enum([
  'draft',
  'analyzing',
  'analyzed',
  'generating',
  'failed',
  'done',
]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceText: z.string(),
  settings: ProjectSettingsSchema,
  status: ProjectStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

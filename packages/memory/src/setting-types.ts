// Setting Memory domain types

export type SettingCategory =
  | 'residence'
  | 'combat_arena'
  | 'wilderness'
  | 'spiritual'
  | 'dungeon'
  | 'palace'
  | 'market'
  | 'temple'
  | 'forest'
  | 'mountain'
  | 'sea'
  | 'sky'
  | 'underworld'
  | 'other';

export type Atmosphere =
  | 'luxurious'
  | 'dilapidated'
  | 'mysterious'
  | 'sacred'
  | 'oppressive'
  | 'serene'
  | 'chaotic'
  | 'haunted'
  | 'festive'
  | 'desolate';

// Common 5 reference angles (default — user can extend per setting)
export const DEFAULT_ANGLES = ['wide', 'gate', 'main_hall', 'courtyard', 'night'] as const;
export type DefaultAngle = (typeof DEFAULT_ANGLES)[number];

// Atmosphere variants applied to an angle (rain, snow, blood, fire, sunset...)
export const VARIANT_TYPES = [
  'none',
  'rain',
  'snow',
  'blood_soaked',
  'fire',
  'sunset',
  'sunrise',
  'fog',
  'sandstorm',
  'aurora',
  'eclipse',
] as const;
export type VariantType = (typeof VARIANT_TYPES)[number];

export interface SettingEntity {
  id: string;
  seriesId: string;
  parentSettingId: string | null;
  name: string;
  description: string;
  category: SettingCategory | string | null;
  atmosphere: Atmosphere | string | null;
  defaultTimeOfDay: string | null;
  defaultWeather: string | null;
  firstSeenChapter: number | null;
  lastSeenChapter: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SettingReference {
  id: string;
  settingId: string;
  angle: string;
  variant: string | null; // null = base reference (no variant)
  imagePath: string | null;
  prompt: string | null;
  seed: number | null;
  status: 'pending' | 'generating' | 'ready' | 'failed';
  createdAt: string;
}

export interface SettingTreeNode extends SettingEntity {
  children: SettingTreeNode[];
}

export interface NewSettingInput {
  seriesId: string;
  parentSettingId?: string | null;
  name: string;
  description: string;
  category?: SettingCategory | string;
  atmosphere?: Atmosphere | string;
  defaultTimeOfDay?: string;
  defaultWeather?: string;
  firstSeenChapter?: number;
  notes?: string;
}

export interface NewReferenceInput {
  settingId: string;
  angle: string;
  variant?: string;
  prompt?: string;
}

export interface SettingContext {
  setting: SettingEntity;
  parent: SettingEntity | null;
  ancestors: SettingEntity[]; // root → ... → parent (excluding self)
  references: SettingReference[];
}

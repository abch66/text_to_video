// Domain types for the memory module

export type CharacterRole =
  | 'protagonist'
  | 'antagonist'
  | 'supporting'
  | 'minor'
  | 'background';

export type MemoryCategory =
  | 'ability'
  | 'event'
  | 'relationship'
  | 'item'
  | 'location'
  | 'trauma'
  | 'achievement'
  | 'other';

export type RelationshipType =
  | 'father'
  | 'mother'
  | 'son'
  | 'daughter'
  | 'sibling'
  | 'spouse'
  | 'lover'
  | 'enemy'
  | 'rival'
  | 'ally'
  | 'master'
  | 'disciple'
  | 'friend'
  | 'colleague'
  | 'other';

export interface Appearance {
  age?: number | string; // can be "16" or "trông như 16"
  gender?: 'male' | 'female' | 'other';
  build?: string; // gầy gò, cao to, ...
  hair?: string;
  eyes?: string;
  skin?: string;
  distinctive?: string[]; // ['mù', 'sẹo mắt', 'băng gạc trắng']
  outfit?: string;
  notes?: string;
}

export interface CharacterEntity {
  id: string;
  seriesId: string;
  name: string;
  aliases: string[];
  role: CharacterRole;
  activeVersion: number;
  firstSeenChapter: number | null;
  lastSeenChapter: number | null;
  voiceId: string | null;
  voiceProvider: string | null;
  voiceTraits: Record<string, unknown>;
  autoVersionDetect: boolean;
  isLocked: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterVersion {
  id: string;
  characterId: string;
  versionNumber: number;
  chapterStart: number;
  chapterEnd: number | null;
  appearance: Appearance;
  appearanceDiff: string | null;
  referenceImagePath: string | null;
  referenceImages: Record<string, string>;
  referenceSeed: number | null;
  cultivationLevel: string | null;
  status: 'pending' | 'generating' | 'ready' | 'failed';
  createdAt: string;
}

export interface CharacterMemory {
  id: string;
  characterId: string;
  fact: string;
  chapterSeen: number;
  importance: number; // 1-5
  category: MemoryCategory | null;
  createdAt: string;
}

export interface CharacterRelationship {
  id: string;
  fromCharacterId: string;
  toCharacterId: string;
  relationship: RelationshipType | string;
  notes: string | null;
  fromChapter: number | null;
  toChapter: number | null;
  createdAt: string;
}

// Composite type returned by getCharacterContext()
export interface CharacterContext {
  character: CharacterEntity;
  activeVersion: CharacterVersion | null;
  topMemories: CharacterMemory[];
  relationships: CharacterRelationship[];
}

// New character payload (without auto-fields)
export interface NewCharacterInput {
  seriesId: string;
  name: string;
  aliases?: string[];
  role?: CharacterRole;
  firstSeenChapter?: number;
  voiceId?: string;
  voiceTraits?: Record<string, unknown>;
  notes?: string;
}

// New version payload
export interface NewVersionInput {
  characterId: string;
  chapterStart: number;
  chapterEnd?: number | null;
  appearance: Appearance;
  appearanceDiff?: string;
  cultivationLevel?: string;
}

// New memory payload
export interface NewMemoryInput {
  characterId: string;
  fact: string;
  chapterSeen: number;
  importance?: number;
  category?: MemoryCategory;
}

// Result of fuzzy match
export interface CharacterMatch {
  character: CharacterEntity;
  score: number; // 0-1, 1 = exact match
  matchedOn: 'name' | 'alias';
}

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import * as schema from '@textvideo/storage';
import type { DB } from '@textvideo/storage';
import { SettingRepository } from './setting-repo.js';
import { DEFAULT_ANGLES } from './setting-types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('SettingRepository', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let repo: SettingRepository;
  const seriesId = 'series_test';

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'setting-test-'));
    const dbPath = join(tmpDir, 'test.db');
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, {
      migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle'),
    });
    const now = new Date().toISOString();
    db.insert(schema.series)
      .values({
        id: seriesId,
        name: 'Test Series',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.delete(schema.settingReferences).run();
    db.delete(schema.settingsV2).run();
    repo = new SettingRepository(db);
  });

  // ─── Settings CRUD ───

  it('creates a root setting with defaults', () => {
    const s = repo.createSetting({
      seriesId,
      name: 'Lạc gia',
      description: 'Phủ đệ của Lạc gia, phong cách cổ trang',
      category: 'residence',
      atmosphere: 'oppressive',
    });
    expect(s.id).toMatch(/^set_/);
    expect(s.parentSettingId).toBeNull();
    expect(s.name).toBe('Lạc gia');
    expect(s.category).toBe('residence');
  });

  it('lists settings alphabetically', () => {
    repo.createSetting({ seriesId, name: 'Tửu lâu', description: '' });
    repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    repo.createSetting({ seriesId, name: 'Đại sảnh', description: '' });
    const all = repo.listSettings(seriesId);
    expect(all).toHaveLength(3);
  });

  it('updates a setting', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: 'old' });
    const updated = repo.updateSetting(s.id, { description: 'new', atmosphere: 'haunted' });
    expect(updated?.description).toBe('new');
    expect(updated?.atmosphere).toBe('haunted');
  });

  it('touchLastSeen forward-only', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '', firstSeenChapter: 1 });
    repo.touchLastSeen(s.id, 50);
    expect(repo.getSetting(s.id)!.lastSeenChapter).toBe(50);
    repo.touchLastSeen(s.id, 30);
    expect(repo.getSetting(s.id)!.lastSeenChapter).toBe(50);
  });

  // ─── Hierarchy ───

  it('creates parent-child relationship', () => {
    const parent = repo.createSetting({ seriesId, name: 'Lạc gia', description: 'Phủ đệ' });
    const child = repo.createSetting({
      seriesId,
      parentSettingId: parent.id,
      name: 'Đại sảnh Lạc gia',
      description: 'Đại sảnh chính',
    });
    expect(child.parentSettingId).toBe(parent.id);
    const children = repo.listChildren(parent.id);
    expect(children).toHaveLength(1);
    expect(children[0]?.id).toBe(child.id);
  });

  it('listRootSettings excludes children', () => {
    const root1 = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const root2 = repo.createSetting({ seriesId, name: 'Trận pháp đường', description: '' });
    repo.createSetting({ seriesId, parentSettingId: root1.id, name: 'Đại sảnh', description: '' });
    const roots = repo.listRootSettings(seriesId);
    expect(roots).toHaveLength(2);
    expect(roots.map((r) => r.id).sort()).toEqual([root1.id, root2.id].sort());
  });

  it('builds full tree', () => {
    const root = repo.createSetting({ seriesId, name: 'Lạc gia', description: 'Phủ đệ' });
    const sanh = repo.createSetting({ seriesId, parentSettingId: root.id, name: 'Đại sảnh', description: '' });
    const phong = repo.createSetting({ seriesId, parentSettingId: root.id, name: 'Phòng riêng', description: '' });
    repo.createSetting({ seriesId, parentSettingId: sanh.id, name: 'Ngai chủ', description: '' });

    const tree = repo.buildTree(seriesId);
    expect(tree).toHaveLength(1);
    const rootNode = tree[0]!;
    expect(rootNode.children).toHaveLength(2);
    const sanhNode = rootNode.children.find((c) => c.id === sanh.id)!;
    expect(sanhNode.children).toHaveLength(1);
    expect(sanhNode.children[0]?.name).toBe('Ngai chủ');
    const phongNode = rootNode.children.find((c) => c.id === phong.id)!;
    expect(phongNode.children).toHaveLength(0);
  });

  it('getAncestors returns root → parent chain (excluding self)', () => {
    const root = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const mid = repo.createSetting({ seriesId, parentSettingId: root.id, name: 'Đại sảnh', description: '' });
    const leaf = repo.createSetting({ seriesId, parentSettingId: mid.id, name: 'Ngai chủ', description: '' });

    const anc = repo.getAncestors(leaf.id);
    expect(anc.map((a) => a.id)).toEqual([root.id, mid.id]);
  });

  it('setParent prevents self-parent', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const result = repo.setParent(s.id, s.id);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/self/i);
  });

  it('setParent prevents cycle', () => {
    const a = repo.createSetting({ seriesId, name: 'A', description: '' });
    const b = repo.createSetting({ seriesId, parentSettingId: a.id, name: 'B', description: '' });
    const c = repo.createSetting({ seriesId, parentSettingId: b.id, name: 'C', description: '' });
    // try: A → C  (would create A→C→B→A cycle since C is descendant of A via B)
    const result = repo.setParent(a.id, c.id);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/cycle/i);
  });

  it('setParent allows valid reparent', () => {
    const a = repo.createSetting({ seriesId, name: 'A', description: '' });
    const b = repo.createSetting({ seriesId, name: 'B', description: '' });
    const c = repo.createSetting({ seriesId, parentSettingId: a.id, name: 'C', description: '' });
    // move C from A to B
    const result = repo.setParent(c.id, b.id);
    expect(result.ok).toBe(true);
    expect(repo.getSetting(c.id)!.parentSettingId).toBe(b.id);
  });

  it('setParent to null promotes to root', () => {
    const a = repo.createSetting({ seriesId, name: 'A', description: '' });
    const b = repo.createSetting({ seriesId, parentSettingId: a.id, name: 'B', description: '' });
    const result = repo.setParent(b.id, null);
    expect(result.ok).toBe(true);
    expect(repo.getSetting(b.id)!.parentSettingId).toBeNull();
  });

  // ─── Cascade delete ───

  it('deleteSetting cascades to children', () => {
    const root = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const child = repo.createSetting({ seriesId, parentSettingId: root.id, name: 'Đại sảnh', description: '' });
    repo.deleteSetting(root.id);
    expect(repo.getSetting(root.id)).toBeNull();
    expect(repo.getSetting(child.id)).toBeNull(); // FK cascade
  });

  // ─── Fuzzy resolve ───

  it('resolves setting mention by name', () => {
    repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    repo.createSetting({ seriesId, name: 'Đại sảnh', description: '' });
    const m = repo.resolveMention(seriesId, 'Lac gia');
    expect(m?.matchedOn).toBe('name');
  });

  it('returns null below threshold', () => {
    repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const m = repo.resolveMention(seriesId, 'Hoàn toàn khác');
    expect(m).toBeNull();
  });

  it('bulk resolve', () => {
    repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    repo.createSetting({ seriesId, name: 'Đại sảnh', description: '' });
    const map = repo.resolveMentionsBatch(seriesId, ['Lạc gia', 'Đại sảnh', 'Vô danh']);
    expect(map.get('Lạc gia')).not.toBeNull();
    expect(map.get('Đại sảnh')).not.toBeNull();
    expect(map.get('Vô danh')).toBeNull();
  });

  // ─── References (5 angles + variants) ───

  it('createReference creates a pending reference', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const r = repo.createReference({ settingId: s.id, angle: 'wide' });
    expect(r.id).toMatch(/^ref_/);
    expect(r.angle).toBe('wide');
    expect(r.variant).toBeNull();
    expect(r.status).toBe('pending');
  });

  it('ensureDefaultAngles creates 5 angles idempotently', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const refs1 = repo.ensureDefaultAngles(s.id);
    expect(refs1).toHaveLength(DEFAULT_ANGLES.length);
    // call again — should not duplicate
    const refs2 = repo.ensureDefaultAngles(s.id);
    expect(refs2).toHaveLength(DEFAULT_ANGLES.length);
    const angles = refs2.map((r) => r.angle).sort();
    expect(angles).toEqual([...DEFAULT_ANGLES].sort());
  });

  it('findReference distinguishes base vs variant', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    repo.createReference({ settingId: s.id, angle: 'wide' });
    repo.createReference({ settingId: s.id, angle: 'wide', variant: 'rain' });
    repo.createReference({ settingId: s.id, angle: 'wide', variant: 'sunset' });

    expect(repo.findReference(s.id, 'wide', null)?.variant).toBeNull();
    expect(repo.findReference(s.id, 'wide', 'rain')?.variant).toBe('rain');
    expect(repo.findReference(s.id, 'wide', 'fire')).toBeNull(); // not created
  });

  it('pickBestReference falls back base → any', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const baseWide = repo.createReference({ settingId: s.id, angle: 'wide' });

    // exact (variant=fire) → not exist → fall back to base wide
    expect(repo.pickBestReference(s.id, 'wide', 'fire')?.id).toBe(baseWide.id);
    // angle=gate not exist → fall back to ANY ref (baseWide)
    expect(repo.pickBestReference(s.id, 'gate', null)?.id).toBe(baseWide.id);
    // empty setting
    const s2 = repo.createSetting({ seriesId, name: 'Empty', description: '' });
    expect(repo.pickBestReference(s2.id, 'wide')).toBeNull();
  });

  it('setReferenceImage sets path + status to ready', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const r = repo.createReference({ settingId: s.id, angle: 'wide' });
    repo.setReferenceImage(r.id, '/path/wide.png', 42);
    const after = repo.getReference(r.id)!;
    expect(after.imagePath).toBe('/path/wide.png');
    expect(after.seed).toBe(42);
    expect(after.status).toBe('ready');
  });

  it('deleteReference removes single ref', () => {
    const s = repo.createSetting({ seriesId, name: 'Lạc gia', description: '' });
    const r1 = repo.createReference({ settingId: s.id, angle: 'wide' });
    const r2 = repo.createReference({ settingId: s.id, angle: 'gate' });
    repo.deleteReference(r1.id);
    expect(repo.getReference(r1.id)).toBeNull();
    expect(repo.getReference(r2.id)).not.toBeNull();
  });

  // ─── Aggregate context ───

  it('getContext bundles setting + ancestors + references', () => {
    const root = repo.createSetting({ seriesId, name: 'Lạc gia', description: 'Phủ đệ' });
    const mid = repo.createSetting({ seriesId, parentSettingId: root.id, name: 'Đại sảnh', description: '' });
    const leaf = repo.createSetting({ seriesId, parentSettingId: mid.id, name: 'Ngai chủ', description: '' });
    repo.ensureDefaultAngles(leaf.id);

    const ctx = repo.getContext(leaf.id);
    expect(ctx).not.toBeNull();
    expect(ctx!.setting.name).toBe('Ngai chủ');
    expect(ctx!.parent?.id).toBe(mid.id);
    expect(ctx!.ancestors.map((a) => a.name)).toEqual(['Lạc gia', 'Đại sảnh']);
    expect(ctx!.references).toHaveLength(DEFAULT_ANGLES.length);
  });

  it('getContext for null returns null', () => {
    expect(repo.getContext('nonexistent')).toBeNull();
  });
});

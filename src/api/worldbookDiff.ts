import { diffChars, diffLines } from 'diff';
import type { WorldInfoData, WorldInfoEntry } from './lorebook';

/**
 * 世界书对比引擎（纯函数，无宿主依赖）
 * - 条目智能匹配：唯一标题 → 唯一触发词集合 → 唯一正文 → 相似度
 * - 全字段对比：正文 / 关键词 / 启停 / 蓝绿灯(常驻·向量化) / 顺序 / 位置深度 / 概率 / 递归 / 分组 等
 * - 正文：单行做字符级高亮，多行做行级 diff 并折叠相同上下文
 */

export type EntryStatus = 'added' | 'modified' | 'removed' | 'unchanged';

/** 采用新版状态（默认，等同原生覆盖） / 保留旧版状态 */
export type EntryChoice = 'new' | 'old';

export interface DiffTextSegment {
  text: string;
  kind: 'same' | 'add' | 'del';
}

export interface DiffDisplayLine {
  kind: 'same' | 'add' | 'del' | 'gap';
  text?: string;
  count?: number;
}

export type FieldKind =
  | 'text'
  | 'list'
  | 'boolean'
  | 'number'
  | 'enum'
  | 'content'
  | 'nullableBoolean'
  | 'nullableNumber';

export interface FieldChange {
  field: string;
  label: string;
  kind: FieldKind;
  before: unknown;
  after: unknown;
  beforeText: string;
  afterText: string;
  /** 列表字段：新增 / 移除的项 */
  addedItems?: string[];
  removedItems?: string[];
  /** 正文：字符级片段（单行）或折叠后的行级 diff（多行） */
  inlineSegments?: DiffTextSegment[];
  lines?: DiffDisplayLine[];
  contentAddedLines?: number;
  contentRemovedLines?: number;
}

export interface EntryDiff {
  key: string;
  status: EntryStatus;
  title: string;
  oldUid?: number;
  newUid?: number;
  oldEntry?: WorldInfoEntry;
  newEntry?: WorldInfoEntry;
  changes: FieldChange[];
  /** 合并时的取舍：new = 采用新版状态，old = 保留旧版状态 */
  choice: EntryChoice;
  matchReason?: string;
}

export interface WorldBookDiffStats {
  added: number;
  modified: number;
  removed: number;
  unchanged: number;
}

export interface WorldBookDiffResult {
  entries: EntryDiff[];
  stats: WorldBookDiffStats;
  identical: boolean;
}

interface FieldMeta {
  field: string;
  label: string;
  kind: FieldKind;
  options?: Record<string, string>;
  suffix?: string;
  invert?: boolean;
  optional?: boolean;
}

const POSITION_OPTIONS: Record<string, string> = {
  '0': '角色定义前 (↑Char)',
  '1': '角色定义后 (↓Char)',
  '2': '作者注释前 (↑AN)',
  '3': '作者注释后 (↓AN)',
  '4': '按深度插入 @D',
  '5': '示例消息前 (↑EM)',
  '6': '示例消息后 (↓EM)',
  '7': '锚点 (Outlet)',
};

const LOGIC_OPTIONS: Record<string, string> = {
  '0': '包含任意',
  '1': '排除全部',
  '2': '排除任意',
  '3': '同时包含全部',
};

const ROLE_OPTIONS: Record<string, string> = {
  '0': '系统',
  '1': '用户',
  '2': 'AI',
};

export function positionLabel(value: unknown): string {
  const key = value === null || value === undefined || value === '' ? '0' : String(value);
  return POSITION_OPTIONS[key] ?? `位置 ${key}`;
}

const FIELD_META: FieldMeta[] = [
  { field: 'content', label: '正文', kind: 'content' },
  { field: 'comment', label: '标题', kind: 'text' },
  { field: 'key', label: '触发词', kind: 'list' },
  { field: 'keysecondary', label: '次要词', kind: 'list' },
  { field: 'constant', label: '常驻 (蓝灯)', kind: 'boolean' },
  { field: 'disable', label: '启用状态', kind: 'boolean', invert: true },
  { field: 'vectorized', label: '向量化 (紫灯)', kind: 'boolean' },
  { field: 'order', label: '顺序', kind: 'number' },
  { field: 'position', label: '插入位置', kind: 'enum', options: POSITION_OPTIONS },
  { field: 'depth', label: '插入深度', kind: 'number' },
  { field: 'role', label: '深度角色', kind: 'enum', options: ROLE_OPTIONS },
  { field: 'probability', label: '触发概率', kind: 'number', suffix: '%' },
  { field: 'useProbability', label: '使用概率', kind: 'boolean' },
  { field: 'selective', label: '选择性匹配', kind: 'boolean' },
  { field: 'selectiveLogic', label: '次要词逻辑', kind: 'enum', options: LOGIC_OPTIONS },
  { field: 'excludeRecursion', label: '排除递归', kind: 'boolean' },
  { field: 'preventRecursion', label: '阻止递归', kind: 'boolean' },
  { field: 'delayUntilRecursion', label: '延迟递归', kind: 'text' },
  { field: 'group', label: '包含组', kind: 'text' },
  { field: 'groupOverride', label: '组内优先', kind: 'boolean' },
  { field: 'groupWeight', label: '组权重', kind: 'number' },
  { field: 'scanDepth', label: '扫描深度', kind: 'nullableNumber' },
  { field: 'caseSensitive', label: '区分大小写', kind: 'nullableBoolean' },
  { field: 'matchWholeWords', label: '全词匹配', kind: 'nullableBoolean' },
  { field: 'useGroupScoring', label: '组评分', kind: 'nullableBoolean' },
  { field: 'automationId', label: '自动化 ID', kind: 'text' },
  { field: 'sticky', label: '粘性', kind: 'nullableNumber' },
  { field: 'cooldown', label: '冷却', kind: 'nullableNumber' },
  { field: 'delay', label: '延迟', kind: 'nullableNumber' },
  { field: 'outletName', label: '锚点名称', kind: 'text' },
  { field: 'triggers', label: '触发类型', kind: 'list' },
  { field: 'ignoreBudget', label: '忽略预算', kind: 'boolean' },
  { field: 'displayIndex', label: '显示顺序', kind: 'number', optional: true },
  { field: 'display_group', label: '显示分组', kind: 'text' },
  { field: 'matchPersonaDescription', label: '匹配人设描述', kind: 'boolean' },
  { field: 'matchCharacterDescription', label: '匹配角色描述', kind: 'boolean' },
  { field: 'matchCharacterPersonality', label: '匹配角色性格', kind: 'boolean' },
  { field: 'matchCharacterDepthPrompt', label: '匹配角色深度提示', kind: 'boolean' },
  { field: 'matchScenario', label: '匹配场景', kind: 'boolean' },
  { field: 'matchCreatorNotes', label: '匹配作者注释', kind: 'boolean' },
  { field: 'characterFilterNames', label: '角色过滤 (名称)', kind: 'list' },
  { field: 'characterFilterTags', label: '角色过滤 (标签)', kind: 'list' },
  { field: 'characterFilterExclude', label: '角色过滤取反', kind: 'boolean' },
];

const KNOWN_FIELDS = new Set<string>([
  ...FIELD_META.map(m => m.field),
  'uid',
  'extensions',
  'addMemo',
  'originalData',
]);

const FIELD_DEFAULTS: Record<string, unknown> = {
  comment: '',
  content: '',
  key: [],
  keysecondary: [],
  constant: false,
  disable: false,
  vectorized: false,
  selective: true,
  selectiveLogic: 0,
  order: 100,
  position: 0,
  depth: 4,
  role: 0,
  probability: 100,
  useProbability: true,
  excludeRecursion: false,
  preventRecursion: false,
  delayUntilRecursion: false,
  group: '',
  groupOverride: false,
  groupWeight: 100,
  scanDepth: null,
  caseSensitive: null,
  matchWholeWords: null,
  useGroupScoring: null,
  automationId: '',
  sticky: null,
  cooldown: null,
  delay: null,
  outletName: '',
  triggers: [],
  ignoreBudget: false,
  display_group: '',
  matchPersonaDescription: false,
  matchCharacterDescription: false,
  matchCharacterPersonality: false,
  matchCharacterDepthPrompt: false,
  matchScenario: false,
  matchCreatorNotes: false,
  characterFilterNames: [],
  characterFilterTags: [],
  characterFilterExclude: false,
};

// ---------------------------------------------------------------------------
// 规范化与取值
// ---------------------------------------------------------------------------

function toStrArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(v => String(v ?? '')).filter(v => v.length > 0);
  if (typeof value === 'string') {
    // 兼容少数把 key 存成逗号分隔字符串的旧格式
    return value
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }
  return [];
}

function rawValue(entry: WorldInfoEntry | undefined, field: string): unknown {
  if (!entry) return undefined;
  return (entry as Record<string, unknown>)[field];
}

function normalizedValue(entry: WorldInfoEntry | undefined, meta: FieldMeta): unknown {
  const raw = rawValue(entry, meta.field);
  switch (meta.kind) {
    case 'list':
      return toStrArray(raw);
    case 'boolean':
      return Boolean(raw ?? FIELD_DEFAULTS[meta.field] ?? false);
    case 'nullableBoolean':
      return raw === null || raw === undefined ? null : Boolean(raw);
    case 'number':
    case 'nullableNumber': {
      if (raw === null || raw === undefined || raw === '') {
        return meta.kind === 'nullableNumber' ? null : (FIELD_DEFAULTS[meta.field] ?? 0);
      }
      const n = Number(raw);
      return Number.isNaN(n) ? raw : n;
    }
    case 'enum': {
      if (raw === null || raw === undefined || raw === '') return String(FIELD_DEFAULTS[meta.field] ?? 0);
      return String(raw);
    }
    case 'content':
    case 'text':
    default: {
      if (raw === null || raw === undefined) return FIELD_DEFAULTS[meta.field] ?? '';
      return typeof raw === 'string' ? raw : String(raw);
    }
  }
}

function formatValue(meta: FieldMeta, value: unknown): string {
  if (meta.kind === 'boolean') {
    const b = Boolean(value);
    if (meta.invert) return b ? '停用' : '启用';
    return b ? '是' : '否';
  }
  if (meta.kind === 'nullableBoolean') {
    if (value === null) return '跟随全局';
    return value ? '是' : '否';
  }
  if (meta.kind === 'nullableNumber') {
    if (value === null) return '跟随全局';
    return `${value}${meta.suffix ?? ''}`;
  }
  if (meta.kind === 'number') return `${value}${meta.suffix ?? ''}`;
  if (meta.kind === 'enum') return meta.options?.[String(value)] ?? String(value);
  if (meta.kind === 'list') return toStrArray(value).join('、');
  return String(value ?? '');
}

function valuesEqual(meta: FieldMeta, a: unknown, b: unknown): boolean {
  if (meta.kind === 'list') {
    const sa = [...toStrArray(a)].sort();
    const sb = [...toStrArray(b)].sort();
    if (sa.length !== sb.length) return false;
    return sa.every((v, i) => v === sb[i]);
  }
  if (meta.kind === 'number' || meta.kind === 'nullableNumber' || meta.kind === 'enum') {
    return a === b || String(a) === String(b);
  }
  return a === b;
}

// ---------------------------------------------------------------------------
// 正文 diff
// ---------------------------------------------------------------------------

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function buildContentChange(beforeRaw: unknown, afterRaw: unknown): Pick<
  FieldChange,
  'inlineSegments' | 'lines' | 'contentAddedLines' | 'contentRemovedLines'
> {
  const before = normalizeNewlines(String(beforeRaw ?? ''));
  const after = normalizeNewlines(String(afterRaw ?? ''));

  // 单行文本（含空串）：字符级内联高亮，中文体验最好
  if (!before.includes('\n') && !after.includes('\n')) {
    const parts = diffChars(before, after);
    const inlineSegments: DiffTextSegment[] = [];
    let added = 0;
    let removed = 0;
    for (const part of parts) {
      const kind: DiffTextSegment['kind'] = part.added ? 'add' : part.removed ? 'del' : 'same';
      if (kind === 'add') added += part.value.length;
      if (kind === 'del') removed += part.value.length;
      if (!part.value) continue;
      const last = inlineSegments[inlineSegments.length - 1];
      if (last && last.kind === kind) last.text += part.value;
      else inlineSegments.push({ text: part.value, kind });
    }
    return { inlineSegments, contentAddedLines: added, contentRemovedLines: removed };
  }

  const parts = diffLines(before, after);
  const rawLines: Array<{ kind: 'same' | 'add' | 'del'; text: string }> = [];
  let addedLines = 0;
  let removedLines = 0;

  for (const part of parts) {
    const kind: 'same' | 'add' | 'del' = part.added ? 'add' : part.removed ? 'del' : 'same';
    const chunks = part.value.split('\n');
    if (chunks.length > 0 && chunks[chunks.length - 1] === '') chunks.pop();
    for (const chunk of chunks) {
      rawLines.push({ kind, text: chunk });
      if (kind === 'add') addedLines++;
      if (kind === 'del') removedLines++;
    }
  }

  // 折叠连续相同行，只保留变更行上下 context 行
  const context = 2;
  const keep = new Array<boolean>(rawLines.length).fill(false);
  rawLines.forEach((line, idx) => {
    if (line.kind === 'same') return;
    for (let i = Math.max(0, idx - context); i <= Math.min(rawLines.length - 1, idx + context); i++) {
      keep[i] = true;
    }
  });

  const lines: DiffDisplayLine[] = [];
  let gapCount = 0;
  const flushGap = () => {
    if (gapCount > 0) {
      lines.push({ kind: 'gap', count: gapCount });
      gapCount = 0;
    }
  };
  rawLines.forEach((line, idx) => {
    if (keep[idx]) {
      flushGap();
      lines.push({ kind: line.kind, text: line.text });
    } else {
      gapCount++;
    }
  });
  flushGap();

  return { lines, contentAddedLines: addedLines, contentRemovedLines: removedLines };
}

// ---------------------------------------------------------------------------
// 条目匹配
// ---------------------------------------------------------------------------

function normalizeComment(entry: WorldInfoEntry | undefined): string {
  return String(rawValue(entry, 'comment') ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function keySignature(entry: WorldInfoEntry | undefined): string {
  return toStrArray(rawValue(entry, 'key'))
    .map(k => k.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('\u0001');
}

function contentOf(entry: WorldInfoEntry | undefined): string {
  return String(rawValue(entry, 'content') ?? '');
}

function diceFromSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const v of a) if (b.has(v)) inter++;
  return (2 * inter) / (a.size + b.size);
}

function bigramSet(text: string): Set<string> {
  const set = new Set<string>();
  const s = text.replace(/\s+/g, '');
  if (s.length < 2) {
    if (s.length === 1) set.add(s);
    return set;
  }
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function trigramSet(text: string): Set<string> {
  const set = new Set<string>();
  const s = text.slice(0, 6000);
  if (s.length < 3) {
    if (s.length > 0) set.add(s);
    return set;
  }
  for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  return set;
}

function similarityScore(oldEntry: WorldInfoEntry, newEntry: WorldInfoEntry): number {
  const oldKeys = new Set(keySignature(oldEntry).split('\u0001').filter(Boolean));
  const newKeys = new Set(keySignature(newEntry).split('\u0001').filter(Boolean));
  const keySim = diceFromSets(oldKeys, newKeys);

  const oldComment = normalizeComment(oldEntry);
  const newComment = normalizeComment(newEntry);
  let commentSim = 0;
  if (oldComment && newComment) {
    commentSim = oldComment === newComment ? 1 : diceFromSets(bigramSet(oldComment), bigramSet(newComment));
  }

  const oldContent = contentOf(oldEntry);
  const newContent = contentOf(newEntry);
  let contentSim = 0;
  if (oldContent && newContent) {
    contentSim =
      oldContent === newContent ? 1 : diceFromSets(trigramSet(oldContent), trigramSet(newContent));
  }

  let score = keySim * 0.42 + commentSim * 0.28 + contentSim * 0.3;
  if (Number(oldEntry.uid) === Number(newEntry.uid)) score += 0.04;
  return Math.min(score, 1);
}

function sortEntries(data: WorldInfoData | null | undefined): WorldInfoEntry[] {
  const list = Object.values(data?.entries ?? {}).filter(
    (e): e is WorldInfoEntry => Boolean(e) && typeof e === 'object',
  );
  return list.sort((a, b) => {
    const da = typeof a.displayIndex === 'number' ? a.displayIndex : a.uid;
    const db = typeof b.displayIndex === 'number' ? b.displayIndex : b.uid;
    return da - db || a.uid - b.uid;
  });
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

export function computeWorldBookDiff(
  existing: WorldInfoData | null | undefined,
  incoming: WorldInfoData | null | undefined,
): WorldBookDiffResult {
  const oldList = sortEntries(existing);
  const newList = sortEntries(incoming);

  const matchedOld = new Array<boolean>(oldList.length).fill(false);
  const matchedNew = new Array<boolean>(newList.length).fill(false);
  /** newIndex -> { oldIndex, reason } */
  const pairs = new Map<number, { oldIndex: number; reason: string }>();

  const uniquePass = (
    sigFn: (e: WorldInfoEntry) => string,
    reason: string,
    requireNonEmpty = true,
  ) => {
    const oldBuckets = new Map<string, number[]>();
    const newBuckets = new Map<string, number[]>();
    oldList.forEach((e, i) => {
      if (matchedOld[i]) return;
      const sig = sigFn(e);
      if (requireNonEmpty && !sig) return;
      const arr = oldBuckets.get(sig);
      if (arr) arr.push(i);
      else oldBuckets.set(sig, [i]);
    });
    newList.forEach((e, i) => {
      if (matchedNew[i]) return;
      const sig = sigFn(e);
      if (requireNonEmpty && !sig) return;
      const arr = newBuckets.get(sig);
      if (arr) arr.push(i);
      else newBuckets.set(sig, [i]);
    });
    for (const [sig, oldIdxs] of oldBuckets) {
      if (oldIdxs.length !== 1) continue;
      const newIdxs = newBuckets.get(sig);
      if (!newIdxs || newIdxs.length !== 1) continue;
      const oi = oldIdxs[0];
      const ni = newIdxs[0];
      if (matchedOld[oi] || matchedNew[ni]) continue;
      matchedOld[oi] = true;
      matchedNew[ni] = true;
      pairs.set(ni, { oldIndex: oi, reason });
    }
  };

  uniquePass(e => normalizeComment(e), '标题相同');
  uniquePass(e => keySignature(e), '触发词相同');
  uniquePass(e => contentOf(e).trim(), '正文相同');

  // 相似度匹配剩余条目
  const candidates: Array<{ oi: number; ni: number; score: number }> = [];
  for (let oi = 0; oi < oldList.length; oi++) {
    if (matchedOld[oi]) continue;
    for (let ni = 0; ni < newList.length; ni++) {
      if (matchedNew[ni]) continue;
      const score = similarityScore(oldList[oi], newList[ni]);
      if (score >= 0.5) candidates.push({ oi, ni, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const c of candidates) {
    if (matchedOld[c.oi] || matchedNew[c.ni]) continue;
    matchedOld[c.oi] = true;
    matchedNew[c.ni] = true;
    pairs.set(c.ni, { oldIndex: c.oi, reason: '内容相近' });
  }

  const diffEntries: EntryDiff[] = [];

  const buildFieldChanges = (oldEntry: WorldInfoEntry, newEntry: WorldInfoEntry): FieldChange[] => {
    const changes: FieldChange[] = [];
    for (const meta of FIELD_META) {
      const beforeRaw = rawValue(oldEntry, meta.field);
      const afterRaw = rawValue(newEntry, meta.field);
      // 可选字段（如 displayIndex）仅在两侧都有值时比较，避免默认值噪声
      if (meta.optional && (beforeRaw === undefined || afterRaw === undefined)) continue;
      const before = normalizedValue(oldEntry, meta);
      const after = normalizedValue(newEntry, meta);
      if (valuesEqual(meta, before, after)) continue;

      const change: FieldChange = {
        field: meta.field,
        label: meta.label,
        kind: meta.kind,
        before,
        after,
        beforeText: formatValue(meta, before),
        afterText: formatValue(meta, after),
      };

      if (meta.kind === 'list') {
        const oldSet = new Set(toStrArray(before));
        const newSet = new Set(toStrArray(after));
        change.addedItems = [...newSet].filter(x => !oldSet.has(x));
        change.removedItems = [...oldSet].filter(x => !newSet.has(x));
      } else if (meta.kind === 'content') {
        Object.assign(change, buildContentChange(before, after));
      }
      changes.push(change);
    }

    // 未登记字段兜底对比，确保任何自定义字段都不会被漏掉
    const extraKeys = new Set<string>([...Object.keys(oldEntry), ...Object.keys(newEntry)]);
    for (const key of extraKeys) {
      if (KNOWN_FIELDS.has(key)) continue;
      const a = (oldEntry as Record<string, unknown>)[key];
      const b = (newEntry as Record<string, unknown>)[key];
      const sa = JSON.stringify(a ?? null);
      const sb = JSON.stringify(b ?? null);
      if (sa === sb) continue;
      changes.push({
        field: key,
        label: `其他字段 (${key})`,
        kind: 'text',
        before: a,
        after: b,
        beforeText: sa,
        afterText: sb,
      });
    }
    return changes;
  };

  // 按新书顺序输出（修改 / 新增 / 未变），最后追加删除项
  newList.forEach((newEntry, ni) => {
    const pair = pairs.get(ni);
    if (pair) {
      const oldEntry = oldList[pair.oldIndex];
      const changes = buildFieldChanges(oldEntry, newEntry);
      diffEntries.push({
        key: `m:${oldEntry.uid}->${newEntry.uid}`,
        status: changes.length > 0 ? 'modified' : 'unchanged',
        title: String(newEntry.comment || oldEntry.comment || `#${newEntry.uid}`),
        oldUid: oldEntry.uid,
        newUid: newEntry.uid,
        oldEntry,
        newEntry,
        changes,
        choice: 'new',
        matchReason: pair.reason,
      });
    } else {
      diffEntries.push({
        key: `a:${newEntry.uid}`,
        status: 'added',
        title: String(newEntry.comment || `#${newEntry.uid}`),
        newUid: newEntry.uid,
        newEntry,
        changes: [],
        choice: 'new',
      });
    }
  });

  oldList.forEach((oldEntry, oi) => {
    if (matchedOld[oi]) return;
    diffEntries.push({
      key: `r:${oldEntry.uid}`,
      status: 'removed',
      title: String(oldEntry.comment || `#${oldEntry.uid}`),
      oldUid: oldEntry.uid,
      oldEntry,
      changes: [],
      choice: 'new',
    });
  });

  const stats: WorldBookDiffStats = { added: 0, modified: 0, removed: 0, unchanged: 0 };
  for (const e of diffEntries) stats[e.status]++;

  return {
    entries: diffEntries,
    stats,
    identical: stats.added === 0 && stats.modified === 0 && stats.removed === 0,
  };
}

/**
 * 根据逐条选择生成最终写入的世界书数据。
 * choice = 'new'（默认）等价于原生整本覆盖；choice = 'old' 保留旧版该条目状态。
 */
export function buildMergedWorldBook(
  existing: WorldInfoData | null | undefined,
  incoming: WorldInfoData,
  entries: EntryDiff[],
): WorldInfoData {
  const picked: Array<{ entry: WorldInfoEntry; preferredUid: number; from: 'new' | 'old' }> = [];

  for (const diff of entries) {
    if (diff.status === 'unchanged') {
      const e = diff.newEntry ?? diff.oldEntry;
      if (e) picked.push({ entry: e, preferredUid: e.uid, from: 'new' });
      continue;
    }
    if (diff.status === 'added') {
      if (diff.choice === 'new' && diff.newEntry) {
        picked.push({ entry: diff.newEntry, preferredUid: diff.newEntry.uid, from: 'new' });
      }
      continue;
    }
    if (diff.status === 'removed') {
      if (diff.choice === 'old' && diff.oldEntry) {
        picked.push({ entry: diff.oldEntry, preferredUid: diff.oldEntry.uid, from: 'old' });
      }
      continue;
    }
    // modified
    if (diff.choice === 'old' && diff.oldEntry) {
      picked.push({ entry: diff.oldEntry, preferredUid: diff.oldEntry.uid, from: 'old' });
    } else if (diff.newEntry) {
      picked.push({ entry: diff.newEntry, preferredUid: diff.newEntry.uid, from: 'new' });
    }
  }

  const usedUids = new Set<number>();
  const assignUid = (preferred: number): number => {
    let uid = Number.isFinite(preferred) ? Math.trunc(preferred) : 0;
    if (uid < 0 || usedUids.has(uid)) {
      uid = 0;
      while (usedUids.has(uid)) uid++;
    }
    usedUids.add(uid);
    return uid;
  };

  const finalEntries: Record<string, WorldInfoEntry> = {};
  for (const item of picked) {
    const clone = JSON.parse(JSON.stringify(item.entry)) as WorldInfoEntry;
    const uid = assignUid(item.preferredUid);
    clone.uid = uid;
    finalEntries[String(uid)] = clone;
  }

  const base: Record<string, unknown> = JSON.parse(JSON.stringify(incoming ?? {}));
  base.entries = finalEntries;
  // 旧书特有的顶层字段（非 entries / originalData）尽量保留
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (k === 'entries' || k === 'originalData') continue;
      if (!(k in base)) base[k] = JSON.parse(JSON.stringify(v));
    }
  }
  return base as WorldInfoData;
}

/**
 * 统计选择后的最终结果：将采用新版 / 保留旧版 / 删除 的条目数
 */
export function summarizeChoices(entries: EntryDiff[]): {
  willUpdate: number;
  willKeepOld: number;
  willAdd: number;
  willRemove: number;
  willKeepRemoved: number;
} {
  let willUpdate = 0;
  let willKeepOld = 0;
  let willAdd = 0;
  let willRemove = 0;
  let willKeepRemoved = 0;
  for (const e of entries) {
    if (e.status === 'modified') {
      if (e.choice === 'new') willUpdate++;
      else willKeepOld++;
    } else if (e.status === 'added') {
      if (e.choice === 'new') willAdd++;
    } else if (e.status === 'removed') {
      if (e.choice === 'new') willRemove++;
      else willKeepRemoved++;
    }
  }
  return { willUpdate, willKeepOld, willAdd, willRemove, willKeepRemoved };
}

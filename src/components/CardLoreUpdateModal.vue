<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  cardLoreUpdateState as st,
  cancelCardLoreUpdate,
  applyCardLoreUpdate,
  setCardLoreFilter,
  setEntryChoice,
  setAllEntryChoices,
} from '@/state/cardLoreUpdate';
import { ui } from '@/state/ui';
import {
  summarizeChoices,
  positionLabel,
  type EntryDiff,
  type EntryStatus,
} from '@/api/worldbookDiff';

const entries = computed<EntryDiff[]>(() => st.diff?.entries ?? []);

const changedCount = computed(() => {
  const d = st.diff;
  return d ? d.stats.added + d.stats.modified + d.stats.removed : 0;
});

const filteredEntries = computed<EntryDiff[]>(() => {
  const list = entries.value;
  if (st.filter === 'all') return list;
  if (st.filter === 'changed') return list.filter(e => e.status !== 'unchanged');
  return list.filter(e => e.status === st.filter);
});

const summary = computed(() => summarizeChoices(entries.value));

const hasChanges = computed(() => {
  if (!st.diff || st.diff.identical) return false;
  return changedCount.value > 0;
});

const activeKey = ref('');
const scrollRef = ref<HTMLElement | null>(null);

const currentIndex = computed(() => {
  const list = filteredEntries.value;
  const idx = list.findIndex(e => e.key === activeKey.value);
  return idx >= 0 ? idx : 0;
});

const currentEntry = computed<EntryDiff | null>(() => filteredEntries.value[currentIndex.value] ?? null);

watch(
  filteredEntries,
  list => {
    if (!list.some(e => e.key === activeKey.value)) {
      activeKey.value = list[0]?.key ?? '';
    }
  },
  { immediate: true },
);

watch(
  () => st.visible,
  visible => {
    if (visible) activeKey.value = '';
  },
);

watch(activeKey, () => {
  void nextTick(() => {
    if (scrollRef.value) scrollRef.value.scrollTop = 0;
  });
});

function selectEntry(key: string): void {
  if (key && key !== activeKey.value) activeKey.value = key;
}

function go(delta: number): void {
  const list = filteredEntries.value;
  if (list.length === 0) return;
  const next = Math.min(list.length - 1, Math.max(0, currentIndex.value + delta));
  const target = list[next];
  if (target && target.key !== activeKey.value) activeKey.value = target.key;
}

let touchStartX = 0;
let touchStartY = 0;

function onTouchStart(e: TouchEvent): void {
  const t = e.touches?.[0];
  if (!t) return;
  touchStartX = t.clientX;
  touchStartY = t.clientY;
}

function onTouchEnd(e: TouchEvent): void {
  const t = e.changedTouches?.[0];
  if (!t) return;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  // 只响应明显的横向滑动，避免与纵向滚动/选择文字冲突
  if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
  if (dx < 0) go(1);
  else go(-1);
}

const sourceLabel = computed(() => {
  if (st.source === 'native') return '酒馆原生导入';
  if (st.source === 'tavern-helper') return '替换角色卡触发';
  if (st.source === 'tauri-conflict') return '角色卡更新检测';
  return '手动对比';
});

const applyLabel = computed(() => {
  if (!st.diff) return '应用更改';
  const s = summary.value;
  const total = s.willAdd + s.willUpdate + s.willKeepOld + s.willRemove + s.willKeepRemoved;
  return total > 0 ? `应用更改（${total} 项）` : '应用更改';
});

const statItems = computed(() => {
  const d = st.diff;
  if (!d) return [];
  return [
    { key: 'changed', label: '变更', num: changedCount.value, tone: 'accent' },
    { key: 'modified', label: '修改', num: d.stats.modified, tone: 'modify' },
    { key: 'added', label: '新增', num: d.stats.added, tone: 'add' },
    { key: 'removed', label: '删除', num: d.stats.removed, tone: 'remove' },
    { key: 'unchanged', label: '未变', num: d.stats.unchanged, tone: 'same' },
  ] as const;
});

function statusLabel(status: EntryStatus): string {
  switch (status) {
    case 'added':
      return '新增';
    case 'modified':
      return '修改';
    case 'removed':
      return '删除';
    default:
      return '未变';
  }
}

function posText(pos: unknown): string {
  return positionLabel(pos);
}

function entryConfigSummary(e: EntryDiff): string[] {
  const entry = e.newEntry || e.oldEntry;
  if (!entry) return [];
  const parts: string[] = [];
  if (entry.constant) parts.push('常驻 · 蓝灯');
  else if (entry.vectorized) parts.push('向量化 · 紫灯');
  else parts.push('关键词触发 · 绿灯');
  if (entry.disable) parts.push('已停用');
  parts.push(`顺序 ${entry.order ?? 100}`);
  parts.push(posText(entry.position));
  if (Number(entry.position) === 4) parts.push(`深度 ${entry.depth ?? 4}`);
  if (typeof entry.probability === 'number' && entry.probability !== 100) parts.push(`概率 ${entry.probability}%`);
  return parts;
}

function entryKeys(e: EntryDiff): string[] {
  const entry = e.newEntry || e.oldEntry;
  const keys = entry?.key;
  return Array.isArray(keys) ? keys.filter(Boolean) : [];
}

function entryContent(e: EntryDiff): string {
  const entry = e.newEntry || e.oldEntry;
  return String(entry?.content || '');
}

function onMaskClick(): void {
  if (st.applying) return;
  cancelCardLoreUpdate();
}
</script>

<template>
  <Transition name="clu-fade">
    <div v-if="st.visible" class="clu-mask" data-tt-mobile-surface="backdrop" @click.self="onMaskClick">
      <div class="clu-sheet" role="dialog" aria-modal="true" data-tt-mobile-surface="fullscreen-window">
        <div class="clu-grabber"><span></span></div>

        <header class="clu-head">
          <div class="clu-head-main">
            <div class="clu-head-icon"><i class="fa-solid fa-layer-group"></i></div>
            <div class="clu-head-text">
              <div class="clu-title">角色卡世界书更新</div>
              <div class="clu-subtitle">
                <span class="clu-book-name">{{ st.bookName }}</span>
                <span class="clu-dot">·</span>
                <span>{{ sourceLabel }}</span>
                <template v-if="st.characterName">
                  <span class="clu-dot">·</span>
                  <span>{{ st.characterName }}</span>
                </template>
              </div>
            </div>
          </div>
          <button class="clu-close" :disabled="st.applying" aria-label="关闭" @click="cancelCardLoreUpdate">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </header>

        <div v-if="st.loading" class="clu-state">
          <i class="fa-solid fa-circle-notch fa-spin clu-state-icon"></i>
          <div class="clu-state-title">正在读取当前世界书…</div>
          <div class="clu-state-desc">马上为你生成差异对比</div>
        </div>

        <div v-else-if="st.error" class="clu-state">
          <i class="fa-solid fa-circle-exclamation clu-state-icon error"></i>
          <div class="clu-state-title">无法对比</div>
          <div class="clu-state-desc">{{ st.error }}</div>
          <button class="clu-btn ghost" @click="cancelCardLoreUpdate">关闭</button>
        </div>

        <div v-else-if="st.diff && st.diff.identical" class="clu-state">
          <i class="fa-solid fa-circle-check clu-state-icon ok"></i>
          <div class="clu-state-title">内容完全一致</div>
          <div class="clu-state-desc">新版世界书与当前世界书没有任何差异，无需更新。</div>
          <button class="clu-btn primary" @click="cancelCardLoreUpdate">好的</button>
        </div>

        <template v-else-if="st.diff">
          <section class="clu-stats">
            <button
              v-for="s in statItems"
              :key="s.key"
              class="clu-stat"
              :class="[`tone-${s.tone}`, { active: st.filter === s.key }]"
              @click="setCardLoreFilter(s.key)"
            >
              <span class="clu-stat-num">{{ s.num }}</span>
              <span class="clu-stat-label">{{ s.label }}</span>
            </button>
          </section>

          <div class="clu-toolbar">
            <div class="clu-tool-left">
              <i class="fa-solid fa-list-ul"></i>
              <span>{{ filteredEntries.length }} 条</span>
            </div>
            <div class="clu-tool-actions">
              <button class="clu-link-btn" @click="setAllEntryChoices('new')">全用新版</button>
              <span class="clu-sep">·</span>
              <button class="clu-link-btn" @click="setAllEntryChoices('old')">全留旧版</button>
            </div>
          </div>

          <div v-if="filteredEntries.length === 0" class="clu-list-empty clu-list-empty-box">
            <i class="fa-regular fa-folder-open"></i>
            <span>当前筛选下没有条目</span>
          </div>

          <template v-else>
            <div class="clu-pager">
              <button
                type="button"
                class="clu-nav-btn"
                :disabled="currentIndex <= 0"
                aria-label="上一条"
                @click="go(-1)"
              >
                <i class="fa-solid fa-chevron-left"></i>
              </button>
              <div class="clu-pager-mid">
                <span class="clu-pager-count">{{ currentIndex + 1 }} <em>/</em> {{ filteredEntries.length }}</span>
                <span class="clu-pager-hint">左右滑动切换条目</span>
              </div>
              <button
                type="button"
                class="clu-nav-btn"
                :disabled="currentIndex >= filteredEntries.length - 1"
                aria-label="下一条"
                @click="go(1)"
              >
                <i class="fa-solid fa-chevron-right"></i>
              </button>
            </div>

            <div v-if="filteredEntries.length > 1" class="clu-strip">
              <button
                v-for="(e, i) in filteredEntries"
                :key="e.key"
                type="button"
                class="clu-strip-chip"
                :class="[`s-${e.status}`, { active: e.key === activeKey, kept: e.choice === 'old' }]"
                @click="selectEntry(e.key)"
              >
                <span class="clu-strip-idx">{{ i + 1 }}</span>
                <span class="clu-strip-name">{{ e.title }}</span>
              </button>
            </div>

            <div
              ref="scrollRef"
              class="clu-list"
              @touchstart.passive="onTouchStart"
              @touchend.passive="onTouchEnd"
            >
              <article
                v-if="currentEntry"
                :key="currentEntry.key"
                class="clu-card"
                :class="[`st-${currentEntry.status}`, { expanded: true, kept: currentEntry.choice === 'old' }]"
              >
                <header class="clu-card-head clu-card-head-static">
                  <span class="clu-badge" :class="`b-${currentEntry.status}`">{{ statusLabel(currentEntry.status) }}</span>
                  <span class="clu-card-title">{{ currentEntry.title }}</span>
                  <span class="clu-card-uid">#{{ currentEntry.newUid ?? currentEntry.oldUid }}</span>
                </header>

                <div v-if="currentEntry.status === 'modified' && currentEntry.changes.length" class="clu-card-meta">
                  <span v-for="c in currentEntry.changes.slice(0, 4)" :key="c.field" class="clu-meta-chip">{{ c.label }}</span>
                  <span v-if="currentEntry.changes.length > 4" class="clu-meta-more">+{{ currentEntry.changes.length - 4 }}</span>
                </div>

                <div class="clu-card-body">
                  <!-- 修改项：字段级差异 -->
                  <template v-if="currentEntry.status === 'modified'">
                    <div v-for="c in currentEntry.changes" :key="c.field" class="clu-change">
                      <div class="clu-change-head">
                        <span class="clu-change-label">{{ c.label }}</span>
                        <span v-if="c.kind === 'content' && (c.contentAddedLines || c.contentRemovedLines)" class="clu-content-stats">
                          <span v-if="c.contentAddedLines" class="add">+{{ c.contentAddedLines }}</span>
                          <span v-if="c.contentRemovedLines" class="del">−{{ c.contentRemovedLines }}</span>
                        </span>
                      </div>

                      <!-- 正文：单行字符级内联 diff -->
                      <div v-if="c.kind === 'content' && c.inlineSegments" class="clu-inline-diff">
                        <template v-for="(seg, i) in c.inlineSegments" :key="i">
                          <span v-if="seg.kind === 'same'" class="clu-seg same">{{ seg.text }}</span>
                          <span v-else-if="seg.kind === 'del'" class="clu-seg del">{{ seg.text }}</span>
                          <span v-else class="clu-seg add">{{ seg.text }}</span>
                        </template>
                      </div>

                      <!-- 正文：多行行级 diff -->
                      <div v-else-if="c.kind === 'content' && c.lines" class="clu-line-diff">
                        <template v-for="(ln, i) in c.lines" :key="i">
                          <div v-if="ln.kind === 'gap'" class="clu-line gap">
                            <span class="clu-gap-text">··· 省略 {{ ln.count }} 行相同内容</span>
                          </div>
                          <div v-else class="clu-line" :class="ln.kind">
                            <span class="clu-gutter">{{ ln.kind === 'add' ? '+' : ln.kind === 'del' ? '−' : ' ' }}</span>
                            <span class="clu-line-text">{{ ln.text || ' ' }}</span>
                          </div>
                        </template>
                      </div>

                      <!-- 列表字段：关键词增删 -->
                      <div v-else-if="c.kind === 'list'" class="clu-chips">
                        <span v-for="k in c.removedItems || []" :key="`r-${k}`" class="clu-chip del">
                          <i class="fa-solid fa-minus"></i>{{ k }}
                        </span>
                        <span v-for="k in c.addedItems || []" :key="`a-${k}`" class="clu-chip add">
                          <i class="fa-solid fa-plus"></i>{{ k }}
                        </span>
                        <span v-if="!(c.removedItems?.length || c.addedItems?.length)" class="clu-chip muted">
                          {{ c.afterText || '（空）' }}
                        </span>
                      </div>

                      <!-- 普通字段：旧值 → 新值 -->
                      <div v-else class="clu-scalar">
                        <span class="clu-val old">{{ c.beforeText || '（空）' }}</span>
                        <i class="fa-solid fa-arrow-right-long clu-arrow"></i>
                        <span class="clu-val new">{{ c.afterText || '（空）' }}</span>
                      </div>
                    </div>
                  </template>

                  <!-- 新增 / 删除 / 未变：条目预览 -->
                  <template v-else>
                    <div class="clu-preview">
                      <div v-if="entryKeys(currentEntry).length" class="clu-chips">
                        <span v-for="k in entryKeys(currentEntry)" :key="k" class="clu-chip muted">{{ k }}</span>
                      </div>
                      <div class="clu-preview-text">{{ entryContent(currentEntry) || '（空正文）' }}</div>
                      <div class="clu-preview-config">
                        <span v-for="item in entryConfigSummary(currentEntry)" :key="item">{{ item }}</span>
                      </div>
                    </div>
                  </template>

                  <!-- 逐条取舍 -->
                  <div v-if="currentEntry.status !== 'unchanged'" class="clu-choice">
                    <button
                      class="clu-choice-btn"
                      :class="{ active: currentEntry.choice === 'new' }"
                      @click.stop="setEntryChoice(currentEntry.key, 'new')"
                    >
                      {{ currentEntry.status === 'added' ? '加入新版' : currentEntry.status === 'removed' ? '删除旧条目' : '采用新版' }}
                    </button>
                    <button
                      class="clu-choice-btn"
                      :class="{ active: currentEntry.choice === 'old' }"
                      @click.stop="setEntryChoice(currentEntry.key, 'old')"
                    >
                      {{ currentEntry.status === 'added' ? '不加入' : currentEntry.status === 'removed' ? '保留旧条目' : '保留旧版' }}
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </template>

          <footer class="clu-foot">
            <div class="clu-foot-info">
              <span v-if="summary.willAdd" class="fi add">新增 {{ summary.willAdd }}</span>
              <span v-if="summary.willUpdate" class="fi modify">更新 {{ summary.willUpdate }}</span>
              <span v-if="summary.willKeepOld" class="fi keep">保留旧版 {{ summary.willKeepOld }}</span>
              <span v-if="summary.willRemove" class="fi remove">删除 {{ summary.willRemove }}</span>
              <span v-if="summary.willKeepRemoved" class="fi keep">保留旧条目 {{ summary.willKeepRemoved }}</span>
              <span v-if="ui.cardLoreAutoBackup" class="clu-backup-hint">
                <i class="fa-solid fa-shield-halved"></i>
                旧版自动备份
              </span>
            </div>
            <div class="clu-foot-btns">
              <button class="clu-btn ghost" :disabled="st.applying" @click="cancelCardLoreUpdate">取消</button>
              <button class="clu-btn primary" :disabled="st.applying || !hasChanges" @click="applyCardLoreUpdate">
                <i v-if="st.applying" class="fa-solid fa-circle-notch fa-spin"></i>
                <span>{{ st.applying ? '正在应用…' : applyLabel }}</span>
              </button>
            </div>
          </footer>
        </template>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.clu-mask {
  position: fixed;
  inset: 0;
  z-index: 10020;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--flb-overlay);
}

@media (min-width: 641px) {
  .clu-mask {
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
}

.clu-sheet {
  width: 100%;
  max-width: 720px;
  max-height: 86vh;
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  background: var(--flb-bg);
  color: var(--flb-ink);
  border: 1px solid var(--flb-line);
  border-radius: var(--flb-radius-win);
  box-shadow: var(--flb-shadow);
  overflow: hidden;
  font-size: 14px;
  line-height: 1.5;
}

.clu-grabber {
  display: none;
}

/* ---------- 顶部 ---------- */
.clu-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  background: var(--flb-surface);
  border-bottom: 1px solid var(--flb-line);
  flex-shrink: 0;
}

.clu-head-main {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.clu-head-icon {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--flb-tone-info-soft);
  color: var(--flb-accent);
  font-size: 16px;
  flex-shrink: 0;
}

.clu-head-text {
  min-width: 0;
}

.clu-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--flb-ink);
  letter-spacing: 0.2px;
}

.clu-subtitle {
  margin-top: 2px;
  font-size: 12px;
  color: var(--flb-ink-soft);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.clu-book-name {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--flb-ink);
  font-weight: 500;
}

.clu-dot {
  opacity: 0.5;
}

.clu-close {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--flb-ink-soft);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  flex-shrink: 0;
  transition: background 0.15s, color 0.15s;
}

.clu-close:hover {
  background: var(--flb-surface-2);
  color: var(--flb-ink);
}

/* ---------- 加载 / 空状态 ---------- */
.clu-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 44px 24px 40px;
  text-align: center;
}

.clu-state-icon {
  font-size: 26px;
  color: var(--flb-accent);
  margin-bottom: 4px;
}

.clu-state-icon.ok {
  color: var(--flb-tone-ok);
}

.clu-state-icon.error {
  color: var(--flb-tone-danger);
}

.clu-state-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--flb-ink);
}

.clu-state-desc {
  font-size: 12.5px;
  color: var(--flb-ink-soft);
  max-width: 300px;
}

.clu-state .clu-btn {
  margin-top: 10px;
}

/* ---------- 统计条 ---------- */
.clu-stats {
  display: flex;
  gap: 8px;
  padding: 12px 16px 4px;
  overflow-x: auto;
  flex-shrink: 0;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.clu-stats::-webkit-scrollbar {
  display: none;
}

.clu-stat {
  flex: 1 0 auto;
  min-width: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 7px 10px;
  border-radius: 12px;
  border: 1px solid var(--flb-line);
  background: var(--flb-surface);
  color: var(--flb-ink-soft);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s, color 0.15s;
}

.clu-stat-num {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--flb-ink);
  font-variant-numeric: tabular-nums;
}

.clu-stat-label {
  font-size: 11px;
  letter-spacing: 0.4px;
}

.clu-stat.tone-modify .clu-stat-num { color: var(--flb-tone-warn); }
.clu-stat.tone-add .clu-stat-num { color: var(--flb-tone-ok); }
.clu-stat.tone-remove .clu-stat-num { color: var(--flb-tone-danger); }
.clu-stat.tone-same .clu-stat-num { color: var(--flb-ink-muted); }

.clu-stat.active {
  border-color: var(--flb-line-strong);
  background: var(--flb-surface-2);
  color: var(--flb-ink);
  box-shadow: inset 0 0 0 1px var(--flb-line-strong);
}

/* ---------- 工具栏 ---------- */
.clu-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 18px 6px;
  font-size: 12px;
  color: var(--flb-ink-soft);
  flex-shrink: 0;
}

.clu-tool-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.clu-tool-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.clu-link-btn {
  border: none;
  background: transparent;
  padding: 4px 2px;
  font-size: 12px;
  color: var(--flb-ink-soft);
  cursor: pointer;
  border-radius: 6px;
  transition: color 0.15s;
}

.clu-link-btn:hover {
  color: var(--flb-accent);
}

.clu-sep {
  opacity: 0.35;
}

/* ---------- 列表 ---------- */
.clu-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 4px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clu-list-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 0;
  color: var(--flb-ink-muted);
  font-size: 12.5px;
}

.clu-list-empty i {
  font-size: 22px;
  opacity: 0.6;
}

.clu-card {
  background: var(--flb-surface);
  border: 1px solid var(--flb-line);
  border-radius: 14px;
  overflow: hidden;
  flex-shrink: 0;
  transition: border-color 0.15s, opacity 0.15s;
}

.clu-card.expanded {
  border-color: var(--flb-line-strong);
}

.clu-card.kept {
  opacity: 0.82;
}

.clu-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  min-height: 44px;
}

.clu-badge {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 4px 7px;
  border-radius: 999px;
  letter-spacing: 0.5px;
}

.clu-badge.b-modified {
  color: var(--flb-tone-warn);
  background: var(--flb-tone-warn-soft);
}

.clu-badge.b-added {
  color: var(--flb-tone-ok);
  background: var(--flb-tone-ok-soft);
}

.clu-badge.b-removed {
  color: var(--flb-tone-danger);
  background: var(--flb-tone-danger-soft);
}

.clu-badge.b-unchanged {
  color: var(--flb-ink-muted);
  background: var(--flb-surface-2);
}

.clu-card-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--flb-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clu-card-uid {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--flb-ink-muted);
  font-family: var(--flb-font-mono);
}

.clu-chevron {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--flb-ink-muted);
  transition: transform 0.2s ease;
}

.clu-card.expanded .clu-chevron {
  transform: rotate(180deg);
}

.clu-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 0 12px 10px 12px;
}

.clu-meta-chip {
  font-size: 11px;
  color: var(--flb-ink-soft);
  background: var(--flb-surface-2);
  border-radius: 6px;
  padding: 2px 6px;
}

.clu-meta-more {
  font-size: 11px;
  color: var(--flb-ink-muted);
  padding: 2px 2px;
}

.clu-card-body {
  padding: 2px 12px 12px;
  border-top: 1px dashed var(--flb-line);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* ---------- 字段差异 ---------- */
.clu-change {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 8px;
}

.clu-change-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.clu-change-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--flb-ink-soft);
  letter-spacing: 0.3px;
}

.clu-content-stats {
  display: inline-flex;
  gap: 6px;
  font-size: 11px;
  font-family: var(--flb-font-mono);
}

.clu-content-stats .add { color: var(--flb-tone-ok); }
.clu-content-stats .del { color: var(--flb-tone-danger); }

/* 单行字符级 diff */
.clu-inline-diff {
  font-size: 13px;
  line-height: 1.7;
  color: var(--flb-ink);
  background: var(--flb-surface-2);
  border-radius: 10px;
  padding: 8px 10px;
  word-break: break-word;
  white-space: pre-wrap;
}

.clu-seg {
  border-radius: 3px;
  padding: 1px 0;
}

.clu-seg.del {
  background: var(--flb-diff-del-bg);
  text-decoration: line-through;
  text-decoration-color: var(--flb-diff-del-mark);
  text-decoration-thickness: 1.5px;
}

.clu-seg.add {
  background: var(--flb-diff-add-bg);
  box-shadow: inset 0 -1.5px 0 var(--flb-diff-add-mark);
}

/* 多行行级 diff */
.clu-line-diff {
  border-radius: 10px;
  background: var(--flb-surface-2);
  padding: 6px 0;
  overflow-x: auto;
  font-family: var(--flb-font-mono);
  font-size: 12px;
  line-height: 1.65;
}

.clu-line {
  display: flex;
  gap: 6px;
  padding: 1px 10px;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--flb-ink);
}

.clu-line.add {
  background: var(--flb-diff-add-bg);
  box-shadow: inset 2px 0 0 var(--flb-diff-add-mark);
}

.clu-line.del {
  background: var(--flb-diff-del-bg);
  box-shadow: inset 2px 0 0 var(--flb-diff-del-mark);
  color: var(--flb-ink-soft);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--flb-diff-del-mark) 70%, transparent);
}

.clu-gutter {
  flex-shrink: 0;
  width: 10px;
  text-align: center;
  color: var(--flb-ink-muted);
  user-select: none;
}

.clu-line.add .clu-gutter { color: var(--flb-tone-ok); }
.clu-line.del .clu-gutter { color: var(--flb-tone-danger); text-decoration: none; }

.clu-line-text {
  flex: 1 1 auto;
  min-width: 0;
}

.clu-line.gap {
  padding: 3px 10px;
  color: var(--flb-ink-muted);
  font-family: var(--flb-font-sans);
  font-size: 11px;
}

.clu-gap-text {
  opacity: 0.85;
}

/* 关键词 chips */
.clu-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.clu-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.4;
  padding: 2px 8px;
  border-radius: 7px;
  background: var(--flb-surface-2);
  color: var(--flb-ink);
  word-break: break-word;
}

.clu-chip i {
  font-size: 9px;
  opacity: 0.85;
}

.clu-chip.add {
  background: var(--flb-tone-ok-soft);
  color: var(--flb-ink);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--flb-tone-ok) 35%, transparent);
}

.clu-chip.add i { color: var(--flb-tone-ok); }

.clu-chip.del {
  background: var(--flb-tone-danger-soft);
  color: var(--flb-ink-soft);
  text-decoration: line-through;
  text-decoration-color: var(--flb-diff-del-mark);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--flb-tone-danger) 30%, transparent);
}

.clu-chip.del i { color: var(--flb-tone-danger); }

.clu-chip.muted {
  color: var(--flb-ink-soft);
}

/* 普通字段 */
.clu-scalar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
}

.clu-val {
  padding: 2px 8px;
  border-radius: 7px;
  word-break: break-word;
  max-width: 100%;
}

.clu-val.old {
  background: var(--flb-tone-danger-soft);
  color: var(--flb-ink-soft);
  text-decoration: line-through;
  text-decoration-color: var(--flb-diff-del-mark);
}

.clu-val.new {
  background: var(--flb-tone-ok-soft);
  color: var(--flb-ink);
}

.clu-arrow {
  font-size: 10px;
  color: var(--flb-ink-muted);
}

/* 预览 */
.clu-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
}

.clu-preview-text {
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--flb-ink);
  background: var(--flb-surface-2);
  border-radius: 10px;
  padding: 8px 10px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
}

.clu-preview-config {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 10px;
  font-size: 11px;
  color: var(--flb-ink-muted);
}

/* 逐条取舍 */
.clu-choice {
  display: flex;
  gap: 6px;
  background: var(--flb-surface-2);
  border-radius: 11px;
  padding: 4px;
}

.clu-choice-btn {
  flex: 1 1 0;
  min-height: 34px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--flb-ink-soft);
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, box-shadow 0.15s;
  -webkit-tap-highlight-color: transparent;
}

.clu-choice-btn.active {
  background: var(--flb-surface);
  color: var(--flb-ink);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
}

/* ---------- 底栏 ---------- */
.clu-foot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  background: var(--flb-surface);
  border-top: 1px solid var(--flb-line);
}

.clu-foot-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  font-size: 11.5px;
  color: var(--flb-ink-soft);
  min-width: 0;
}

.fi.modify { color: var(--flb-tone-warn); }
.fi.add { color: var(--flb-tone-ok); }
.fi.remove { color: var(--flb-tone-danger); }
.fi.keep { color: var(--flb-ink-soft); }

.clu-backup-hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--flb-ink-muted);
}

.clu-foot-btns {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.clu-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 16px;
  border-radius: 11px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--flb-line-strong);
  background: var(--flb-surface-2);
  color: var(--flb-ink);
  transition: opacity 0.15s, background 0.15s, transform 0.1s;
  -webkit-tap-highlight-color: transparent;
  white-space: nowrap;
}

.clu-btn:active {
  transform: scale(0.98);
}

.clu-btn.ghost {
  background: transparent;
}

.clu-btn.primary {
  background: var(--flb-accent);
  border-color: var(--flb-accent);
  color: var(--flb-accent-ink);
}

.clu-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

/* ---------- 过渡 ---------- */
.clu-fade-enter-active,
.clu-fade-leave-active {
  transition: opacity 0.2s ease;
}

.clu-fade-enter-active .clu-sheet,
.clu-fade-leave-active .clu-sheet {
  transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease;
}

.clu-fade-enter-from,
.clu-fade-leave-to {
  opacity: 0;
}

.clu-fade-enter-from .clu-sheet,
.clu-fade-leave-to .clu-sheet {
  transform: translateY(14px) scale(0.985);
  opacity: 0;
}

/* ---------- 条目切换器 ---------- */
.clu-pager {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 16px 6px;
  flex-shrink: 0;
}

.clu-nav-btn {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: 10px;
  border: 1px solid var(--flb-line);
  background: var(--flb-surface);
  color: var(--flb-ink-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, opacity 0.15s;
  -webkit-tap-highlight-color: transparent;
}

.clu-nav-btn:hover:not(:disabled) {
  background: var(--flb-surface-2);
  color: var(--flb-ink);
}

.clu-nav-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.clu-pager-mid {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
}

.clu-pager-count {
  font-size: 13px;
  font-weight: 600;
  color: var(--flb-ink);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.3px;
}

.clu-pager-count em {
  font-style: normal;
  font-weight: 400;
  color: var(--flb-ink-muted);
  margin: 0 1px;
}

.clu-pager-hint {
  font-size: 11px;
  color: var(--flb-ink-muted);
}

.clu-strip {
  display: flex;
  gap: 6px;
  padding: 0 16px 8px;
  overflow-x: auto;
  flex-shrink: 0;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.clu-strip::-webkit-scrollbar {
  display: none;
}

.clu-strip-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
  height: 30px;
  padding: 0 10px 0 6px;
  border-radius: 999px;
  border: 1px solid var(--flb-line);
  background: var(--flb-surface);
  color: var(--flb-ink-soft);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
  -webkit-tap-highlight-color: transparent;
}

.clu-strip-idx {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
  background: var(--flb-surface-2);
  color: var(--flb-ink-soft);
  font-variant-numeric: tabular-nums;
}

.clu-strip-chip.s-modified .clu-strip-idx {
  background: var(--flb-tone-warn-soft);
  color: var(--flb-tone-warn);
}

.clu-strip-chip.s-added .clu-strip-idx {
  background: var(--flb-tone-ok-soft);
  color: var(--flb-tone-ok);
}

.clu-strip-chip.s-removed .clu-strip-idx {
  background: var(--flb-tone-danger-soft);
  color: var(--flb-tone-danger);
}

.clu-strip-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clu-strip-chip.active {
  border-color: var(--flb-line-strong);
  background: var(--flb-surface-2);
  color: var(--flb-ink);
  font-weight: 600;
}

.clu-strip-chip.kept {
  opacity: 0.62;
}

.clu-list-empty-box {
  padding: 28px 0;
}

.clu-card-head-static {
  cursor: default;
}

/* ---------- 移动端：底部抽屉 ---------- */
@media (max-width: 640px) {
  .clu-mask {
    align-items: flex-end;
    padding: 0;
  }

  .clu-sheet {
    max-width: 100%;
    width: 100%;
    max-height: 92dvh;
    border-radius: 20px 20px 0 0;
    border-left: none;
    border-right: none;
    border-bottom: none;
    padding-top: var(--tt-inset-top, 0px);
  }

  .clu-grabber {
    display: flex;
    justify-content: center;
    padding: 8px 0 2px;
    background: var(--flb-surface);
    flex-shrink: 0;
  }

  .clu-grabber span {
    width: 36px;
    height: 4px;
    border-radius: 2px;
    background: var(--flb-line-strong);
  }

  .clu-head {
    padding: 8px 14px 10px;
  }

  .clu-head-icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    font-size: 14px;
  }

  .clu-stats {
    padding: 10px 12px 4px;
    gap: 6px;
  }

  .clu-stat {
    min-width: 58px;
    padding: 6px 8px;
  }

  .clu-toolbar {
    padding: 6px 14px 4px;
  }

  .clu-pager {
    padding: 2px 12px 4px;
  }

  .clu-nav-btn {
    width: 40px;
    height: 40px;
    border-radius: 12px;
  }

  .clu-pager-hint {
    display: none;
  }

  .clu-strip {
    padding: 0 12px 6px;
  }

  .clu-strip-chip {
    height: 34px;
  }

  .clu-list {
    padding: 4px 10px 10px;
    gap: 7px;
  }

  .clu-card {
    border-radius: 13px;
  }

  .clu-card-head {
    padding: 10px 11px;
  }

  .clu-card-body {
    padding: 2px 11px 11px;
  }

  .clu-choice-btn {
    min-height: 38px;
  }

  .clu-foot {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 10px 12px calc(12px + env(safe-area-inset-bottom, 0px));
  }

  .clu-foot-btns {
    display: flex;
  }

  .clu-foot-btns .clu-btn {
    flex: 1 1 0;
    min-height: 42px;
  }

  .clu-foot-btns .clu-btn.ghost {
    flex: 0 0 auto;
    min-width: 76px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .clu-fade-enter-active,
  .clu-fade-leave-active,
  .clu-fade-enter-active .clu-sheet,
  .clu-fade-leave-active .clu-sheet {
    transition: none;
  }
}
</style>

<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import {
  loadBookBackupsAsync,
  deleteBookBackup,
  formatBackupReason,
  createBookBackup,
  type BookBackup,
} from '@/api/bookBackups';
import { fetchWorldBookData, saveWorldBookData } from '@/api/lorebook';
import { lorebookState, selectWorldBook } from '@/state/lorebook';
import { ui } from '@/state/ui';
import { toast } from '@/st/toast';

const props = defineProps<{
  open: boolean;
  bookName?: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const list = ref<BookBackup[]>([]);
const loading = ref(false);
const restoringId = ref('');
const pendingRestore = ref<BookBackup | null>(null);

const targetBook = computed(() => props.bookName || lorebookState.currentBook || '');

async function refresh(): Promise<void> {
  const name = targetBook.value;
  if (!name) {
    list.value = [];
    return;
  }
  loading.value = true;
  try {
    list.value = await loadBookBackupsAsync(name);
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.open, targetBook.value],
  ([isOpen]) => {
    if (isOpen) {
      pendingRestore.value = null;
      void refresh();
    }
  },
);

function formatTime(ts: number): string {
  try {
    const d = new Date(ts);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function summaryParts(b: BookBackup): string[] {
  const s = b.summary;
  if (!s) return [];
  const parts: string[] = [];
  if (s.added) parts.push(`新增 ${s.added}`);
  if (s.modified) parts.push(`修改 ${s.modified}`);
  if (s.removed) parts.push(`删除 ${s.removed}`);
  return parts;
}

function askRestore(b: BookBackup): void {
  pendingRestore.value = b;
}

async function executeRestore(): Promise<void> {
  const backup = pendingRestore.value;
  const bookName = targetBook.value;
  if (!backup || !bookName || restoringId.value) return;
  restoringId.value = backup.id;
  try {
    const current = await fetchWorldBookData(bookName, true);
    if (ui.cardLoreAutoBackup && current) {
      createBookBackup(bookName, current, { reason: 'restore' });
    }
    const ok = await saveWorldBookData(bookName, backup.data, { skipSort: true });
    if (!ok) throw new Error('写入世界书失败');
    if (lorebookState.currentBook === bookName) {
      await selectWorldBook(bookName, true, true);
    }
    toast(`《${bookName}》已恢复到 ${formatTime(backup.createdAt)} 的版本`, 'success', '已恢复备份');
    pendingRestore.value = null;
    emit('close');
  } catch (err: any) {
    console.error('[FluentLorebook] 恢复备份失败:', err);
    toast(`恢复失败：${err?.message || err}`, 'error');
  } finally {
    restoringId.value = '';
  }
}

function removeBackup(b: BookBackup): void {
  const bookName = targetBook.value;
  if (!bookName) return;
  deleteBookBackup(bookName, b.id);
  list.value = list.value.filter(x => x.id !== b.id);
  toast('已删除该备份', 'info');
}
</script>

<template>
  <Transition name="bk-fade">
    <div v-if="open" class="bk-mask" data-tt-mobile-surface="backdrop" @click.self="emit('close')">
      <div class="bk-sheet" role="dialog" aria-modal="true" data-tt-mobile-surface="fullscreen-window">
        <div class="bk-grabber"><span></span></div>

        <header class="bk-head">
          <div class="bk-head-main">
            <div class="bk-head-icon"><i class="fa-solid fa-clock-rotate-left"></i></div>
            <div class="bk-head-text">
              <div class="bk-title">版本备份</div>
              <div class="bk-subtitle">{{ targetBook }}</div>
            </div>
          </div>
          <button class="bk-close" aria-label="关闭" @click="emit('close')">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </header>

        <!-- 恢复确认 -->
        <div v-if="pendingRestore" class="bk-confirm">
          <i class="fa-solid fa-rotate-left bk-confirm-icon"></i>
          <div class="bk-confirm-title">恢复到 {{ formatTime(pendingRestore.createdAt) }} 的版本？</div>
          <div class="bk-confirm-desc">
            该备份共 {{ pendingRestore.entryCount }} 个条目。当前内容会先自动备份一份，随时可以再恢复回来。
          </div>
          <div class="bk-confirm-btns">
            <button class="bk-btn ghost" :disabled="!!restoringId" @click="pendingRestore = null">取消</button>
            <button class="bk-btn primary" :disabled="!!restoringId" @click="executeRestore">
              <i v-if="restoringId" class="fa-solid fa-circle-notch fa-spin"></i>
              <span>{{ restoringId ? '正在恢复…' : '确认恢复' }}</span>
            </button>
          </div>
        </div>

        <template v-else>
          <div class="bk-body">
            <div v-if="loading" class="bk-empty">
              <i class="fa-solid fa-circle-notch fa-spin"></i>
              <span>正在读取备份…</span>
            </div>
            <div v-else-if="list.length === 0" class="bk-empty">
              <i class="fa-regular fa-hard-drive"></i>
              <div class="bk-empty-title">暂无备份</div>
              <div class="bk-empty-desc">更新角色卡世界书前会自动把旧版整本存到这里，也可在世界书菜单里手动备份。</div>
            </div>
            <template v-else>
              <div v-for="b in list" :key="b.id" class="bk-item">
                <div class="bk-item-main">
                  <div class="bk-item-top">
                    <span class="bk-item-time">{{ formatTime(b.createdAt) }}</span>
                    <span class="bk-item-tag">{{ formatBackupReason(b.reason) }}</span>
                  </div>
                  <div class="bk-item-meta">
                    <span>{{ b.entryCount }} 个条目</span>
                    <span v-for="p in summaryParts(b)" :key="p" class="bk-item-sum">{{ p }}</span>
                  </div>
                </div>
                <div class="bk-item-actions">
                  <button class="bk-icon-btn" title="恢复此备份" @click="askRestore(b)">
                    <i class="fa-solid fa-rotate-left"></i>
                  </button>
                  <button class="bk-icon-btn danger" title="删除此备份" @click="removeBackup(b)">
                    <i class="fa-solid fa-trash-can"></i>
                  </button>
                </div>
              </div>
            </template>
          </div>

          <footer class="bk-foot">
            <button class="bk-btn ghost" @click="emit('close')">关闭</button>
          </footer>
        </template>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.bk-mask {
  position: fixed;
  inset: 0;
  z-index: 10025;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--flb-overlay);
}

@media (min-width: 641px) {
  .bk-mask {
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
}

.bk-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 84dvh;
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

.bk-grabber {
  display: none;
}

.bk-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  background: var(--flb-surface);
  border-bottom: 1px solid var(--flb-line);
  flex-shrink: 0;
}

.bk-head-main {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.bk-head-icon {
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

.bk-head-text {
  min-width: 0;
}

.bk-title {
  font-size: 15px;
  font-weight: 600;
}

.bk-subtitle {
  margin-top: 2px;
  font-size: 12px;
  color: var(--flb-ink-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 320px;
}

.bk-close {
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
}

.bk-close:hover {
  background: var(--flb-surface-2);
  color: var(--flb-ink);
}

.bk-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bk-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 34px 16px;
  text-align: center;
  color: var(--flb-ink-muted);
  font-size: 12.5px;
}

.bk-empty i {
  font-size: 24px;
  opacity: 0.65;
}

.bk-empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--flb-ink);
}

.bk-empty-desc {
  max-width: 320px;
  color: var(--flb-ink-soft);
  line-height: 1.6;
}

.bk-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  background: var(--flb-surface);
  border: 1px solid var(--flb-line);
  border-radius: 13px;
}

.bk-item-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bk-item-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.bk-item-time {
  font-size: 13px;
  font-weight: 600;
  color: var(--flb-ink);
  font-variant-numeric: tabular-nums;
}

.bk-item-tag {
  font-size: 11px;
  color: var(--flb-ink-soft);
  background: var(--flb-surface-2);
  border-radius: 6px;
  padding: 1px 6px;
}

.bk-item-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: 11.5px;
  color: var(--flb-ink-muted);
}

.bk-item-sum {
  color: var(--flb-ink-soft);
}

.bk-item-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.bk-icon-btn {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: 1px solid var(--flb-line);
  background: var(--flb-surface-2);
  color: var(--flb-ink-soft);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  transition: background 0.15s, color 0.15s;
  -webkit-tap-highlight-color: transparent;
}

.bk-icon-btn:hover {
  color: var(--flb-ink);
}

.bk-icon-btn.danger:hover {
  color: var(--flb-tone-danger);
}

.bk-confirm {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 26px 22px calc(20px + env(safe-area-inset-bottom, 0px));
}

.bk-confirm-icon {
  font-size: 24px;
  color: var(--flb-accent);
  margin-bottom: 2px;
}

.bk-confirm-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--flb-ink);
}

.bk-confirm-desc {
  font-size: 12.5px;
  color: var(--flb-ink-soft);
  line-height: 1.65;
  max-width: 340px;
}

.bk-confirm-btns {
  display: flex;
  gap: 8px;
  width: 100%;
  margin-top: 10px;
}

.bk-confirm-btns .bk-btn {
  flex: 1 1 0;
}

.bk-foot {
  flex-shrink: 0;
  display: flex;
  justify-content: flex-end;
  padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--flb-line);
  background: var(--flb-surface);
}

.bk-btn {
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
  white-space: nowrap;
  -webkit-tap-highlight-color: transparent;
}

.bk-btn.ghost {
  background: transparent;
}

.bk-btn.primary {
  background: var(--flb-accent);
  border-color: var(--flb-accent);
  color: var(--flb-accent-ink);
}

.bk-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.bk-fade-enter-active,
.bk-fade-leave-active {
  transition: opacity 0.2s ease;
}

.bk-fade-enter-active .bk-sheet,
.bk-fade-leave-active .bk-sheet {
  transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease;
}

.bk-fade-enter-from,
.bk-fade-leave-to {
  opacity: 0;
}

.bk-fade-enter-from .bk-sheet,
.bk-fade-leave-to .bk-sheet {
  transform: translateY(14px) scale(0.985);
  opacity: 0;
}

@media (max-width: 640px) {
  .bk-mask {
    align-items: flex-end;
    padding: 0;
  }

  .bk-sheet {
    max-width: 100%;
    width: 100%;
    max-height: 90dvh;
    border-radius: 20px 20px 0 0;
    border-left: none;
    border-right: none;
    border-bottom: none;
  }

  .bk-grabber {
    display: flex;
    justify-content: center;
    padding: 8px 0 2px;
    background: var(--flb-surface);
    flex-shrink: 0;
  }

  .bk-grabber span {
    width: 36px;
    height: 4px;
    border-radius: 2px;
    background: var(--flb-line-strong);
  }

  .bk-head {
    padding: 8px 14px 10px;
  }

  .bk-body {
    padding: 10px 10px 12px;
  }

  .bk-btn {
    min-height: 42px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bk-fade-enter-active,
  .bk-fade-leave-active,
  .bk-fade-enter-active .bk-sheet,
  .bk-fade-leave-active .bk-sheet {
    transition: none;
  }
}
</style>

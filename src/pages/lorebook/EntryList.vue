<script setup lang="ts">
import { ref, computed, onMounted, onActivated, onBeforeUnmount, nextTick } from 'vue';
import {
  lorebookState,
  filteredEntries,
  filteredBooks,
  entryGroups,
  selectWorldBook,
  openEntry,
  addNewEntry,
  duplicateEntry,
  removeEntry,
  toggleEntryDisable,
  setEntryStrategy,
  loadWorldBooks,
  createBook,
  deleteCurrentBook,
  renameCurrentBook,
  toggleGroupEnabled,
  toggleGroupFold,
  reorderGroups,
  moveGroupOrder,
  refreshBoundBooks,
  toggleBatchMode,
  toggleSelectUid,
  selectRangeTo,
  invertSelection,
  selectAll,
  deselectAll,
  batchEnable,
  batchDisable,
  batchSetStrategy,
  toggleSelectGroup,
  estimateTextTokens,
  batchDelete,
  batchSetGroup,
  batchExportJson,
  batchImportJson,
  exportWorldBook,
  switchBookScope,
  checkLastActivation,
  type WorldBookTab,
  type BookScopeFilter,
  type EntryGroup,
} from '@/state/lorebook';
import {
  ui,
  BATCH_ACTION_META,
  toggleBatchPinnedAction,
  resetBatchPinnedActions,
  type BatchActionId,
} from '@/state/ui';
import { toast } from '@/st/toast';
import { getHelperLoader } from '@/st/host';
import { createBookBackup } from '@/api/bookBackups';
import { openCardLoreUpdateManual } from '@/state/cardLoreUpdate';
import SnapshotsTab from './components/SnapshotsTab.vue';
import MonitorTab from './components/MonitorTab.vue';
import BatchBookModal from './components/BatchBookModal.vue';
import HistoryModal from './components/HistoryModal.vue';
import BookBindMenu from './components/BookBindMenu.vue';
import GlobalReplaceModal from './components/GlobalReplaceModal.vue';
import BatchOrderPosModals from './components/BatchOrderPosModals.vue';
import BackupModal from '@/components/BackupModal.vue';

const showNewBookModal = ref(false);
const newBookName = ref('');
const showRenameBookModal = ref(false);
const renameBookName = ref('');
const showDeleteBookModal = ref(false);
const showBookToolsMenu = ref(false);
const showBindMenu = ref(false);
const entryToDelete = ref<number | null>(null);

const showBatchDeleteModal = ref(false);
const showBatchGroupModal = ref(false);
const batchGroupName = ref('');
const showBatchOrderModal = ref(false);
const showBatchPosModal = ref(false);
const showBatchTransferModal = ref(false);
const showGlobalReplaceModal = ref(false);
const globalReplacePreferSelected = ref(false);
const showBatchMoreMenu = ref(false);
const isEditingBatchPins = ref(false);
const showImportModal = ref(false);
const importJsonText = ref('');
const fileInputRef = ref<HTMLInputElement | null>(null);

const showHistoryModal = ref(false);
const showBackupModal = ref(false);
const showBatchBookModal = ref(false);
const batchBookTab = ref<'export' | 'import' | 'delete'>('export');
const isExportingCurrent = ref(false);

// 记忆滚动位置
const entriesScrollArea = ref<HTMLElement | null>(null);
let scrollThrottleTimer: ReturnType<typeof setTimeout> | null = null;

function onScroll(e: Event) {
  const el = e.target as HTMLElement;
  if (scrollThrottleTimer) return;
  scrollThrottleTimer = setTimeout(() => {
    lorebookState.savedScrollTop = el.scrollTop;
    scrollThrottleTimer = null;
  }, 150);
}

function restoreScroll() {
  nextTick(() => {
    if (entriesScrollArea.value && lorebookState.savedScrollTop > 0) {
      entriesScrollArea.value.scrollTop = lorebookState.savedScrollTop;
    }
  });
}

onMounted(() => {
  restoreScroll();
});

onActivated(() => {
  restoreScroll();
});

onBeforeUnmount(() => {
  if (scrollThrottleTimer) {
    clearTimeout(scrollThrottleTimer);
    scrollThrottleTimer = null;
  }
  if (entriesScrollArea.value) {
    lorebookState.savedScrollTop = entriesScrollArea.value.scrollTop;
  }
});

// 策略下拉获取与切换
function getEntryStrategy(entry: { constant?: boolean; vectorized?: boolean }): 'green' | 'blue' | 'purple' {
  if (entry.vectorized) return 'purple';
  if (entry.constant) return 'blue';
  return 'green';
}

function onStrategySelect(uid: number, event: Event) {
  const target = event.target as HTMLSelectElement;
  setEntryStrategy(uid, target.value as 'green' | 'blue' | 'purple');
}

// 插入深度与位置小标签映射 (区分 D系统 / D用户 / Dai)
function getDepthRoleLabel(entry: { role?: number }): string {
  if (entry.role === 1) return 'D用户';
  if (entry.role === 2) return 'Dai';
  return 'D系统';
}

function getDepthRoleClass(entry: { role?: number }): string {
  if (entry.role === 1) return 'tag-depth-user';
  if (entry.role === 2) return 'tag-depth-ai';
  return 'tag-depth-sys';
}

function getPositionLabel(entry: { position?: number }): string {
  switch (entry.position) {
    case 0:
      return '角色前';
    case 1:
      return '角色后';
    case 2:
      return '作者注释前';
    case 3:
      return '作者注释后';
    case 5:
      return '示例前';
    case 6:
      return '示例后';
    case 7:
      return '锚点';
    default:
      return '';
  }
}

// 触摸左右滑动切换视图
let touchStartX = 0;
let touchStartY = 0;

function handleTouchStart(e: TouchEvent) {
  if (e.touches.length === 1) {
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }
}

function handleTouchEnd(e: TouchEvent) {
  if (e.changedTouches.length === 1) {
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    const deltaY = e.changedTouches[0].clientY - touchStartY;
    // 水平手势幅度需大于 50px 且明显大于垂直移动
    if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          '.book-scope-bar, .batch-actions-scroll, .batch-floating-bar, .batch-more-popover, .view-tabs-bar, .modal-box, .group-drag-handle, .group-sort-btns, .book-bind-menu, select, input'
        )
      )
        return;

      const tabs: WorldBookTab[] = ['entries', 'groups', 'snapshots', 'monitor'];
      const curIndex = tabs.indexOf(lorebookState.activeTab);
      if (deltaX < 0) {
        // 左滑 -> 下一个 tab
        if (curIndex < tabs.length - 1) {
          lorebookState.activeTab = tabs[curIndex + 1];
        }
      } else {
        // 右滑 -> 上一个 tab
        if (curIndex > 0) {
          lorebookState.activeTab = tabs[curIndex - 1];
        }
      }
    }
  }
}

function openBatchBookModal(tab: 'export' | 'import' | 'delete' = 'export') {
  batchBookTab.value = tab;
  showBatchBookModal.value = true;
}

function handleManualBackup() {
  showBookToolsMenu.value = false;
  const name = lorebookState.currentBook;
  if (!name || !lorebookState.bookData) {
    toast('当前没有可备份的世界书', 'warning');
    return;
  }
  const bk = createBookBackup(name, lorebookState.bookData, { reason: 'manual' });
  if (bk) toast(`已备份《${name}》当前版本（${bk.entryCount} 个条目）`, 'success');
  else toast('备份失败', 'error');
}

function handleCompareWithCard() {
  showBookToolsMenu.value = false;
  void openCardLoreUpdateManual();
}

async function handleRefreshAndCheckUpdate() {
  const loader = getHelperLoader();
  const refreshPromise = loadWorldBooks(true);
  if (loader) {
    void loader
      .checkForUpdates()
      .then(res => {
        if (res?.hasUpdate) {
          toast('检测到新版本，正在热更新...', 'info');
          void loader.reloadNow(false);
        }
      })
      .catch(() => {});
  }
  await refreshPromise;
}

async function handleExportCurrentBook() {
  if (!lorebookState.currentBook || isExportingCurrent.value) return;
  isExportingCurrent.value = true;
  try {
    await exportWorldBook(lorebookState.currentBook);
  } finally {
    isExportingCurrent.value = false;
  }
}

function setBookScope(scope: BookScopeFilter) {
  showBindMenu.value = false;
  showBookToolsMenu.value = false;
  void switchBookScope(scope);
}

async function onBookChange(e: Event) {
  const target = e.target as HTMLSelectElement;
  if (target.value) {
    await selectWorldBook(target.value);
  }
}

async function handleCreateBook() {
  const name = newBookName.value.trim();
  if (!name) return;
  const ok = await createBook(name);
  if (ok) {
    newBookName.value = '';
    showNewBookModal.value = false;
  }
}

function openRenameModal() {
  renameBookName.value = lorebookState.currentBook;
  showRenameBookModal.value = true;
}

async function handleRenameBook() {
  const name = renameBookName.value.trim();
  if (!name || name === lorebookState.currentBook) {
    showRenameBookModal.value = false;
    return;
  }
  const ok = await renameCurrentBook(name);
  if (ok) {
    showRenameBookModal.value = false;
  }
}

function confirmDeleteEntry(uid: number, e: MouseEvent) {
  e.stopPropagation();
  entryToDelete.value = uid;
}

function handleExecuteDeleteEntry() {
  if (entryToDelete.value !== null) {
    removeEntry(entryToDelete.value);
    entryToDelete.value = null;
  }
}

function handleDuplicate(uid: number, e: MouseEvent) {
  e.stopPropagation();
  const cloned = duplicateEntry(uid);
  if (cloned) {
    nextTick(() => {
      const el = document.querySelector(`[data-uid="${cloned.uid}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }
}

function switchToMonitor() {
  lorebookState.activeTab = 'monitor';
  void checkLastActivation();
}

function handleFileInput(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const content = ev.target?.result as string;
    if (content) {
      batchImportJson(content);
      showImportModal.value = false;
    }
  };
  reader.readAsText(file);
}

function handlePasteImport() {
  const text = importJsonText.value.trim();
  if (!text) return;
  const ok = batchImportJson(text);
  if (ok) {
    importJsonText.value = '';
    showImportModal.value = false;
  }
}

function handleExecuteBatchGroup() {
  batchSetGroup(batchGroupName.value);
  batchGroupName.value = '';
  showBatchGroupModal.value = false;
}

const currentViewOrderedEntries = computed(() => {
  if (lorebookState.activeTab === 'groups') {
    return entryGroups.value.flatMap(g => g.entries);
  }
  return filteredEntries.value;
});

function getGroupSelectionState(grp: EntryGroup): 'all' | 'partial' | 'none' {
  if (grp.entries.length === 0) return 'none';
  const selectedSet = new Set(lorebookState.selectedUids);
  let selectedCount = 0;
  for (const e of grp.entries) {
    if (selectedSet.has(e.uid)) selectedCount++;
  }
  if (selectedCount === 0) return 'none';
  if (selectedCount === grp.entries.length) return 'all';
  return 'partial';
}

function openBatchOrderModal() {
  if (currentViewOrderedEntries.value.length === 0) return;
  showBatchOrderModal.value = true;
}

function openBatchPosModal() {
  if (lorebookState.selectedUids.length === 0) return;
  showBatchPosModal.value = true;
}

function openBatchTransferModal() {
  if (lorebookState.selectedUids.length === 0) return;
  showBatchTransferModal.value = true;
}

function openGlobalReplaceModal(preferSelected = false) {
  if (!lorebookState.bookData) return;
  globalReplacePreferSelected.value = preferSelected;
  showGlobalReplaceModal.value = true;
}

// ================= 批量底栏按钮与「更多」自定义面板 =================
const visibleBatchActions = computed(() =>
  BATCH_ACTION_META.filter(item => item.id !== 'purple' || ui.showVectorized),
);

const pinnedBatchActions = computed(() => {
  const pinnedSet = new Set(ui.batchPinnedActions);
  return visibleBatchActions.value.filter(item => pinnedSet.has(item.id));
});

const moreBatchActions = computed(() => {
  const pinnedSet = new Set(ui.batchPinnedActions);
  return visibleBatchActions.value.filter(item => !pinnedSet.has(item.id));
});

function closeBatchBar() {
  lorebookState.isBatchMode = false;
  showBatchMoreMenu.value = false;
  isEditingBatchPins.value = false;
}

function isBatchActionDisabled(id: BatchActionId): boolean {
  switch (id) {
    case 'enable':
    case 'disable':
    case 'green':
    case 'blue':
    case 'purple':
    case 'position':
    case 'group':
    case 'transfer':
    case 'delete':
      return lorebookState.selectedUids.length === 0;
    case 'order':
      return currentViewOrderedEntries.value.length === 0;
    case 'replace':
    case 'export':
    case 'import':
      return !lorebookState.bookData;
    default:
      return false;
  }
}

function executeBatchAction(id: BatchActionId, closeMore = false) {
  if (isBatchActionDisabled(id)) return;
  if (closeMore) {
    showBatchMoreMenu.value = false;
    isEditingBatchPins.value = false;
  }
  switch (id) {
    case 'enable':
      batchEnable();
      break;
    case 'disable':
      batchDisable();
      break;
    case 'green':
      batchSetStrategy('green');
      break;
    case 'blue':
      batchSetStrategy('blue');
      break;
    case 'purple':
      batchSetStrategy('purple');
      break;
    case 'order':
      openBatchOrderModal();
      break;
    case 'position':
      openBatchPosModal();
      break;
    case 'group':
      showBatchGroupModal.value = true;
      break;
    case 'transfer':
      openBatchTransferModal();
      break;
    case 'replace':
      openGlobalReplaceModal(true);
      break;
    case 'export':
      batchExportJson();
      break;
    case 'import':
      showImportModal.value = true;
      break;
    case 'delete':
      showBatchDeleteModal.value = true;
      break;
  }
}

// ================= 世界书绑定计数与开关 =================
const currentBookBindCount = computed(() => {
  const b = lorebookState.currentBook;
  if (!b) return 0;
  let count = 0;
  if (lorebookState.boundBooks.characterPrimary === b) count++;
  if (lorebookState.boundBooks.characterAux.includes(b)) count++;
  if (lorebookState.boundBooks.chat.includes(b)) count++;
  if (lorebookState.boundBooks.global.includes(b)) count++;
  return count;
});

function toggleBindMenu() {
  if (!showBindMenu.value) {
    refreshBoundBooks();
  }
  showBookToolsMenu.value = false;
  showBindMenu.value = !showBindMenu.value;
}

// ================= 分组拖拽与排序 =================
const draggedGroupName = ref<string | null>(null);
const groupDropTarget = ref<{ name: string; position: 'before' | 'after' } | null>(null);

function isGroupDropTarget(name: string, pos: 'before' | 'after'): boolean {
  return groupDropTarget.value?.name === name && groupDropTarget.value?.position === pos;
}

function onGroupDragStart(e: DragEvent, name: string) {
  draggedGroupName.value = name;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', name);
  }
}

function onGroupDragOver(e: DragEvent, name: string) {
  if (!draggedGroupName.value || draggedGroupName.value === name) {
    groupDropTarget.value = null;
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'move';
  }
  const el = e.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const position: 'before' | 'after' = e.clientY < midY ? 'before' : 'after';
  groupDropTarget.value = { name, position };
}

function onGroupDrop(e: DragEvent, name: string) {
  e.preventDefault();
  const srcName = draggedGroupName.value;
  const target = groupDropTarget.value;
  draggedGroupName.value = null;
  groupDropTarget.value = null;
  if (!srcName || srcName === name) return;
  const pos = target && target.name === name ? target.position : 'after';
  reorderGroups(srcName, name, pos);
}

function onGroupDragEnd() {
  draggedGroupName.value = null;
  groupDropTarget.value = null;
}

function onGroupTouchStart(e: TouchEvent, name: string) {
  if (e.touches.length !== 1) return;
  draggedGroupName.value = name;
  groupDropTarget.value = null;
}

function onGroupTouchMove(e: TouchEvent) {
  if (!draggedGroupName.value || e.touches.length !== 1) return;
  if (e.cancelable) e.preventDefault();
  const touch = e.touches[0];
  const targetEl = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
  const groupCard = targetEl?.closest('.group-section-card[data-group-name]') as HTMLElement | null;
  if (!groupCard) {
    groupDropTarget.value = null;
    return;
  }
  const targetName = groupCard.getAttribute('data-group-name') || '';
  if (!targetName || targetName === draggedGroupName.value) {
    groupDropTarget.value = null;
    return;
  }
  const rect = groupCard.getBoundingClientRect();
  const midY = rect.top + rect.height / 2;
  const position: 'before' | 'after' = touch.clientY < midY ? 'before' : 'after';
  groupDropTarget.value = { name: targetName, position };
}

function onGroupTouchEnd() {
  const srcName = draggedGroupName.value;
  const target = groupDropTarget.value;
  draggedGroupName.value = null;
  groupDropTarget.value = null;
  if (srcName && target && srcName !== target.name) {
    reorderGroups(srcName, target.name, target.position);
  }
}
</script>

<template>
  <div class="entry-list-pane" @touchstart="handleTouchStart" @touchend="handleTouchEnd">
    <!-- 顶栏：书库选择、快捷绑定筛选与功能视图切换 -->
    <header class="book-header">
      <!-- 快捷范围胶囊栏 (全部/角色卡/当前会话/全局) -->
      <div class="book-scope-bar">
        <button
          class="scope-chip"
          :class="{ active: lorebookState.bookScope === 'all' }"
          @click="setBookScope('all')"
        >
          <span>全部</span>
        </button>
        <button
          class="scope-chip"
          :class="{ active: lorebookState.bookScope === 'character' }"
          @click="setBookScope('character')"
          title="当前角色卡绑定世界书"
        >
          <i class="fa-solid fa-user-astronaut"></i>
          <span>角色卡</span>
          <span v-if="lorebookState.boundBooks.character.length" class="chip-count">
            {{ lorebookState.boundBooks.character.length }}
          </span>
        </button>
        <button
          class="scope-chip"
          :class="{ active: lorebookState.bookScope === 'chat' }"
          @click="setBookScope('chat')"
          title="当前聊天会话绑定世界书"
        >
          <i class="fa-solid fa-comments"></i>
          <span>当前会话</span>
          <span v-if="lorebookState.boundBooks.chat.length" class="chip-count">
            {{ lorebookState.boundBooks.chat.length }}
          </span>
        </button>
        <button
          class="scope-chip"
          :class="{ active: lorebookState.bookScope === 'global' }"
          @click="setBookScope('global')"
          title="全局生效世界书"
        >
          <i class="fa-solid fa-earth-americas"></i>
          <span>全局</span>
          <span v-if="lorebookState.boundBooks.global.length" class="chip-count">
            {{ lorebookState.boundBooks.global.length }}
          </span>
        </button>
      </div>

      <!-- 世界书选择与管理操作 -->
      <div class="book-selector-row">
        <div class="select-wrapper">
          <i :class="(lorebookState.isLoadingData || lorebookState.isLoadingBooks) ? 'fa-solid fa-circle-notch fa-spin book-icon' : 'fa-solid fa-book-bookmark book-icon'"></i>
          <select
            :value="lorebookState.currentBook"
            @change="onBookChange"
            class="book-select"
            :disabled="lorebookState.isLoadingBooks"
          >
            <option v-if="filteredBooks.length === 0" value="">--- 无可用世界书 ---</option>
            <option v-for="b in filteredBooks" :key="b" :value="b">{{ b }}</option>
          </select>
        </div>

        <!-- 当前世界书绑定按钮 (仅在「全部」世界书标签页常驻顶栏；其余标签页收纳在 ... 更多菜单中) -->
        <button
          v-if="lorebookState.currentBook && lorebookState.bookScope === 'all'"
          class="icon-btn book-bind-btn"
          :class="{ active: showBindMenu || currentBookBindCount > 0 }"
          @click="toggleBindMenu"
          title="绑定当前世界书 (角色卡 / 附加 / 聊天 / 全局)"
        >
          <i class="fa-solid fa-link"></i>
          <span v-if="currentBookBindCount > 0" class="bind-count-dot">{{ currentBookBindCount }}</span>
        </button>

        <!-- 世界书绑定下拉面板 -->
        <BookBindMenu :open="showBindMenu" @close="showBindMenu = false" />

        <!-- 批量整理条目模式开关 -->
        <button
          v-if="lorebookState.currentBook"
          class="icon-btn"
          :class="{ active: lorebookState.isBatchMode }"
          @click="toggleBatchMode"
          title="批量整理条目模式"
        >
          <i class="fa-solid fa-list-check"></i>
        </button>

        <!-- 操作历史与撤回 (近20条记录) -->
        <button
          class="icon-btn"
          @click="showHistoryModal = true"
          title="操作日志与撤回"
        >
          <i class="fa-solid fa-clock-rotate-left"></i>
        </button>

        <!-- 更多世界书操作菜单 -->
        <div class="book-tools-dropdown-wrapper">
          <button
            class="icon-btn"
            :class="{ active: showBookToolsMenu }"
            @click="showBookToolsMenu = !showBookToolsMenu"
            title="世界书操作菜单"
          >
            <i class="fa-solid fa-ellipsis-vertical"></i>
          </button>

          <!-- 点击外部关闭遮罩 -->
          <div
            v-if="showBookToolsMenu"
            class="book-tools-menu-backdrop"
            @click="showBookToolsMenu = false"
          ></div>

          <div v-if="showBookToolsMenu" class="book-tools-menu">
            <button
              class="book-tools-menu-item"
              @click="showNewBookModal = true; showBookToolsMenu = false"
            >
              <i class="fa-solid fa-folder-plus"></i>
              <span>新建</span>
            </button>

            <button
              v-if="lorebookState.currentBook && lorebookState.bookScope !== 'all'"
              class="book-tools-menu-item"
              @click="toggleBindMenu()"
            >
              <i class="fa-solid fa-link"></i>
              <span>绑定设置</span>
              <span v-if="currentBookBindCount > 0" class="menu-bind-badge">{{ currentBookBindCount }}</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="openRenameModal(); showBookToolsMenu = false"
            >
              <i class="fa-solid fa-pen-to-square"></i>
              <span>重命名</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="handleExportCurrentBook(); showBookToolsMenu = false"
            >
              <i class="fa-solid fa-file-export"></i>
              <span>导出当前</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="openGlobalReplaceModal(false); showBookToolsMenu = false"
            >
              <i class="fa-solid fa-repeat"></i>
              <span>查找替换</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="handleCompareWithCard"
            >
              <i class="fa-solid fa-code-compare"></i>
              <span>与角色卡内嵌书对比</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="handleManualBackup"
            >
              <i class="fa-solid fa-shield-halved"></i>
              <span>手动备份当前</span>
            </button>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item"
              @click="showBackupModal = true; showBookToolsMenu = false"
            >
              <i class="fa-solid fa-clock-rotate-left"></i>
              <span>版本备份</span>
            </button>

            <button
              class="book-tools-menu-item"
              @click="openBatchBookModal('export'); showBookToolsMenu = false"
            >
              <i class="fa-solid fa-boxes-stacked"></i>
              <span>批量管理</span>
            </button>

            <button
              class="book-tools-menu-item"
              @click="handleRefreshAndCheckUpdate(); showBookToolsMenu = false"
              :class="{ spinning: lorebookState.isLoadingBooks }"
            >
              <i class="fa-solid fa-rotate-right"></i>
              <span>刷新</span>
            </button>

            <div v-if="lorebookState.currentBook" class="book-tools-menu-divider"></div>

            <button
              v-if="lorebookState.currentBook"
              class="book-tools-menu-item danger"
              @click="showDeleteBookModal = true; showBookToolsMenu = false"
            >
              <i class="fa-solid fa-trash-can"></i>
              <span>删除当前</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 四大功能视图微型切换栏 (条目 / 分组 / 快照 / 监控) - 纯图标模式 -->
      <nav class="view-tabs-bar">
        <button
          class="view-tab-btn"
          :class="{ active: lorebookState.activeTab === 'entries' }"
          @click="lorebookState.activeTab = 'entries'"
          title="条目列表"
        >
          <i class="fa-solid fa-list-ul"></i>
        </button>

        <button
          class="view-tab-btn"
          :class="{ active: lorebookState.activeTab === 'groups' }"
          @click="lorebookState.activeTab = 'groups'"
          title="条目分组"
        >
          <i class="fa-solid fa-folder-tree"></i>
          <span class="tab-count-pill" v-if="entryGroups.length">{{ entryGroups.length }}</span>
        </button>

        <button
          class="view-tab-btn"
          :class="{ active: lorebookState.activeTab === 'snapshots' }"
          @click="lorebookState.activeTab = 'snapshots'"
          title="状态快照"
        >
          <i class="fa-solid fa-camera"></i>
          <span class="tab-count-pill" v-if="lorebookState.snapshots.length">{{ lorebookState.snapshots.length }}</span>
        </button>

        <button
          class="view-tab-btn"
          :class="{ active: lorebookState.activeTab === 'monitor' }"
          @click="switchToMonitor"
          title="监控统计"
        >
          <i class="fa-solid fa-gauge-high"></i>
        </button>
      </nav>

      <!-- 搜索、排序与下拉框状态筛选（仅在条目与分组模式显示） -->
      <div v-if="lorebookState.activeTab === 'entries' || lorebookState.activeTab === 'groups'" class="filter-row">
        <div class="search-box">
          <i class="fa-solid fa-magnifying-glass search-icon"></i>
          <input
            v-model="lorebookState.searchQuery"
            type="text"
            placeholder="..."
            class="search-input"
          />
          <div class="search-right-tools">
            <button
              v-if="lorebookState.searchQuery"
              class="search-inline-btn"
              @click="lorebookState.searchQuery = ''"
              title="清空搜索"
            >
              <i class="fa-solid fa-xmark"></i>
            </button>
            <button
              v-if="lorebookState.currentBook"
              class="search-inline-btn"
              @click="openGlobalReplaceModal(false)"
              title="全局查找与批量替换"
            >
              <i class="fa-solid fa-repeat"></i>
            </button>
          </div>
        </div>

        <!-- 排序下拉列表 (对齐酒馆原生功能，支持各世界书独立绑定记忆) -->
        <div class="sort-wrapper" :title="lorebookState.currentBook ? `条目显示/排序方式（已绑定《${lorebookState.currentBook}》）` : '条目显示/排序方式'">
          <select
            v-model="lorebookState.sortOrder"
            class="sort-select"
            :title="lorebookState.currentBook ? `条目显示/排序方式（已绑定《${lorebookState.currentBook}》）` : '条目显示/排序方式'"
          >
            <option value="priority">优先级</option>
            <option value="custom">自定义</option>
            <option value="title_asc">标题 A-Z</option>
            <option value="title_desc">标题 Z-A</option>
            <option value="token_asc">Token ↗</option>
            <option value="token_desc">Token ↘</option>
            <option value="depth_asc">深度 ↗</option>
            <option value="depth_desc">深度 ↘</option>
            <option value="order_asc">顺序 ↗</option>
            <option value="order_desc">顺序 ↘</option>
            <option value="uid_asc">UID ↗</option>
            <option value="uid_desc">UID ↘</option>
            <option value="prob_asc">概率% ↗</option>
            <option value="prob_desc">概率% ↘</option>
          </select>
        </div>

        <!-- 下拉框状态与策略筛选 -->
        <div class="filter-wrapper">
          <select v-model="lorebookState.filterType" class="filter-select">
            <option value="all">全部</option>
            <option value="constant">常驻 (蓝灯)</option>
            <option value="enabled">触发 (绿灯)</option>
            <option v-if="ui.showVectorized" value="vectorized">链接 (紫灯)</option>
            <option value="disabled">停用 (灰灯)</option>
          </select>
        </div>
      </div>
    </header>

    <!-- 主展示区 -->
    <main ref="entriesScrollArea" class="entries-scroll-area" @scroll="onScroll">
      <div v-if="lorebookState.isLoadingData && !lorebookState.bookData" class="state-icon-box">
        <i class="fa-solid fa-circle-notch fa-spin"></i>
      </div>

      <!-- ================= 视图 1：纯净条目平铺列表 ================= -->
      <div v-else-if="lorebookState.activeTab === 'entries'">
        <div v-if="filteredEntries.length === 0" class="state-icon-box">
          <i class="fa-solid fa-folder-open"></i>
        </div>

        <div v-else class="entries-list">
          <div
            v-for="entry in filteredEntries"
            :key="entry.uid"
            :data-uid="entry.uid"
            class="entry-card"
            :class="{
              active: lorebookState.activeUid === entry.uid,
              disabled: entry.disable,
              selected: lorebookState.selectedUids.includes(entry.uid),
            }"
            @click="lorebookState.isBatchMode ? toggleSelectUid(entry.uid) : openEntry(entry.uid)"
          >
            <!-- 第一行：多选勾选框/条目名（纯净大触控区） + 右侧快捷操作（启停圆点、复制、删除） -->
            <div class="card-row-top">
              <div class="card-row-lead">
                <!-- 批量多选模式圆形复选框 -->
                <button
                  v-if="lorebookState.isBatchMode"
                  class="batch-check-btn"
                  @click.stop="toggleSelectUid(entry.uid)"
                >
                  <i :class="lorebookState.selectedUids.includes(entry.uid) ? 'fa-solid fa-circle-check text-accent' : 'fa-regular fa-circle text-muted'"></i>
                </button>
                <span class="entry-title">{{ entry.comment || '---' }}</span>
              </div>

              <div class="card-quick-actions" v-if="!lorebookState.isBatchMode">
                <!-- 独立启停总开关 (圆点指示灯，右上角独立热区，防误触) -->
                <button
                  class="card-status-toggle-btn"
                  @click.stop="toggleEntryDisable(entry.uid)"
                  :title="entry.disable ? '已停用 (点击开启)' : '已启用 (点击停用)'"
                >
                  <span
                    class="status-indicator-dot"
                    :class="{
                      'dot-gray': entry.disable,
                      'dot-blue': !entry.disable && entry.constant,
                      'dot-purple': !entry.disable && entry.vectorized,
                      'dot-green': !entry.disable && !entry.constant && !entry.vectorized,
                    }"
                  ></span>
                </button>

                <button
                  class="card-act-btn"
                  @click.stop="handleDuplicate(entry.uid, $event)"
                  title="复制词条"
                >
                  <i class="fa-solid fa-clone"></i>
                </button>
                <button
                  class="card-act-btn card-del-btn"
                  @click.stop="confirmDeleteEntry(entry.uid, $event)"
                  title="删除词条"
                >
                  <i class="fa-solid fa-trash-can"></i>
                </button>
                <i class="fa-solid fa-chevron-right chevron-icon"></i>
              </div>
            </div>

            <!-- 第二行：小字放其余信息 (策略、所属分组、停用、位置、顺序、关键词) -->
            <div class="card-row-sub">
              <div class="card-meta-tags">
                <!-- 激活策略灯下拉菜单 (减少误触) -->
                <div
                  class="strategy-pill-dropdown"
                  :class="{
                    'pill-purple': entry.vectorized,
                    'pill-blue': !entry.vectorized && entry.constant,
                    'pill-green': !entry.vectorized && !entry.constant,
                  }"
                  @click.stop
                >
                  <span class="pill-lamp-dot"></span>
                  <select
                    class="strategy-select"
                    :value="getEntryStrategy(entry)"
                    @change="onStrategySelect(entry.uid, $event)"
                  >
                    <option value="green">绿灯</option>
                    <option value="blue">蓝灯</option>
                    <option v-if="ui.showVectorized" value="purple">链接</option>
                  </select>
                  <i class="fa-solid fa-caret-down pill-dropdown-arrow"></i>
                </div>

                <!-- 停用状态注明 -->
                <span v-if="entry.disable" class="badge-tag tag-gray">已停用</span>

                <!-- 所属分组徽章 (纯 UI 视觉分类) -->
                <span v-if="entry.display_group && entry.display_group.trim()" class="badge-tag tag-group" :title="`所属 UI 分组: ${entry.display_group}`">
                  <i class="fa-solid fa-folder"></i>
                  {{ entry.display_group }}
                </span>

                <!-- 酒馆原生互斥组徽章 (如果条目配置了原生互斥组) -->
                <span v-if="entry.group && entry.group.trim()" class="badge-tag tag-mutex" :title="`酒馆原生互斥组 (同组每次仅随机/评分激活一条): ${entry.group}`">
                  <i class="fa-solid fa-arrows-split-up-and-left"></i>
                  互斥: {{ entry.group }}
                </span>

                <!-- 位置与深度注明 -->
                <span v-if="entry.position === 4" class="badge-tag" :class="getDepthRoleClass(entry)">
                  {{ getDepthRoleLabel(entry) }} {{ entry.depth ?? 4 }}
                </span>
                <span v-else-if="getPositionLabel(entry)" class="badge-tag tag-pos">
                  {{ getPositionLabel(entry) }}
                </span>

                <!-- 顺序号与单条预估 Token 微标 -->
                <span class="badge-order">#{{ entry.order ?? 100 }}</span>
                <span class="badge-token" title="正文预估 Token">~{{ estimateTextTokens(entry.content || '') }}tk</span>
              </div>

              <!-- 关键词流 -->
              <div class="card-keywords" v-if="entry.key && entry.key.length > 0">
                <span
                  v-for="(k, idx) in entry.key.slice(0, 3)"
                  :key="idx"
                  class="mini-key-tag"
                >
                  {{ k }}
                </span>
                <span v-if="entry.key.length > 3" class="mini-key-more">
                  +{{ entry.key.length - 3 }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================= 视图 2：条目分组视图 (参照用户提供原型，折叠展开+组统计+组总开关) ================= -->
      <div v-else-if="lorebookState.activeTab === 'groups'" class="groups-view-container">
        <div v-if="entryGroups.length === 0" class="state-icon-box">
          <i class="fa-solid fa-folder-open"></i>
        </div>

        <div v-else class="groups-flow">
          <div
            v-for="(grp, gIdx) in entryGroups"
            :key="grp.name"
            :data-group-name="grp.name"
            class="group-section-card"
            :class="{
              'group-dragging': draggedGroupName === grp.name,
              'group-drop-before': isGroupDropTarget(grp.name, 'before'),
              'group-drop-after': isGroupDropTarget(grp.name, 'after'),
            }"
          >
            <!-- 组行卡片 (拖拽手柄、折叠箭头、分组名、上下排序、启用计数、组总开关) -->
            <div
              class="group-header-row"
              draggable="true"
              @dragstart="onGroupDragStart($event, grp.name)"
              @dragover="onGroupDragOver($event, grp.name)"
              @drop.stop="onGroupDrop($event, grp.name)"
              @dragend="onGroupDragEnd"
              @click="toggleGroupFold(grp.name)"
            >
              <div class="group-lead-info">
                <button
                  v-if="lorebookState.isBatchMode"
                  class="batch-check-btn group-batch-check-btn"
                  @click.stop="toggleSelectGroup(grp.name)"
                  :title="getGroupSelectionState(grp) === 'all' ? '取消全选本组' : '一键全选本组'"
                >
                  <i
                    :class="
                      getGroupSelectionState(grp) === 'all'
                        ? 'fa-solid fa-circle-check text-accent'
                        : getGroupSelectionState(grp) === 'partial'
                        ? 'fa-solid fa-circle-minus text-accent'
                        : 'fa-regular fa-circle text-muted'
                    "
                  ></i>
                </button>
                <span
                  v-if="entryGroups.length > 1"
                  class="group-drag-handle"
                  title="长按或拖拽调整分组顺序"
                  @click.stop
                  @touchstart.stop="onGroupTouchStart($event, grp.name)"
                  @touchmove.stop="onGroupTouchMove($event)"
                  @touchend.stop="onGroupTouchEnd"
                  @touchcancel.stop="onGroupTouchEnd"
                >
                  <i class="fa-solid fa-grip-vertical"></i>
                </span>
                <i
                  class="fa-solid fa-chevron-right group-chevron"
                  :class="{ expanded: lorebookState.expandedGroups[grp.name] }"
                ></i>
                <span class="group-title-text">{{ grp.name }}</span>
              </div>

              <div class="group-actions-right">
                <!-- 分组上下移动排序按钮 -->
                <div v-if="entryGroups.length > 1" class="group-sort-btns" @click.stop>
                  <button
                    class="group-move-btn"
                    :disabled="gIdx === 0"
                    @click.stop="moveGroupOrder(grp.name, -1)"
                    title="上移分组"
                  >
                    <i class="fa-solid fa-angle-up"></i>
                  </button>
                  <button
                    class="group-move-btn"
                    :disabled="gIdx === entryGroups.length - 1"
                    @click.stop="moveGroupOrder(grp.name, 1)"
                    title="下移分组"
                  >
                    <i class="fa-solid fa-angle-down"></i>
                  </button>
                </div>

                <!-- 启用数 / 总数计数 -->
                <span class="group-count-pill" :class="{ 'count-active': grp.enabledCount > 0 }">
                  {{ grp.enabledCount }}/{{ grp.totalCount }}
                </span>

                <!-- 组级一键总开关 (iOS 极简滑动开关) -->
                <button
                  class="group-switch-pill"
                  :class="{ on: grp.allEnabled, half: grp.enabledCount > 0 && !grp.allEnabled }"
                  @click.stop="toggleGroupEnabled(grp.name)"
                  :title="grp.allEnabled ? '全部开启中 (点击全部停用)' : '点击全部开启'"
                >
                  <span class="group-switch-knob"></span>
                </button>
              </div>
            </div>

            <!-- 分组展开后的词条卡片流 -->
            <div
              v-show="lorebookState.expandedGroups[grp.name]"
              class="group-entries-container"
            >
              <div
                v-for="entry in grp.entries"
                :key="entry.uid"
                :data-uid="entry.uid"
                class="entry-card"
                :class="{
                  active: lorebookState.activeUid === entry.uid,
                  disabled: entry.disable,
                  selected: lorebookState.selectedUids.includes(entry.uid),
                }"
                @click="lorebookState.isBatchMode ? toggleSelectUid(entry.uid) : openEntry(entry.uid)"
              >
                <!-- 第一行：标题 + 右侧快捷操作 -->
                <div class="card-row-top">
                  <div class="card-row-lead">
                    <button
                      v-if="lorebookState.isBatchMode"
                      class="batch-check-btn"
                      @click.stop="toggleSelectUid(entry.uid)"
                    >
                      <i :class="lorebookState.selectedUids.includes(entry.uid) ? 'fa-solid fa-circle-check text-accent' : 'fa-regular fa-circle text-muted'"></i>
                    </button>
                    <span class="entry-title">{{ entry.comment || '---' }}</span>
                  </div>

                  <div class="card-quick-actions" v-if="!lorebookState.isBatchMode">
                    <button
                      class="card-status-toggle-btn"
                      @click.stop="toggleEntryDisable(entry.uid)"
                      :title="entry.disable ? '已停用 (点击开启)' : '已启用 (点击停用)'"
                    >
                      <span
                        class="status-indicator-dot"
                        :class="{
                          'dot-gray': entry.disable,
                          'dot-blue': !entry.disable && entry.constant,
                          'dot-purple': !entry.disable && entry.vectorized,
                          'dot-green': !entry.disable && !entry.constant && !entry.vectorized,
                        }"
                      ></span>
                    </button>

                    <button
                      class="card-act-btn"
                      @click.stop="handleDuplicate(entry.uid, $event)"
                      title="复制"
                    >
                      <i class="fa-solid fa-clone"></i>
                    </button>
                    <button
                      class="card-act-btn card-del-btn"
                      @click.stop="confirmDeleteEntry(entry.uid, $event)"
                      title="删除"
                    >
                      <i class="fa-solid fa-trash-can"></i>
                    </button>
                    <i class="fa-solid fa-chevron-right chevron-icon"></i>
                  </div>
                </div>

                <!-- 第二行：策略胶囊与元信息 -->
                <div class="card-row-sub">
                  <div class="card-meta-tags">
                    <!-- 激活策略灯下拉菜单 (减少误触) -->
                    <div
                      class="strategy-pill-dropdown"
                      :class="{
                        'pill-purple': entry.vectorized,
                        'pill-blue': !entry.vectorized && entry.constant,
                        'pill-green': !entry.vectorized && !entry.constant,
                      }"
                      @click.stop
                    >
                      <span class="pill-lamp-dot"></span>
                      <select
                        class="strategy-select"
                        :value="getEntryStrategy(entry)"
                        @change="onStrategySelect(entry.uid, $event)"
                      >
                        <option value="green">绿灯</option>
                        <option value="blue">蓝灯</option>
                        <option v-if="ui.showVectorized" value="purple">链接</option>
                      </select>
                      <i class="fa-solid fa-caret-down pill-dropdown-arrow"></i>
                    </div>
                    <span v-if="entry.disable" class="badge-tag tag-gray">已停用</span>
                    <span v-if="entry.group && entry.group.trim()" class="badge-tag tag-mutex" :title="`酒馆原生互斥组 (同组每次仅随机/评分激活一条): ${entry.group}`">
                      <i class="fa-solid fa-arrows-split-up-and-left"></i>
                      互斥: {{ entry.group }}
                    </span>
                    <span v-if="entry.position === 4" class="badge-tag" :class="getDepthRoleClass(entry)">
                      {{ getDepthRoleLabel(entry) }} {{ entry.depth ?? 4 }}
                    </span>
                    <span v-else-if="getPositionLabel(entry)" class="badge-tag tag-pos">
                      {{ getPositionLabel(entry) }}
                    </span>
                    <span class="badge-order">#{{ entry.order ?? 100 }}</span>
                    <span class="badge-token" title="正文预估 Token">~{{ estimateTextTokens(entry.content || '') }}tk</span>
                  </div>

                  <div class="card-keywords" v-if="entry.key && entry.key.length > 0">
                    <span
                      v-for="(k, idx) in entry.key.slice(0, 2)"
                      :key="idx"
                      class="mini-key-tag"
                    >
                      {{ k }}
                    </span>
                    <span v-if="entry.key.length > 2" class="mini-key-more">
                      +{{ entry.key.length - 2 }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================= 视图 3：世界书状态快照 ================= -->
      <SnapshotsTab v-else-if="lorebookState.activeTab === 'snapshots'" />

      <!-- ================= 视图 4：监控与统计 ================= -->
      <MonitorTab v-else-if="lorebookState.activeTab === 'monitor'" />
    </main>

    <!-- 底部批量整理浮动栏 (仅在 isBatchMode 时浮起) -->
    <Transition name="slide-up">
      <footer v-if="lorebookState.isBatchMode" class="batch-floating-bar">
        <!-- 更多面板点击外部关闭遮罩 -->
        <div
          v-if="showBatchMoreMenu"
          class="batch-more-backdrop"
          @click="showBatchMoreMenu = false; isEditingBatchPins = false"
        ></div>

        <!-- 向上弹出的「更多批量操作 / 自定义底栏」宫格面板 -->
        <Transition name="more-pop">
          <div v-if="showBatchMoreMenu" class="batch-more-popover">
            <div class="batch-more-head">
              <span class="batch-more-title">
                {{ isEditingBatchPins ? '自定义底栏常驻按钮' : '更多批量操作' }}
              </span>
              <div class="batch-more-head-actions">
                <button
                  v-if="isEditingBatchPins"
                  type="button"
                  class="mini-tool-btn"
                  @click="resetBatchPinnedActions"
                >
                  恢复默认
                </button>
                <button
                  type="button"
                  class="mini-tool-btn"
                  :class="{ 'btn-pin-done': isEditingBatchPins }"
                  @click="isEditingBatchPins = !isEditingBatchPins"
                >
                  {{ isEditingBatchPins ? '完成' : '自定义' }}
                </button>
              </div>
            </div>

            <template v-if="isEditingBatchPins">
              <p class="batch-pin-tip">点击切换：高亮为常驻底栏，未高亮收纳在「更多」菜单</p>
              <div class="batch-more-grid">
                <button
                  v-for="act in visibleBatchActions"
                  :key="act.id"
                  type="button"
                  class="batch-more-cell"
                  :class="{ pinned: ui.batchPinnedActions.includes(act.id) }"
                  @click="toggleBatchPinnedAction(act.id)"
                >
                  <span v-if="act.dotClass" class="batch-light-dot" :class="act.dotClass"></span>
                  <i v-else :class="act.icon"></i>
                  <span class="batch-more-cell-label">{{ act.label }}</span>
                </button>
              </div>
            </template>

            <template v-else>
              <div v-if="moreBatchActions.length === 0" class="batch-more-empty">
                全部操作均已常驻底栏，可点右上角「自定义」收纳
              </div>
              <div v-else class="batch-more-grid">
                <button
                  v-for="act in moreBatchActions"
                  :key="act.id"
                  type="button"
                  class="batch-more-cell"
                  :class="{ danger: act.danger }"
                  :disabled="isBatchActionDisabled(act.id)"
                  @click="executeBatchAction(act.id, true)"
                  :title="act.title"
                >
                  <span v-if="act.dotClass" class="batch-light-dot" :class="act.dotClass"></span>
                  <i v-else :class="act.icon"></i>
                  <span class="batch-more-cell-label">{{ act.label }}</span>
                </button>
              </div>
            </template>
          </div>
        </Transition>

        <div class="batch-bar-lead">
          <div class="batch-counter-box">
            <span class="batch-count-text">已选 {{ lorebookState.selectedUids.length }}/{{ filteredEntries.length }}</span>
            <span v-if="lorebookState.isRangeMode" class="badge-tag tag-range">连选模式中</span>
          </div>

          <!-- 快捷勾选控制 + 固定退出按钮 -->
          <div class="batch-select-shortcuts">
            <button
              class="batch-tool-btn"
              :class="{ active: lorebookState.selectedUids.length === filteredEntries.length && filteredEntries.length > 0 }"
              @click="lorebookState.selectedUids.length === filteredEntries.length ? deselectAll() : selectAll()"
              :title="lorebookState.selectedUids.length === filteredEntries.length ? '取消全选' : '全选'"
            >
              <i class="fa-solid fa-check-double"></i>
            </button>
            <button
              class="batch-tool-btn"
              @click="invertSelection"
              title="反选"
            >
              <i class="fa-solid fa-shuffle"></i>
            </button>
            <button
              class="batch-tool-btn"
              :class="{ active: lorebookState.isRangeMode }"
              @click="lorebookState.isRangeMode = !lorebookState.isRangeMode"
              :title="lorebookState.isRangeMode ? '连选模式已开启 (点击关闭)' : '开启连选模式 (点击首尾自动区间勾选)'"
            >
              <i class="fa-solid fa-arrows-left-right-to-line"></i>
            </button>
            <button
              class="batch-tool-btn btn-exit-batch"
              @click="closeBatchBar"
              title="完成并退出多选"
            >
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        <!-- 第二行：常驻按钮 + 右侧固定「更多 (⋯)」按钮 -->
        <div class="batch-actions-bar-wrap">
          <div class="batch-actions-scroll">
            <button
              v-for="act in pinnedBatchActions"
              :key="act.id"
              class="batch-action-item"
              :class="{ danger: act.danger }"
              :disabled="isBatchActionDisabled(act.id)"
              @click="executeBatchAction(act.id)"
              :title="act.title"
            >
              <span v-if="act.dotClass" class="batch-light-dot" :class="act.dotClass"></span>
              <i v-else :class="act.icon"></i>
            </button>
          </div>

          <button
            class="batch-action-item batch-more-trigger"
            :class="{ active: showBatchMoreMenu }"
            @click="showBatchMoreMenu = !showBatchMoreMenu; if (!showBatchMoreMenu) isEditingBatchPins = false;"
            title="更多批量操作与自定义"
          >
            <i class="fa-solid fa-ellipsis"></i>
            <span v-if="moreBatchActions.length > 0" class="more-count-badge">{{ moreBatchActions.length }}</span>
          </button>
        </div>
      </footer>
    </Transition>

    <!-- 手机端悬浮新建按钮 FAB (在条目和分组模式下可用) -->
    <button
      v-if="!lorebookState.isBatchMode && (lorebookState.activeTab === 'entries' || lorebookState.activeTab === 'groups')"
      class="mobile-fab"
      :disabled="!lorebookState.currentBook"
      @click="addNewEntry"
      title="新建词条"
    >
      <i class="fa-solid fa-plus"></i>
    </button>

    <!-- 内联弹窗：新建世界书 -->
    <div v-if="showNewBookModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">新建世界书</span>
          </div>
          <button class="icon-btn-ghost" @click="showNewBookModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-input-row">
          <i class="fa-solid fa-folder-plus modal-sub-icon"></i>
          <input
            v-model="newBookName"
            type="text"
            placeholder="输入新世界书名称..."
            class="modal-input"
            @keydown.enter="handleCreateBook"
            autofocus
          />
        </div>
        <div class="modal-btns">
          <button class="icon-btn" @click="showNewBookModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="handleCreateBook" title="创建">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 内联弹窗：重命名世界书 -->
    <div v-if="showRenameBookModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">重命名</span>
          </div>
          <button class="icon-btn-ghost" @click="showRenameBookModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-input-row">
          <i class="fa-solid fa-pen-to-square modal-sub-icon"></i>
          <input
            v-model="renameBookName"
            type="text"
            placeholder="输入新名称..."
            class="modal-input"
            @keydown.enter="handleRenameBook"
            autofocus
          />
        </div>
        <div class="modal-btns">
          <button class="icon-btn" @click="showRenameBookModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="handleRenameBook" title="确定">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 内联弹窗：批量修改分组 -->
    <div v-if="showBatchGroupModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">移动分组</span>
          </div>
          <button class="icon-btn-ghost" @click="showBatchGroupModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-group-select-section">
          <!-- 快捷选择已有分组下拉框 -->
          <div class="modal-field-block">
            <span class="modal-field-label">移动至现有分组：</span>
            <div class="modal-select-row">
              <i class="fa-solid fa-list-check modal-sub-icon"></i>
              <select v-model="batchGroupName" class="modal-select-field">
                <option value="">(移出当前分组 / 未分组)</option>
                <option v-for="g in entryGroups" :key="g.name" :value="g.name">
                  {{ g.name }} ({{ g.totalCount }}条)
                </option>
              </select>
            </div>
          </div>

          <!-- 快速点击分组胶囊 -->
          <div class="modal-group-chips">
            <button
              type="button"
              class="modal-group-chip"
              :class="{ active: batchGroupName === '' }"
              @click="batchGroupName = ''"
            >
              未分组
            </button>
            <button
              v-for="g in entryGroups"
              :key="g.name"
              type="button"
              class="modal-group-chip"
              :class="{ active: batchGroupName === g.name }"
              @click="batchGroupName = g.name"
            >
              {{ g.name }}
            </button>
          </div>

          <!-- 或输入/新建分组名称 -->
          <div class="modal-field-block">
            <span class="modal-field-label">或输入新分组名称：</span>
            <div class="modal-input-row">
              <i class="fa-solid fa-folder modal-sub-icon"></i>
              <input
                v-model="batchGroupName"
                type="text"
                placeholder="输入分组名称 (留空为未分组)..."
                class="modal-input"
                @keydown.enter="handleExecuteBatchGroup"
              />
            </div>
          </div>
        </div>
        <div class="modal-btns">
          <button class="icon-btn" @click="showBatchGroupModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="handleExecuteBatchGroup" title="确定">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 内联弹窗：批量导入 JSON -->
    <div v-if="showImportModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box import-modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">导入词条</span>
          </div>
          <button class="icon-btn-ghost" @click="showImportModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <textarea
          v-model="importJsonText"
          placeholder="粘贴世界书 JSON 数据内容，或从文件导入..."
          class="import-textarea"
        ></textarea>
        <div class="import-actions-row">
          <input
            ref="fileInputRef"
            type="file"
            accept=".json"
            style="display: none"
            @change="handleFileInput"
          />
          <button class="pill-btn" @click="fileInputRef?.click()">
            <i class="fa-solid fa-folder-open"></i>
            <span>选择文件</span>
          </button>
          <div class="right-btns">
            <button class="icon-btn" @click="showImportModal = false" title="取消">
              <i class="fa-solid fa-xmark"></i>
            </button>
            <button class="icon-btn btn-accent" @click="handlePasteImport" title="导入">
              <i class="fa-solid fa-check"></i>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 独立弹窗组件：操作日志 / 批量管理世界书 -->
    <HistoryModal :open="showHistoryModal" @close="showHistoryModal = false" />
    <BackupModal
      :open="showBackupModal"
      :book-name="lorebookState.currentBook"
      @close="showBackupModal = false"
    />
    <BatchBookModal
      :open="showBatchBookModal"
      :initial-tab="batchBookTab"
      @close="showBatchBookModal = false"
    />

    <!-- 内联弹窗：确认删除当前世界书 -->
    <div v-if="showDeleteBookModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">删除世界书</span>
          </div>
          <button class="icon-btn-ghost" @click="showDeleteBookModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <p class="modal-confirm-msg">确定要彻底删除世界书《{{ lorebookState.currentBook }}》吗？此操作无法撤销。</p>
        <div class="modal-btns">
          <button class="icon-btn" @click="showDeleteBookModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-danger-action" @click="showDeleteBookModal = false; deleteCurrentBook()" title="彻底删除">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 内联弹窗：确认批量删除 -->
    <div v-if="showBatchDeleteModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">批量删除</span>
          </div>
          <button class="icon-btn-ghost" @click="showBatchDeleteModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <p class="modal-confirm-msg">确定要批量删除已选中的 {{ lorebookState.selectedUids.length }} 个条目吗？此操作无法撤销。</p>
        <div class="modal-btns">
          <button class="icon-btn" @click="showBatchDeleteModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-danger-action" @click="showBatchDeleteModal = false; batchDelete()" title="批量删除">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 独立弹窗组件：批量顺序/位置深度/跨书转移 & 全局查找替换 -->
    <BatchOrderPosModals
      :show-order="showBatchOrderModal"
      :show-pos="showBatchPosModal"
      :show-transfer="showBatchTransferModal"
      @close-order="showBatchOrderModal = false"
      @close-pos="showBatchPosModal = false"
      @close-transfer="showBatchTransferModal = false"
    />
    <GlobalReplaceModal
      :open="showGlobalReplaceModal"
      :prefer-selected="globalReplacePreferSelected"
      @close="showGlobalReplaceModal = false"
    />

    <!-- 内联弹窗：确认删除单条词条 -->
    <div v-if="entryToDelete !== null" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">删除词条</span>
          </div>
          <button class="icon-btn-ghost" @click="entryToDelete = null">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <p class="modal-confirm-msg">确定要删除词条 #{{ entryToDelete }} 吗？</p>
        <div class="modal-btns">
          <button class="icon-btn" @click="entryToDelete = null" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-danger-action" @click="handleExecuteDeleteEntry" title="删除">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

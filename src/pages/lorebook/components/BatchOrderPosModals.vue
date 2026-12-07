<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  lorebookState,
  filteredEntries,
  entryGroups,
  batchAdjustOrder,
  batchAdjustPositionAndDepth,
  batchTransferEntries,
} from '@/state/lorebook';
import { toast } from '@/st/toast';

const props = defineProps<{
  showOrder: boolean;
  showPos: boolean;
  showTransfer: boolean;
}>();

const emit = defineEmits<{
  (e: 'close-order'): void;
  (e: 'close-pos'): void;
  (e: 'close-transfer'): void;
}>();

// ================= 批量调整顺序 =================
const batchOrderScope = ref<'selected' | 'from_start'>('selected');
const batchOrderStartUid = ref<number | null>(null);
const batchOrderStartVal = ref<number>(100);
const batchOrderStep = ref<number>(1);

const batchOrderQuickSteps = [
  { value: 1, label: '+1' },
  { value: 2, label: '+2' },
  { value: 5, label: '+5' },
  { value: 10, label: '+10' },
  { value: 0, label: '0 (同值)' },
  { value: -1, label: '-1' },
];

const currentViewOrderedEntries = computed(() => {
  if (lorebookState.activeTab === 'groups') {
    return entryGroups.value.flatMap(g => g.entries);
  }
  return filteredEntries.value;
});

const batchOrderCandidateEntries = computed(() => {
  const ordered = currentViewOrderedEntries.value;
  if (batchOrderScope.value === 'selected') {
    const selectedSet = new Set(lorebookState.selectedUids);
    return ordered.filter(e => selectedSet.has(e.uid));
  }
  return ordered;
});

const batchOrderTargetEntries = computed(() => {
  const base = batchOrderCandidateEntries.value;
  if (base.length === 0) return [];
  if (batchOrderStartUid.value === null) return base;
  const idx = base.findIndex(e => e.uid === batchOrderStartUid.value);
  if (idx === -1) return base;
  return base.slice(idx);
});

const batchOrderPreviewList = computed(() => {
  const start = Number.isFinite(Number(batchOrderStartVal.value)) ? Number(batchOrderStartVal.value) : 100;
  const step = Number.isFinite(Number(batchOrderStep.value)) ? Number(batchOrderStep.value) : 1;
  return batchOrderTargetEntries.value.map((entry, idx) => ({
    uid: entry.uid,
    title: entry.comment || `#${entry.uid}`,
    oldOrder: entry.order ?? 100,
    newOrder: Math.round(start + idx * step),
  }));
});

function syncBatchOrderStartEntry(uid: number | null) {
  batchOrderStartUid.value = uid;
  if (uid === null) return;
  const target = currentViewOrderedEntries.value.find(e => e.uid === uid);
  if (target) {
    batchOrderStartVal.value = target.order ?? 100;
  }
}

watch(
  () => props.showOrder,
  isOpen => {
    if (!isOpen) return;
    const ordered = currentViewOrderedEntries.value;
    if (ordered.length === 0) return;
    const selectedSet = new Set(lorebookState.selectedUids);
    const orderedSelected = ordered.filter(e => selectedSet.has(e.uid));
    batchOrderScope.value = orderedSelected.length >= 2 ? 'selected' : 'from_start';
    const defaultStart = orderedSelected[0] || ordered[0];
    syncBatchOrderStartEntry(defaultStart ? defaultStart.uid : null);
    batchOrderStep.value = 1;
  },
);

function setBatchOrderScope(scope: 'selected' | 'from_start') {
  if (scope === 'selected' && lorebookState.selectedUids.length === 0) return;
  batchOrderScope.value = scope;
  const candidates = batchOrderCandidateEntries.value;
  if (candidates.length > 0) {
    const exists = candidates.some(e => e.uid === batchOrderStartUid.value);
    if (!exists) {
      syncBatchOrderStartEntry(candidates[0].uid);
    }
  }
}

function onBatchOrderStartChange(event: Event) {
  const val = Number((event.target as HTMLSelectElement).value);
  if (!Number.isNaN(val)) {
    syncBatchOrderStartEntry(val);
  }
}

function handleExecuteBatchOrder() {
  const targetUids = batchOrderTargetEntries.value.map(e => e.uid);
  if (targetUids.length === 0) return;
  const start = Number.isFinite(Number(batchOrderStartVal.value)) ? Number(batchOrderStartVal.value) : 100;
  const step = Number.isFinite(Number(batchOrderStep.value)) ? Number(batchOrderStep.value) : 1;
  batchAdjustOrder(targetUids, start, step);
  emit('close-order');
}

// ================= 批量修改插入位置与深度 =================
const batchPosKey = ref('4_0');
const batchDepthMode = ref<'fixed' | 'increment' | 'keep'>('fixed');
const batchDepthStart = ref<number>(4);
const batchDepthStep = ref<number>(1);

const batchPositionOptions = [
  { pos: 0, role: 0, label: '角色定义前 (↑Char)' },
  { pos: 1, role: 0, label: '角色定义后 (↓Char)' },
  { pos: 5, role: 0, label: '示例消息前 (↑EM)' },
  { pos: 6, role: 0, label: '示例消息后 (↓EM)' },
  { pos: 2, role: 0, label: '作者注释前 (↑AN)' },
  { pos: 3, role: 0, label: '作者注释后 (↓AN)' },
  { pos: 4, role: 0, label: 'D系统 (深度注入)' },
  { pos: 4, role: 1, label: 'D用户 (深度注入)' },
  { pos: 4, role: 2, label: 'Dai (深度注入)' },
  { pos: 7, role: 0, label: '锚点 (Outlet)' },
];

const batchPosSelectedEntries = computed(() => {
  const selectedSet = new Set(lorebookState.selectedUids);
  return currentViewOrderedEntries.value.filter(e => selectedSet.has(e.uid));
});

const batchPosIsDepthMode = computed(() => batchPosKey.value.startsWith('4_'));

function getDepthRoleLabel(role?: number): string {
  if (role === 1) return 'D用户';
  if (role === 2) return 'Dai';
  return 'D系统';
}

function getPositionLabel(pos?: number): string {
  switch (pos) {
    case 0: return '角色前';
    case 1: return '角色后';
    case 2: return '作者注释前';
    case 3: return '作者注释后';
    case 5: return '示例前';
    case 6: return '示例后';
    case 7: return '锚点';
    default: return '';
  }
}

function formatEntryPosShort(pos: number, role: number | undefined, depth: number): string {
  if (pos === 4) {
    return `${getDepthRoleLabel(role)} ${depth}`;
  }
  return getPositionLabel(pos) || `位置${pos}`;
}

const batchPosPreviewList = computed(() => {
  const [pos, role] = batchPosKey.value.split('_').map(Number);
  const startDepth = Number.isFinite(Number(batchDepthStart.value)) ? Number(batchDepthStart.value) : 4;
  const step = Number.isFinite(Number(batchDepthStep.value)) ? Number(batchDepthStep.value) : 0;

  return batchPosSelectedEntries.value.map((entry, idx) => {
    const oldLabel = formatEntryPosShort(entry.position ?? 0, entry.role, entry.depth ?? 4);
    let targetDepth = entry.depth ?? 4;
    if (pos === 4) {
      if (batchDepthMode.value === 'fixed') {
        targetDepth = Math.max(0, Math.min(100, Math.round(startDepth)));
      } else if (batchDepthMode.value === 'increment') {
        targetDepth = Math.max(0, Math.min(100, Math.round(startDepth + idx * step)));
      }
    }
    const newLabel = formatEntryPosShort(pos, role, targetDepth);
    return {
      uid: entry.uid,
      title: entry.comment || `#${entry.uid}`,
      oldLabel,
      newLabel,
      changed: oldLabel !== newLabel,
    };
  });
});

watch(
  () => props.showPos,
  isOpen => {
    if (!isOpen || batchPosSelectedEntries.value.length === 0) return;
    const first = batchPosSelectedEntries.value[0];
    batchPosKey.value = `${first.position ?? 0}_${first.role ?? 0}`;
    batchDepthMode.value = 'fixed';
    batchDepthStart.value = first.depth ?? 4;
    batchDepthStep.value = 1;
  },
);

function handleExecuteBatchPos() {
  const targetUids = batchPosSelectedEntries.value.map(e => e.uid);
  if (targetUids.length === 0) return;
  const [position, role] = batchPosKey.value.split('_').map(Number);
  batchAdjustPositionAndDepth({
    targetUids,
    position,
    role,
    depthMode: batchDepthMode.value,
    startDepth: Number(batchDepthStart.value),
    depthStep: Number(batchDepthStep.value),
  });
  emit('close-pos');
}

// ================= 跨世界书批量复制 / 移动 =================
const batchTransferTargetBook = ref('');
const batchTransferMode = ref<'copy' | 'move'>('copy');
const batchTransferGroupMode = ref<'keep' | 'custom'>('keep');
const batchTransferCustomGroup = ref('');
const isBatchTransferring = ref(false);

const availableTransferTargetBooks = computed(() =>
  lorebookState.books.filter(b => b !== lorebookState.currentBook),
);

watch(
  () => props.showTransfer,
  isOpen => {
    if (!isOpen) return;
    if (availableTransferTargetBooks.value.length === 0) {
      toast('暂无其他可复制或移动的目标世界书', 'warning');
      emit('close-transfer');
      return;
    }
    if (!availableTransferTargetBooks.value.includes(batchTransferTargetBook.value)) {
      batchTransferTargetBook.value = availableTransferTargetBooks.value[0];
    }
    batchTransferMode.value = 'copy';
    batchTransferGroupMode.value = 'keep';
    batchTransferCustomGroup.value = '';
  },
);

async function handleExecuteBatchTransfer() {
  if (isBatchTransferring.value || !batchTransferTargetBook.value) return;
  isBatchTransferring.value = true;
  try {
    const ok = await batchTransferEntries({
      targetBook: batchTransferTargetBook.value,
      mode: batchTransferMode.value,
      targetGroupMode: batchTransferGroupMode.value,
      customGroup: batchTransferCustomGroup.value,
    });
    if (ok) {
      emit('close-transfer');
    }
  } finally {
    isBatchTransferring.value = false;
  }
}
</script>

<template>
  <!-- 批量调整插入顺序 -->
  <div v-if="showOrder" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box batch-order-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-arrow-down-1-9 text-accent"></i>
          <span class="modal-title-text">批量调整顺序</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close-order')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="batch-order-body">
        <div class="modal-field-block">
          <span class="modal-field-label">作用范围：</span>
          <div class="batch-order-scope-tabs">
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchOrderScope === 'selected' }"
              :disabled="lorebookState.selectedUids.length === 0"
              @click="setBatchOrderScope('selected')"
            >
              仅已勾选 ({{ lorebookState.selectedUids.length }})
            </button>
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchOrderScope === 'from_start' }"
              @click="setBatchOrderScope('from_start')"
            >
              从起始点向后连续
            </button>
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">起始条目（此条之前的条目保持原顺序）：</span>
          <div class="modal-select-row">
            <i class="fa-solid fa-flag-checkered modal-sub-icon"></i>
            <select
              :value="batchOrderStartUid ?? ''"
              @change="onBatchOrderStartChange"
              class="modal-select-field"
            >
              <option
                v-for="(entry, idx) in batchOrderCandidateEntries"
                :key="entry.uid"
                :value="entry.uid"
              >
                {{ idx + 1 }}. {{ entry.comment || '---' }} (#{{ entry.order ?? 100 }})
              </option>
            </select>
          </div>
        </div>

        <div class="batch-order-inputs-row">
          <div class="modal-field-block">
            <span class="modal-field-label">起始顺序值：</span>
            <div class="modal-input-row">
              <i class="fa-solid fa-hashtag modal-sub-icon"></i>
              <input
                v-model.number="batchOrderStartVal"
                type="number"
                class="modal-input"
                placeholder="例如: 100"
              />
            </div>
          </div>

          <div class="modal-field-block">
            <span class="modal-field-label">每条递增步长：</span>
            <div class="modal-input-row">
              <i class="fa-solid fa-arrow-up-right-dots modal-sub-icon"></i>
              <input
                v-model.number="batchOrderStep"
                type="number"
                class="modal-input"
                placeholder="例如: 1"
              />
            </div>
          </div>
        </div>

        <div class="modal-group-chips">
          <button
            v-for="item in batchOrderQuickSteps"
            :key="item.value"
            type="button"
            class="modal-group-chip"
            :class="{ active: batchOrderStep === item.value }"
            @click="batchOrderStep = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">调整预览（共 {{ batchOrderPreviewList.length }} 条）：</span>
          <div class="batch-order-preview-scroll">
            <div
              v-for="(item, idx) in batchOrderPreviewList"
              :key="item.uid"
              class="batch-order-preview-row"
            >
              <span class="preview-seq">{{ idx + 1 }}.</span>
              <span class="preview-entry-title">{{ item.title }}</span>
              <span class="preview-order-diff">
                <span class="preview-old-order">#{{ item.oldOrder }}</span>
                <i class="fa-solid fa-arrow-right preview-arrow"></i>
                <span class="preview-new-order" :class="{ changed: item.oldOrder !== item.newOrder }">#{{ item.newOrder }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-btns">
        <button class="icon-btn" @click="emit('close-order')" title="取消">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <button
          class="icon-btn btn-accent"
          :disabled="batchOrderPreviewList.length === 0"
          @click="handleExecuteBatchOrder"
          title="应用顺序调整"
        >
          <i class="fa-solid fa-check"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- 批量修改插入位置与深度 -->
  <div v-if="showPos" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box batch-order-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-location-dot text-accent"></i>
          <span class="modal-title-text">批量位置深度</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close-pos')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="batch-order-body">
        <div class="modal-field-block">
          <span class="modal-field-label">目标插入位置（已选 {{ batchPosSelectedEntries.length }} 条）：</span>
          <div class="modal-select-row">
            <i class="fa-solid fa-location-dot modal-sub-icon"></i>
            <select v-model="batchPosKey" class="modal-select-field">
              <option
                v-for="opt in batchPositionOptions"
                :key="`${opt.pos}_${opt.role}`"
                :value="`${opt.pos}_${opt.role}`"
              >
                {{ opt.label }}
              </option>
            </select>
          </div>
        </div>

        <template v-if="batchPosIsDepthMode">
          <div class="modal-field-block">
            <span class="modal-field-label">深度设置方式：</span>
            <div class="batch-order-scope-tabs">
              <button
                type="button"
                class="batch-order-scope-btn"
                :class="{ active: batchDepthMode === 'fixed' }"
                @click="batchDepthMode = 'fixed'"
              >
                统一深度
              </button>
              <button
                type="button"
                class="batch-order-scope-btn"
                :class="{ active: batchDepthMode === 'increment' }"
                @click="batchDepthMode = 'increment'"
              >
                递增深度
              </button>
              <button
                type="button"
                class="batch-order-scope-btn"
                :class="{ active: batchDepthMode === 'keep' }"
                @click="batchDepthMode = 'keep'"
              >
                保持原深度
              </button>
            </div>
          </div>

          <div v-if="batchDepthMode === 'fixed'" class="modal-field-block">
            <span class="modal-field-label">统一深度值 (0-100)：</span>
            <div class="modal-input-row">
              <i class="fa-solid fa-layer-group modal-sub-icon"></i>
              <input
                v-model.number="batchDepthStart"
                type="number"
                min="0"
                max="100"
                class="modal-input"
                placeholder="默认 4"
              />
            </div>
          </div>

          <div v-else-if="batchDepthMode === 'increment'" class="batch-order-inputs-row">
            <div class="modal-field-block">
              <span class="modal-field-label">起始深度：</span>
              <div class="modal-input-row">
                <i class="fa-solid fa-layer-group modal-sub-icon"></i>
                <input v-model.number="batchDepthStart" type="number" min="0" max="100" class="modal-input" />
              </div>
            </div>
            <div class="modal-field-block">
              <span class="modal-field-label">每条步长：</span>
              <div class="modal-input-row">
                <i class="fa-solid fa-arrow-up-right-dots modal-sub-icon"></i>
                <input v-model.number="batchDepthStep" type="number" class="modal-input" />
              </div>
            </div>
          </div>
        </template>

        <div class="modal-field-block">
          <span class="modal-field-label">修改预览（共 {{ batchPosPreviewList.length }} 条）：</span>
          <div class="batch-order-preview-scroll">
            <div
              v-for="(item, idx) in batchPosPreviewList"
              :key="item.uid"
              class="batch-order-preview-row"
            >
              <span class="preview-seq">{{ idx + 1 }}.</span>
              <span class="preview-entry-title">{{ item.title }}</span>
              <span class="preview-order-diff">
                <span class="preview-old-order">{{ item.oldLabel }}</span>
                <i class="fa-solid fa-arrow-right preview-arrow"></i>
                <span class="preview-new-order" :class="{ changed: item.changed }">{{ item.newLabel }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-btns">
        <button class="icon-btn" @click="emit('close-pos')" title="取消">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <button
          class="icon-btn btn-accent"
          :disabled="batchPosPreviewList.length === 0"
          @click="handleExecuteBatchPos"
          title="应用位置与深度调整"
        >
          <i class="fa-solid fa-check"></i>
        </button>
      </div>
    </div>
  </div>

  <!-- 跨世界书批量复制 / 移动 -->
  <div v-if="showTransfer" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box batch-order-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-share-from-square text-accent"></i>
          <span class="modal-title-text">跨书复制 / 移动</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close-transfer')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="batch-order-body">
        <div class="modal-field-block">
          <span class="modal-field-label">操作方式（已选 {{ lorebookState.selectedUids.length }} 条）：</span>
          <div class="batch-order-scope-tabs">
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchTransferMode === 'copy' }"
              @click="batchTransferMode = 'copy'"
            >
              复制到目标书
            </button>
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchTransferMode === 'move' }"
              @click="batchTransferMode = 'move'"
            >
              移动到目标书
            </button>
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">目标世界书：</span>
          <div class="modal-select-row">
            <i class="fa-solid fa-book-bookmark modal-sub-icon"></i>
            <select v-model="batchTransferTargetBook" class="modal-select-field">
              <option v-for="b in availableTransferTargetBooks" :key="b" :value="b">
                {{ b }}
              </option>
            </select>
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">目标分组处理：</span>
          <div class="batch-order-scope-tabs">
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchTransferGroupMode === 'keep' }"
              @click="batchTransferGroupMode = 'keep'"
            >
              保留原分组
            </button>
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: batchTransferGroupMode === 'custom' }"
              @click="batchTransferGroupMode = 'custom'"
            >
              指定分组
            </button>
          </div>
        </div>

        <div v-if="batchTransferGroupMode === 'custom'" class="modal-field-block">
          <span class="modal-field-label">目标分组名称（留空则为未分组）：</span>
          <div class="modal-input-row">
            <i class="fa-solid fa-folder modal-sub-icon"></i>
            <input
              v-model="batchTransferCustomGroup"
              type="text"
              class="modal-input"
              placeholder="输入目标分组名..."
            />
          </div>
        </div>

        <p class="modal-confirm-msg" v-if="batchTransferMode === 'move'">
          注意：「移动」会从当前世界书《{{ lorebookState.currentBook }}》中移除已选条目并写入目标书（支持在历史日志中撤回）。
        </p>
      </div>

      <div class="modal-btns">
        <button class="icon-btn" @click="emit('close-transfer')" title="取消">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <button
          class="icon-btn btn-accent"
          :disabled="!batchTransferTargetBook || isBatchTransferring"
          @click="handleExecuteBatchTransfer"
          title="确认执行"
        >
          <i class="fa-solid" :class="isBatchTransferring ? 'fa-spinner fa-spin' : 'fa-check'"></i>
        </button>
      </div>
    </div>
  </div>
</template>

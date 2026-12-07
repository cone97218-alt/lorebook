<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { lorebookState, batchGlobalSearchReplace } from '@/state/lorebook';

const props = defineProps<{
  open: boolean;
  preferSelected?: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const globalReplaceScope = ref<'all' | 'selected'>('all');
const globalSearchText = ref('');
const globalReplaceText = ref('');
const globalReplaceCaseSensitive = ref(false);
const globalReplaceInComment = ref(true);
const globalReplaceInKeys = ref(true);
const globalReplaceInContent = ref(true);

watch(
  () => props.open,
  isOpen => {
    if (isOpen) {
      globalReplaceScope.value =
        props.preferSelected && lorebookState.selectedUids.length > 0 ? 'selected' : 'all';
      if (!globalSearchText.value && lorebookState.searchQuery.trim()) {
        globalSearchText.value = lorebookState.searchQuery.trim();
      }
    }
  },
);

const globalReplacePreview = computed(() => {
  const query = globalSearchText.value;
  if (!query || !lorebookState.bookData) {
    return {
      totalEntriesMatched: 0,
      totalHits: 0,
      items: [] as Array<{ uid: number; title: string; hits: number; fields: string[] }>,
    };
  }

  const targetEntries =
    globalReplaceScope.value === 'selected'
      ? lorebookState.selectedUids
          .map(uid => lorebookState.bookData!.entries[uid])
          .filter(Boolean)
      : Object.values(lorebookState.bookData.entries).sort(
          (a, b) => (a.order ?? 100) - (b.order ?? 100) || a.uid - b.uid,
        );

  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, globalReplaceCaseSensitive.value ? 'g' : 'gi');

  let totalHits = 0;
  const items: Array<{ uid: number; title: string; hits: number; fields: string[] }> = [];

  for (const entry of targetEntries) {
    let entryHits = 0;
    const fields: string[] = [];

    if (globalReplaceInComment.value && entry.comment) {
      const m = entry.comment.match(regex);
      if (m?.length) {
        entryHits += m.length;
        fields.push('标题');
      }
    }

    if (globalReplaceInKeys.value) {
      let keyHits = 0;
      for (const k of entry.key || []) {
        const m = k.match(regex);
        if (m?.length) keyHits += m.length;
      }
      for (const k of entry.keysecondary || []) {
        const m = k.match(regex);
        if (m?.length) keyHits += m.length;
      }
      if (keyHits > 0) {
        entryHits += keyHits;
        fields.push('触发词');
      }
    }

    if (globalReplaceInContent.value && entry.content) {
      const m = entry.content.match(regex);
      if (m?.length) {
        entryHits += m.length;
        fields.push('正文');
      }
    }

    if (entryHits > 0) {
      totalHits += entryHits;
      items.push({
        uid: entry.uid,
        title: entry.comment || `#${entry.uid}`,
        hits: entryHits,
        fields,
      });
    }
  }

  return {
    totalEntriesMatched: items.length,
    totalHits,
    items,
  };
});

function handleExecuteGlobalReplace() {
  if (!globalSearchText.value) return;
  const res = batchGlobalSearchReplace({
    scope: globalReplaceScope.value,
    searchText: globalSearchText.value,
    replaceText: globalReplaceText.value,
    caseSensitive: globalReplaceCaseSensitive.value,
    inComment: globalReplaceInComment.value,
    inKeys: globalReplaceInKeys.value,
    inContent: globalReplaceInContent.value,
  });
  if (res.totalReplacements > 0) {
    emit('close');
  }
}
</script>

<template>
  <div v-if="open" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box batch-order-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-repeat text-accent"></i>
          <span class="modal-title-text">查找与替换</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="batch-order-body">
        <div class="modal-field-block">
          <span class="modal-field-label">查找范围：</span>
          <div class="batch-order-scope-tabs">
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: globalReplaceScope === 'all' }"
              @click="globalReplaceScope = 'all'"
            >
              整本世界书
            </button>
            <button
              type="button"
              class="batch-order-scope-btn"
              :class="{ active: globalReplaceScope === 'selected' }"
              :disabled="lorebookState.selectedUids.length === 0"
              @click="globalReplaceScope = 'selected'"
            >
              仅已勾选 ({{ lorebookState.selectedUids.length }})
            </button>
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">查找文本：</span>
          <div class="modal-input-row">
            <i class="fa-solid fa-magnifying-glass modal-sub-icon"></i>
            <input
              v-model="globalSearchText"
              type="text"
              class="modal-input"
              placeholder="输入要查找的词或片段..."
              autofocus
            />
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">替换为：</span>
          <div class="modal-input-row">
            <i class="fa-solid fa-arrow-right-arrow-left modal-sub-icon"></i>
            <input
              v-model="globalReplaceText"
              type="text"
              class="modal-input"
              placeholder="输入替换内容 (留空表示删除匹配文本)..."
            />
          </div>
        </div>

        <div class="modal-field-block">
          <span class="modal-field-label">目标字段与选项：</span>
          <div class="modal-group-chips">
            <button
              type="button"
              class="modal-group-chip"
              :class="{ active: globalReplaceInComment }"
              @click="globalReplaceInComment = !globalReplaceInComment"
            >
              标题
            </button>
            <button
              type="button"
              class="modal-group-chip"
              :class="{ active: globalReplaceInKeys }"
              @click="globalReplaceInKeys = !globalReplaceInKeys"
            >
              触发词
            </button>
            <button
              type="button"
              class="modal-group-chip"
              :class="{ active: globalReplaceInContent }"
              @click="globalReplaceInContent = !globalReplaceInContent"
            >
              正文
            </button>
            <button
              type="button"
              class="modal-group-chip"
              :class="{ active: globalReplaceCaseSensitive }"
              @click="globalReplaceCaseSensitive = !globalReplaceCaseSensitive"
            >
              区分大小写
            </button>
          </div>
        </div>

        <div class="modal-field-block" v-if="globalSearchText">
          <span class="modal-field-label">
            命中 {{ globalReplacePreview.totalEntriesMatched }} 个条目，共 {{ globalReplacePreview.totalHits }} 处匹配：
          </span>
          <div v-if="globalReplacePreview.items.length > 0" class="batch-order-preview-scroll">
            <div
              v-for="(item, idx) in globalReplacePreview.items"
              :key="item.uid"
              class="batch-order-preview-row"
            >
              <span class="preview-seq">{{ idx + 1 }}.</span>
              <span class="preview-entry-title">{{ item.title }}</span>
              <span class="preview-match-meta">
                <span class="preview-fields-tag">{{ item.fields.join('/') }}</span>
                <span class="preview-hits-count">{{ item.hits }}处</span>
              </span>
            </div>
          </div>
          <div v-else class="replace-empty-hint">未匹配到任何条目</div>
        </div>
      </div>

      <div class="modal-btns">
        <button class="icon-btn" @click="emit('close')" title="取消">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <button
          class="icon-btn btn-accent"
          :disabled="!globalSearchText || globalReplacePreview.totalHits === 0"
          @click="handleExecuteGlobalReplace"
          title="全部替换"
        >
          <i class="fa-solid fa-check"></i>
        </button>
      </div>
    </div>
  </div>
</template>

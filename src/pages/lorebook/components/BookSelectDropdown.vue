<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

const props = defineProps<{
  books: string[];
  modelValue: string;
  disabled?: boolean;
  loading?: boolean;
}>();

const emit = defineEmits<{
  (e: 'change', name: string): void;
}>();

const open = ref(false);
const query = ref('');
const searchInputRef = ref<HTMLInputElement | null>(null);
const listRef = ref<HTMLElement | null>(null);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.books;
  return props.books.filter(name => name.toLowerCase().includes(q));
});

function toggleOpen(): void {
  if (props.disabled) return;
  if (open.value) {
    close();
    return;
  }
  query.value = '';
  open.value = true;
  // 注意：不自动聚焦搜索框，避免移动端一打开就弹出键盘；只有用户主动点击才进入输入状态
  void nextTick(() => {
    scrollCurrentIntoView();
  });
}

function close(): void {
  open.value = false;
  query.value = '';
  if (searchInputRef.value && document.activeElement === searchInputRef.value) {
    searchInputRef.value.blur();
  }
}

function scrollCurrentIntoView(): void {
  const container = listRef.value;
  if (!container) return;
  const el = container.querySelector<HTMLElement>('.bsd-item.active');
  if (!el) return;
  const cRect = container.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  if (eRect.top < cRect.top) {
    container.scrollTop -= cRect.top - eRect.top + 8;
  } else if (eRect.bottom > cRect.bottom) {
    container.scrollTop += eRect.bottom - cRect.bottom + 8;
  }
}

function choose(name: string): void {
  if (!name) return;
  const changed = name !== props.modelValue;
  close();
  if (changed) emit('change', name);
}

function onInputKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    close();
  } else if (e.key === 'Enter') {
    const first = filtered.value[0];
    if (first) {
      e.preventDefault();
      choose(first);
    }
  }
}

function clearQuery(): void {
  query.value = '';
  // 用户已处于输入状态，清空后保持焦点方便继续输入
  searchInputRef.value?.focus();
}

watch(
  () => props.disabled,
  d => {
    if (d) close();
  },
);
</script>

<template>
  <div class="bsd" :class="{ open, disabled }">
    <button
      type="button"
      class="bsd-trigger"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :title="modelValue || '选择世界书'"
      @click="toggleOpen"
    >
      <i
        class="fa-solid bsd-lead-icon"
        :class="loading ? 'fa-circle-notch fa-spin' : 'fa-book-bookmark'"
      ></i>
      <span class="bsd-value" :class="{ empty: !modelValue }">
        {{ modelValue || (books.length === 0 ? '--- 无可用世界书 ---' : '选择世界书…') }}
      </span>
      <i class="fa-solid fa-chevron-down bsd-caret"></i>
    </button>

    <template v-if="open">
      <div class="bsd-backdrop" @click="close"></div>
      <div class="bsd-panel" role="listbox">
        <div class="bsd-search-row">
          <i class="fa-solid fa-magnifying-glass bsd-search-icon"></i>
          <input
            ref="searchInputRef"
            v-model="query"
            type="text"
            class="bsd-search-input"
            placeholder="搜索世界书…"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="done"
            @keydown="onInputKeydown"
          />
          <button
            v-if="query"
            type="button"
            class="bsd-search-clear"
            aria-label="清空搜索"
            @click="clearQuery"
          >
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div ref="listRef" class="bsd-list">
          <div v-if="filtered.length === 0" class="bsd-empty">
            <i class="fa-regular fa-folder-open"></i>
            <span>{{ books.length === 0 ? '暂无可用世界书' : '没有匹配的世界书' }}</span>
          </div>
          <button
            v-for="name in filtered"
            :key="name"
            type="button"
            class="bsd-item"
            :class="{ active: name === modelValue }"
            role="option"
            :aria-selected="name === modelValue"
            @click="choose(name)"
          >
            <span class="bsd-item-name">{{ name }}</span>
            <i v-if="name === modelValue" class="fa-solid fa-check bsd-item-check"></i>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.bsd {
  position: relative;
  flex: 1 1 0%;
  min-width: 0;
  display: flex;
  align-items: center;
}

.bsd-trigger {
  position: relative;
  width: 100%;
  min-width: 0;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 12px;
  border: 1px solid var(--flb-line);
  border-radius: var(--flb-radius-sm);
  background: var(--flb-surface-2);
  color: var(--flb-ink);
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: border-color 0.15s, background 0.15s;
  -webkit-tap-highlight-color: transparent;
}

.bsd-trigger:active {
  background: var(--flb-surface);
}

.bsd.open .bsd-trigger,
.bsd-trigger:focus-visible {
  border-color: var(--flb-accent);
}

.bsd.disabled .bsd-trigger {
  opacity: 0.6;
  cursor: not-allowed;
}

.bsd-lead-icon {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--flb-accent);
}

.bsd-value {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bsd-value.empty {
  color: var(--flb-ink-soft);
  font-weight: 400;
}

.bsd-caret {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--flb-ink-muted);
  transition: transform 0.2s ease;
}

.bsd.open .bsd-caret {
  transform: rotate(180deg);
}

.bsd-backdrop {
  position: fixed;
  inset: 0;
  z-index: 110;
  background: transparent;
}

.bsd-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  min-width: 210px;
  z-index: 120;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--flb-surface);
  border: 1px solid var(--flb-line-strong);
  border-radius: 14px;
  box-shadow: var(--flb-shadow);
  animation: bsd-pop 0.16s ease;
  contain: layout style;
}

@keyframes bsd-pop {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.bsd-search-row {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 8px 0 10px;
  border-radius: 10px;
  background: var(--flb-surface-2);
  border: 1px solid var(--flb-line);
  transition: border-color 0.15s;
}

.bsd-search-row:focus-within {
  border-color: var(--flb-accent);
}

.bsd-search-icon {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--flb-ink-muted);
}

.bsd-search-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--flb-ink);
  font-size: 13px;
  font-family: inherit;
  outline: none;
}

.bsd-search-input::placeholder {
  color: var(--flb-ink-muted);
}

.bsd-search-clear {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--flb-ink-muted);
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
}

.bsd-search-clear:active {
  background: var(--flb-line);
  color: var(--flb-ink);
}

.bsd-list {
  max-height: min(46vh, 300px);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-y;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 2px;
  contain: layout style;
  will-change: scroll-position;
}

.bsd-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 18px 8px;
  font-size: 12px;
  color: var(--flb-ink-muted);
}

.bsd-empty i {
  font-size: 18px;
  opacity: 0.6;
}

.bsd-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  flex-shrink: 0;
  min-height: 38px;
  padding: 7px 10px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--flb-ink);
  font-size: 13px;
  font-family: inherit;
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  content-visibility: auto;
  contain-intrinsic-size: auto 40px;
}

@media (hover: hover) {
  .bsd-item {
    transition: background 0.12s, color 0.12s;
  }

  .bsd-item:hover {
    background: var(--flb-surface-2);
  }
}

.bsd-item:active {
  background: var(--flb-surface-2);
}

.bsd-item.active {
  background: var(--flb-tone-info-soft);
  color: var(--flb-accent);
  font-weight: 600;
}

.bsd-item-name {
  flex: 1 1 auto;
  min-width: 0;
  white-space: normal;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.bsd-item-check {
  flex-shrink: 0;
  font-size: 11px;
  margin-top: 1px;
}

@media (max-width: 640px) {
  .bsd-item {
    min-height: 42px;
  }

  .bsd-search-row {
    height: 38px;
  }

  .bsd-panel {
    border-radius: 15px;
    padding: 9px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bsd-panel {
    animation: none;
  }
}
</style>

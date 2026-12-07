<script setup lang="ts">
import { historyList, undoAction, clearHistory } from '@/state/history';

defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();
</script>

<template>
  <div v-if="open" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box history-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-clock-rotate-left text-accent"></i>
          <span class="modal-title-text">操作日志</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="history-list-scroll">
        <div v-if="historyList.length === 0" class="history-empty">
          <i class="fa-regular fa-clock"></i>
          <span>暂无最近操作记录</span>
        </div>
        <div
          v-for="item in historyList"
          :key="item.id"
          class="history-item-row"
          :class="{ undone: item.undone }"
        >
          <div class="history-item-main">
            <span class="history-item-time">{{ item.time }}</span>
            <span class="history-item-desc">{{ item.desc }}</span>
          </div>
          <button
            class="history-undo-btn"
            :disabled="item.undone"
            @click="undoAction(item.id)"
            :title="item.undone ? '已撤回' : '撤回此操作'"
          >
            <i class="fa-solid fa-rotate-left"></i>
            <span>{{ item.undone ? '已撤回' : '撤回' }}</span>
          </button>
        </div>
      </div>

      <div class="modal-btns">
        <button
          v-if="historyList.length"
          class="mini-tool-btn text-danger"
          @click="clearHistory"
          title="清空所有操作日志"
        >
          <i class="fa-solid fa-trash-can"></i>
          <span>清空记录</span>
        </button>
        <button class="icon-btn" @click="emit('close')" title="关闭">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
  </div>
</template>

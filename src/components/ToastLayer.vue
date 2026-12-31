<script setup lang="ts">
import { toastState, dismissToast, type ToastItem } from '@/st/toast';

const ICONS: Record<ToastItem['type'], string> = {
  info: 'fa-solid fa-circle-info',
  success: 'fa-solid fa-circle-check',
  warning: 'fa-solid fa-triangle-exclamation',
  error: 'fa-solid fa-circle-xmark',
};

function onAction(e: MouseEvent, item: ToastItem): void {
  e.stopPropagation();
  try {
    item.action?.onClick();
  } finally {
    dismissToast(item.id);
  }
}
</script>

<template>
  <div class="flb-toast-layer" aria-live="polite">
    <TransitionGroup name="flb-toast">
      <div
        v-for="item in toastState.items"
        :key="item.id"
        class="flb-toast"
        :class="`t-${item.type}`"
        role="status"
        @click="dismissToast(item.id)"
      >
        <span class="flb-toast-icon">
          <i :class="ICONS[item.type]"></i>
        </span>
        <div class="flb-toast-text">
          <div v-if="item.title" class="flb-toast-title">{{ item.title }}</div>
          <div class="flb-toast-msg">{{ item.message }}</div>
        </div>
        <button v-if="item.action" class="flb-toast-action" @click="onAction($event, item)">
          {{ item.action.label }}
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.flb-toast-layer {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10030;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: calc(12px + env(safe-area-inset-top, 0px)) 12px 0;
  pointer-events: none;
}

.flb-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  max-width: 420px;
  padding: 10px 12px;
  border-radius: 15px;
  background: var(--flb-surface);
  color: var(--flb-ink);
  border: 1px solid var(--flb-line-strong);
  box-shadow: var(--flb-shadow);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  font-size: 13px;
  line-height: 1.45;
}

.flb-toast-icon {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 13px;
  background: var(--flb-tone-info-soft);
  color: var(--flb-accent);
}

.flb-toast.t-success .flb-toast-icon {
  background: var(--flb-tone-ok-soft);
  color: var(--flb-tone-ok);
}

.flb-toast.t-warning .flb-toast-icon {
  background: var(--flb-tone-warn-soft);
  color: var(--flb-tone-warn);
}

.flb-toast.t-error .flb-toast-icon {
  background: var(--flb-tone-danger-soft);
  color: var(--flb-tone-danger);
}

.flb-toast-text {
  flex: 1 1 auto;
  min-width: 0;
}

.flb-toast-title {
  font-size: 11px;
  color: var(--flb-ink-soft);
  letter-spacing: 0.3px;
  margin-bottom: 1px;
}

.flb-toast-msg {
  color: var(--flb-ink);
  word-break: break-word;
}

.flb-toast-action {
  flex-shrink: 0;
  border: none;
  border-radius: 9px;
  padding: 6px 12px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--flb-accent);
  background: var(--flb-tone-info-soft);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.flb-toast-action:active {
  opacity: 0.75;
}

.flb-toast-enter-active,
.flb-toast-leave-active {
  transition: opacity 0.22s ease, transform 0.26s cubic-bezier(0.16, 1, 0.3, 1);
}

.flb-toast-enter-from,
.flb-toast-leave-to {
  opacity: 0;
  transform: translateY(-12px) scale(0.97);
}

.flb-toast-move {
  transition: transform 0.22s ease;
}

@media (prefers-reduced-motion: reduce) {
  .flb-toast-enter-active,
  .flb-toast-leave-active,
  .flb-toast-move {
    transition: none;
  }
}
</style>

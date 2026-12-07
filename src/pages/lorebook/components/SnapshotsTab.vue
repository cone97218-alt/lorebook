<script setup lang="ts">
import { ref, computed } from 'vue';
import {
  lorebookState,
  takeSnapshot,
  applyBookSnapshot,
  removeBookSnapshot,
  overwriteBookSnapshot,
  getSnapshotDiff,
  type WorldBookSnapshot,
  type SnapshotDiff,
} from '@/state/lorebook';

const showCreateSnapshotModal = ref(false);
const showOverwriteSnapshotModal = ref(false);
const snapshotToOverwrite = ref<string | null>(null);
const showDiffModal = ref(false);
const activeDiffSnapshot = ref<WorldBookSnapshot | null>(null);
const newSnapshotName = ref('');

const snapshotDiffMap = computed<Record<string, SnapshotDiff>>(() => {
  const map: Record<string, SnapshotDiff> = {};
  for (const snap of lorebookState.snapshots) {
    map[snap.id] = getSnapshotDiff(snap);
  }
  return map;
});

const activeSnapshotDiff = computed<SnapshotDiff | null>(() => {
  if (!activeDiffSnapshot.value) return null;
  return snapshotDiffMap.value[activeDiffSnapshot.value.id] ?? getSnapshotDiff(activeDiffSnapshot.value);
});

function handleTakeSnapshot() {
  const name = newSnapshotName.value.trim();
  takeSnapshot(name);
  newSnapshotName.value = '';
  showCreateSnapshotModal.value = false;
}

function openDiff(snap: WorldBookSnapshot) {
  activeDiffSnapshot.value = snap;
  showDiffModal.value = true;
}

function confirmOverwriteSnapshot(snapId: string) {
  snapshotToOverwrite.value = snapId;
  showOverwriteSnapshotModal.value = true;
}

function handleExecuteOverwrite() {
  if (snapshotToOverwrite.value) {
    overwriteBookSnapshot(snapshotToOverwrite.value);
    snapshotToOverwrite.value = null;
    showOverwriteSnapshotModal.value = false;
  }
}

function applyFromDiff() {
  if (activeDiffSnapshot.value) {
    applyBookSnapshot(activeDiffSnapshot.value);
    showDiffModal.value = false;
  }
}
</script>

<template>
  <div class="snapshots-view-container">
    <!-- 顶部：快照统计与新建按钮 -->
    <div class="snapshots-header-row">
      <div class="snap-header-lead">
        <i class="fa-solid fa-camera camera-lead-icon"></i>
        <span class="snap-header-title">快照记录</span>
        <span class="snap-header-badge" v-if="lorebookState.snapshots.length">{{ lorebookState.snapshots.length }}</span>
      </div>
      <button
        class="icon-btn btn-accent"
        @click="showCreateSnapshotModal = true"
        title="拍照保存当前条目状态"
      >
        <i class="fa-solid fa-camera-retro"></i>
      </button>
    </div>

    <div v-if="lorebookState.snapshots.length === 0" class="state-icon-box">
      <i class="fa-solid fa-box-open"></i>
    </div>

    <!-- 快照列表卡片 -->
    <div v-else class="snapshots-list">
      <div
        v-for="snap in lorebookState.snapshots"
        :key="snap.id"
        class="snapshot-card"
      >
        <div class="snap-info">
          <div class="snap-title-row">
            <span class="snap-name">{{ snap.name }}</span>
            <button
              class="snap-diff-chip"
              @click="openDiff(snap)"
              title="点击查看状态对比"
            >
              <template v-if="snapshotDiffMap[snap.id]?.identical">
                <i class="fa-solid fa-equals"></i>
                <span>一致</span>
              </template>
              <template v-else>
                <span v-if="(snapshotDiffMap[snap.id]?.toEnable.length ?? 0) > 0" class="diff-tag-plus">
                  +{{ snapshotDiffMap[snap.id]?.toEnable.length }}
                </span>
                <span v-if="(snapshotDiffMap[snap.id]?.toDisable.length ?? 0) > 0" class="diff-tag-minus">
                  -{{ snapshotDiffMap[snap.id]?.toDisable.length }}
                </span>
              </template>
            </button>
          </div>
          <div class="snap-meta">
            <span class="snap-time">{{ new Date(snap.createdAt).toLocaleDateString() }}</span>
            <span class="snap-count">开启 {{ snap.activeCount }}/{{ snap.totalCount }}</span>
          </div>
        </div>

        <div class="snap-actions">
          <button
            class="snap-icon-btn btn-apply"
            @click="applyBookSnapshot(snap)"
            title="应用快照"
          >
            <i class="fa-solid fa-play"></i>
          </button>
          <button
            class="snap-icon-btn"
            @click="confirmOverwriteSnapshot(snap.id)"
            title="用当前状态覆盖此快照"
          >
            <i class="fa-solid fa-arrow-rotate-right"></i>
          </button>
          <button
            class="snap-icon-btn"
            @click="openDiff(snap)"
            title="查看对比详情"
          >
            <i class="fa-solid fa-code-compare"></i>
          </button>
          <button
            class="snap-icon-btn btn-del"
            @click="removeBookSnapshot(snap.id)"
            title="删除快照"
          >
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 保存快照弹窗 -->
    <div v-if="showCreateSnapshotModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">保存快照</span>
          </div>
          <button class="icon-btn-ghost" @click="showCreateSnapshotModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-input-row">
          <i class="fa-solid fa-camera-retro modal-sub-icon"></i>
          <input
            v-model="newSnapshotName"
            type="text"
            placeholder="输入快照名称 (例如: 战斗中 / 日常)..."
            class="modal-input"
            @keydown.enter="handleTakeSnapshot"
            autofocus
          />
        </div>
        <div class="modal-btns">
          <button class="icon-btn" @click="showCreateSnapshotModal = false" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="handleTakeSnapshot" title="保存">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 快照对比详情弹窗 -->
    <div v-if="showDiffModal && activeDiffSnapshot" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box diff-modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="diff-head-row">
          <div class="diff-head-title">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span>快照对比 · {{ activeDiffSnapshot.name }}</span>
          </div>
          <button class="icon-btn-ghost" @click="showDiffModal = false">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="diff-content-scroll" v-if="activeSnapshotDiff">
          <div v-if="activeSnapshotDiff.identical" class="diff-identical-notice">
            <i class="fa-solid fa-circle-check text-green"></i>
            <span>当前所有条目开启/停用状态与快照完全一致</span>
          </div>

          <div v-else class="diff-sections-list">
            <div v-if="activeSnapshotDiff.toEnable.length > 0" class="diff-group">
              <div class="diff-group-title text-green">
                <i class="fa-solid fa-circle-plus"></i>
                <span>应用后将开启 ({{ activeSnapshotDiff.toEnable.length }})</span>
              </div>
              <div class="diff-items-list">
                <div v-for="uid in activeSnapshotDiff.toEnable" :key="uid" class="diff-item">
                  <span class="diff-item-uid">#{{ uid }}</span>
                  <span class="diff-item-name">{{ lorebookState.bookData?.entries[uid]?.comment || '---' }}</span>
                </div>
              </div>
            </div>

            <div v-if="activeSnapshotDiff.toDisable.length > 0" class="diff-group">
              <div class="diff-group-title text-muted">
                <i class="fa-solid fa-circle-minus"></i>
                <span>应用后将停用 ({{ activeSnapshotDiff.toDisable.length }})</span>
              </div>
              <div class="diff-items-list">
                <div v-for="uid in activeSnapshotDiff.toDisable" :key="uid" class="diff-item">
                  <span class="diff-item-uid">#{{ uid }}</span>
                  <span class="diff-item-name">{{ lorebookState.bookData?.entries[uid]?.comment || '---' }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="modal-btns">
          <button class="icon-btn" @click="showDiffModal = false" title="关闭">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="applyFromDiff" title="应用快照">
            <i class="fa-solid fa-play"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- 确认覆盖快照弹窗 -->
    <div v-if="showOverwriteSnapshotModal" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
      <div class="modal-box" data-tt-mobile-surface="fullscreen-window">
        <div class="modal-title-bar">
          <div class="modal-title-lead">
            <i class="fa-solid fa-book-bookmark text-accent"></i>
            <span class="modal-title-text">覆盖快照</span>
          </div>
          <button class="icon-btn-ghost" @click="showOverwriteSnapshotModal = false; snapshotToOverwrite = null">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <p class="modal-confirm-msg">确定要用当前条目的开启/停用状态覆盖此快照吗？</p>
        <div class="modal-btns">
          <button class="icon-btn" @click="showOverwriteSnapshotModal = false; snapshotToOverwrite = null" title="取消">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <button class="icon-btn btn-accent" @click="handleExecuteOverwrite" title="确认覆盖">
            <i class="fa-solid fa-check"></i>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

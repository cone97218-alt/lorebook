<script setup lang="ts">
import { ref } from 'vue';
import {
  lorebookState,
  bookStats,
  selectWorldBook,
  openEntry,
  getActivationEntryStats,
  checkLastActivation,
} from '@/state/lorebook';
import { ui } from '@/state/ui';

const tokenStatMode = ref<'enabled' | 'activated'>('enabled');

async function openActivatedEntry(entryRef: { world: string; uid: string | number }) {
  if (entryRef.world && entryRef.world !== lorebookState.currentBook) {
    await selectWorldBook(entryRef.world);
  }
  openEntry(Number(entryRef.uid));
}
</script>

<template>
  <div class="monitor-view-container">
    <!-- 统计指标网格 -->
    <section class="stats-overview-grid">
      <div class="stat-metric-card">
        <span class="metric-label">条目数量</span>
        <div class="metric-value">
          <span class="num-highlight">{{ bookStats.activeEntries }}</span>
          <span class="num-sub">/ {{ bookStats.totalEntries }} 启用</span>
        </div>
      </div>

      <div class="stat-metric-card">
        <div class="metric-label-row">
          <span class="metric-label">{{ tokenStatMode === 'enabled' ? '当前启用 Token' : '上轮注入 Token' }}</span>
          <div class="metric-mode-pills">
            <button
              type="button"
              class="metric-mode-pill"
              :class="{ active: tokenStatMode === 'enabled' }"
              @click="tokenStatMode = 'enabled'"
              title="仅统计当前已启用词条的正文 Token"
            >
              启用
            </button>
            <button
              type="button"
              class="metric-mode-pill"
              :class="{ active: tokenStatMode === 'activated' }"
              @click="tokenStatMode = 'activated'"
              title="统计上一轮实际注入的词条 Token"
            >
              上轮
            </button>
          </div>
        </div>
        <div v-if="tokenStatMode === 'enabled'" class="metric-value">
          <span class="num-highlight">~{{ bookStats.enabledTokens }}</span>
          <span class="num-sub">tk ({{ bookStats.enabledChars }} 字)</span>
        </div>
        <div v-else class="metric-value">
          <span class="num-highlight">~{{ bookStats.activatedTokens }}</span>
          <span class="num-sub">tk ({{ bookStats.activatedCount }} 条)</span>
        </div>
        <div class="metric-sub-hint">
          <span v-if="tokenStatMode === 'enabled'">
            常驻保底 ~{{ bookStats.constantTokens }}tk · 上轮注入 ~{{ bookStats.activatedTokens }}tk
          </span>
          <span v-else>
            当前启用 ~{{ bookStats.enabledTokens }}tk · 常驻保底 ~{{ bookStats.constantTokens }}tk
          </span>
        </div>
      </div>

      <div class="stat-metric-card">
        <span class="metric-label">策略分布</span>
        <div class="metric-sub-tags">
          <span class="tag-blue badge-tag">常驻: {{ bookStats.constantCount }}</span>
          <span class="tag-green badge-tag">触发: {{ bookStats.selectiveCount }}</span>
          <span v-if="ui.showVectorized" class="tag-purple badge-tag">链接: {{ bookStats.vectorizedCount }}</span>
        </div>
      </div>

      <div class="stat-metric-card">
        <span class="metric-label">分组统计</span>
        <div class="metric-value">
          <span class="num-highlight">{{ bookStats.groupCount }}</span>
          <span class="num-sub">个独立显示组</span>
        </div>
      </div>
    </section>

    <!-- 上一轮触发监视器 -->
    <section class="activation-monitor-section">
      <header class="section-head-row">
        <div class="head-lead">
          <i class="fa-solid fa-bolt text-accent"></i>
          <span class="section-title">上一轮实际触发监视</span>
        </div>
        <button class="icon-btn-ghost" @click="checkLastActivation" title="刷新激活状态">
          <i class="fa-solid fa-rotate-right"></i>
        </button>
      </header>

      <div v-if="!lorebookState.lastActivationBatch || lorebookState.lastActivationBatch.entries.length === 0" class="monitor-empty-box">
        <i class="fa-regular fa-circle-check empty-check-icon"></i>
        <span>上一轮生成未触发任何世界书条目（或尚未发生对话）</span>
      </div>

      <div v-else class="activated-entries-list">
        <div
          v-for="entry in lorebookState.lastActivationBatch.entries"
          :key="`${entry.world}_${entry.uid}`"
          class="activated-entry-card"
          @click="openActivatedEntry(entry)"
        >
          <div class="act-card-left">
            <span class="act-book-tag">{{ entry.world }}</span>
            <span class="act-entry-title">{{ entry.displayName }}</span>
          </div>
          <div class="act-card-right">
            <span v-if="getActivationEntryStats(entry).tokens > 0" class="badge-token">~{{ getActivationEntryStats(entry).tokens }}tk</span>
            <span v-if="entry.constant" class="badge-tag tag-blue">常驻</span>
            <span v-else class="badge-tag tag-green">按词触发</span>
            <span v-if="entry.position" class="badge-tag tag-depth">{{ entry.position }}</span>
            <i class="fa-solid fa-chevron-right chevron-icon"></i>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

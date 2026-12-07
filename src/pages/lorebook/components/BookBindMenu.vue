<script setup lang="ts">
import { ref, computed } from 'vue';
import {
  lorebookState,
  toggleCharacterPrimaryBind,
  toggleCharacterAuxBind,
  toggleChatBind,
  toggleGlobalBind,
} from '@/state/lorebook';

defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const isBindingBusy = ref(false);

const isCurrentBookCharPrimary = computed(() =>
  Boolean(lorebookState.currentBook && lorebookState.boundBooks.characterPrimary === lorebookState.currentBook),
);
const isCurrentBookCharAux = computed(() =>
  Boolean(lorebookState.currentBook && lorebookState.boundBooks.characterAux.includes(lorebookState.currentBook)),
);
const isCurrentBookChat = computed(() =>
  Boolean(lorebookState.currentBook && lorebookState.boundBooks.chat.includes(lorebookState.currentBook)),
);
const isCurrentBookGlobal = computed(() =>
  Boolean(lorebookState.currentBook && lorebookState.boundBooks.global.includes(lorebookState.currentBook)),
);

async function handleToggleBind(type: 'charPrimary' | 'charAux' | 'chat' | 'global') {
  if (isBindingBusy.value || !lorebookState.currentBook) return;
  isBindingBusy.value = true;
  try {
    if (type === 'charPrimary') {
      await toggleCharacterPrimaryBind();
    } else if (type === 'charAux') {
      await toggleCharacterAuxBind();
    } else if (type === 'chat') {
      await toggleChatBind();
    } else if (type === 'global') {
      await toggleGlobalBind();
    }
  } finally {
    isBindingBusy.value = false;
  }
}
</script>

<template>
  <template v-if="open && lorebookState.currentBook">
    <div class="book-tools-menu-backdrop" @click="emit('close')"></div>

    <div class="book-bind-menu">
      <div class="bind-menu-header">
        <i class="fa-solid fa-link"></i>
        <span class="bind-menu-bookname">{{ lorebookState.currentBook }}</span>
      </div>

      <!-- 1. 角色主世界书 -->
      <button
        class="bind-menu-item"
        :class="{ active: isCurrentBookCharPrimary, disabled: !lorebookState.boundBooks.hasCharacter || isBindingBusy }"
        :disabled="!lorebookState.boundBooks.hasCharacter || isBindingBusy"
        @click="handleToggleBind('charPrimary')"
      >
        <div class="bind-item-lead">
          <i class="fa-solid fa-user-astronaut bind-item-icon"></i>
          <div class="bind-item-info">
            <span class="bind-item-title">角色主世界书</span>
            <span class="bind-item-sub">
              <template v-if="!lorebookState.boundBooks.hasCharacter">未选择角色卡</template>
              <template v-else-if="isCurrentBookCharPrimary">
                已绑定角色「{{ lorebookState.boundBooks.characterName || '当前角色' }}」
              </template>
              <template v-else-if="lorebookState.boundBooks.characterPrimary">
                当前主书: {{ lorebookState.boundBooks.characterPrimary }}
              </template>
              <template v-else>
                角色「{{ lorebookState.boundBooks.characterName || '当前角色' }}」暂未绑定主书
              </template>
            </span>
          </div>
        </div>
        <span class="bind-switch-pill" :class="{ on: isCurrentBookCharPrimary }">
          <span class="bind-switch-knob"></span>
        </span>
      </button>

      <!-- 2. 角色附加世界书 -->
      <button
        class="bind-menu-item"
        :class="{ active: isCurrentBookCharAux, disabled: !lorebookState.boundBooks.hasCharacter || isBindingBusy }"
        :disabled="!lorebookState.boundBooks.hasCharacter || isBindingBusy"
        @click="handleToggleBind('charAux')"
      >
        <div class="bind-item-lead">
          <i class="fa-solid fa-book-medical bind-item-icon"></i>
          <div class="bind-item-info">
            <span class="bind-item-title">角色附加世界书</span>
            <span class="bind-item-sub">
              <template v-if="!lorebookState.boundBooks.hasCharacter">未选择角色卡</template>
              <template v-else-if="isCurrentBookCharAux">
                已作为「{{ lorebookState.boundBooks.characterName || '当前角色' }}」的附加世界书
              </template>
              <template v-else>
                当前附加书 ({{ lorebookState.boundBooks.characterAux.length }} 本)
              </template>
            </span>
          </div>
        </div>
        <span class="bind-switch-pill" :class="{ on: isCurrentBookCharAux }">
          <span class="bind-switch-knob"></span>
        </span>
      </button>

      <!-- 3. 当前聊天 -->
      <button
        class="bind-menu-item"
        :class="{ active: isCurrentBookChat, disabled: !lorebookState.boundBooks.hasChat || isBindingBusy }"
        :disabled="!lorebookState.boundBooks.hasChat || isBindingBusy"
        @click="handleToggleBind('chat')"
      >
        <div class="bind-item-lead">
          <i class="fa-solid fa-comments bind-item-icon"></i>
          <div class="bind-item-info">
            <span class="bind-item-title">当前聊天</span>
            <span class="bind-item-sub">
              <template v-if="!lorebookState.boundBooks.hasChat">当前无活跃聊天会话</template>
              <template v-else-if="isCurrentBookChat">已绑定至当前聊天会话</template>
              <template v-else-if="lorebookState.boundBooks.chat.length">
                当前会话已绑: {{ lorebookState.boundBooks.chat[0] }}
              </template>
              <template v-else>当前会话暂未绑定世界书</template>
            </span>
          </div>
        </div>
        <span class="bind-switch-pill" :class="{ on: isCurrentBookChat }">
          <span class="bind-switch-knob"></span>
        </span>
      </button>

      <!-- 4. 全局生效 -->
      <button
        class="bind-menu-item"
        :class="{ active: isCurrentBookGlobal, disabled: isBindingBusy }"
        :disabled="isBindingBusy"
        @click="handleToggleBind('global')"
      >
        <div class="bind-item-lead">
          <i class="fa-solid fa-earth-americas bind-item-icon"></i>
          <div class="bind-item-info">
            <span class="bind-item-title">全局生效</span>
            <span class="bind-item-sub">
              <template v-if="isCurrentBookGlobal">已在全局世界书中启用</template>
              <template v-else>当前全局已启用 {{ lorebookState.boundBooks.global.length }} 本</template>
            </span>
          </div>
        </div>
        <span class="bind-switch-pill" :class="{ on: isCurrentBookGlobal }">
          <span class="bind-switch-knob"></span>
        </span>
      </button>
    </div>
  </template>
</template>

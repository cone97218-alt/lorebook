<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
  lorebookState,
  filteredBooks,
  exportWorldBook,
  batchExportBooks,
  batchDeleteBooks,
  batchImportBooks,
} from '@/state/lorebook';
import { toast } from '@/st/toast';

const props = defineProps<{
  open: boolean;
  initialTab?: 'export' | 'import' | 'delete';
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const batchBookTab = ref<'export' | 'import' | 'delete'>('export');
const selectedBookNames = ref<string[]>([]);
const batchImportFilesList = ref<File[]>([]);
const batchFileInput = ref<HTMLInputElement | null>(null);

const isBatchDeleting = ref(false);
const isBatchImporting = ref(false);
const isBatchExporting = ref(false);
const batchProgressText = ref('');
const isDraggingDropzone = ref(false);

const selectedBookSet = computed(() => new Set(selectedBookNames.value));

watch(
  () => props.open,
  isOpen => {
    if (isOpen) {
      selectedBookNames.value = [];
      batchImportFilesList.value = [];
      batchBookTab.value = props.initialTab ?? 'export';
    }
  },
);

function selectAllBooks() {
  selectedBookNames.value = [...lorebookState.books];
}

function selectCurrentScopeBooks() {
  selectedBookNames.value = [...filteredBooks.value];
}

function invertSelectBooks() {
  const currentSet = selectedBookSet.value;
  selectedBookNames.value = lorebookState.books.filter(b => !currentSet.has(b));
}

async function handleExportSingleBook(bookName: string, e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (!bookName || isBatchExporting.value) return;
  isBatchExporting.value = true;
  try {
    await exportWorldBook(bookName);
  } finally {
    isBatchExporting.value = false;
  }
}

async function handleExecuteBatchExportBooks(mode: 'zip' | 'json') {
  if (!selectedBookNames.value.length || isBatchExporting.value) return;
  isBatchExporting.value = true;
  batchProgressText.value = `0 / ${selectedBookNames.value.length}`;
  try {
    await batchExportBooks(selectedBookNames.value, mode, (done, total) => {
      batchProgressText.value = `${done} / ${total}`;
    });
  } finally {
    isBatchExporting.value = false;
    batchProgressText.value = '';
  }
}

async function handleExecuteBatchDeleteBooks() {
  if (!selectedBookNames.value.length || isBatchDeleting.value) return;
  isBatchDeleting.value = true;
  batchProgressText.value = `0 / ${selectedBookNames.value.length}`;
  try {
    const ok = await batchDeleteBooks(selectedBookNames.value, (done, total) => {
      batchProgressText.value = `${done} / ${total}`;
    });
    if (ok) {
      selectedBookNames.value = [];
      emit('close');
    }
  } finally {
    isBatchDeleting.value = false;
    batchProgressText.value = '';
  }
}

function triggerBatchFilePicker() {
  if (batchFileInput.value) {
    batchFileInput.value.value = '';
    batchFileInput.value.click();
  }
}

function handleBatchFileSelect(e: Event) {
  const files = (e.target as HTMLInputElement).files;
  if (!files || !files.length) return;
  batchImportFilesList.value = Array.from(files);
}

function handleBatchFileDrop(e: DragEvent) {
  isDraggingDropzone.value = false;
  const files = e.dataTransfer?.files;
  if (!files || !files.length) return;
  const jsonFiles = Array.from(files).filter(f => f.name.toLowerCase().endsWith('.json'));
  if (jsonFiles.length) {
    batchImportFilesList.value = jsonFiles;
  } else {
    toast('请拖入 .json 格式的世界书文件', 'warning');
  }
}

async function handleExecuteBatchImport() {
  if (!batchImportFilesList.value.length || isBatchImporting.value) return;
  isBatchImporting.value = true;
  batchProgressText.value = `0 / ${batchImportFilesList.value.length}`;
  try {
    const res = await batchImportBooks(batchImportFilesList.value, (done, total) => {
      batchProgressText.value = `${done} / ${total}`;
    });
    if (res.success > 0) {
      batchImportFilesList.value = [];
      emit('close');
    }
  } finally {
    isBatchImporting.value = false;
    batchProgressText.value = '';
  }
}
</script>

<template>
  <div v-if="open" class="modal-inline-mask" data-tt-mobile-surface="backdrop">
    <div class="modal-box batch-book-modal-box" data-tt-mobile-surface="fullscreen-window">
      <div class="modal-title-bar">
        <div class="modal-title-lead">
          <i class="fa-solid fa-boxes-stacked text-accent"></i>
          <span class="modal-title-text">批量管理</span>
        </div>
        <button class="icon-btn-ghost" @click="emit('close')">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="batch-book-tabs">
        <button
          type="button"
          class="batch-book-tab-btn"
          :class="{ active: batchBookTab === 'export' }"
          @click="batchBookTab = 'export'"
        >
          <i class="fa-solid fa-file-export"></i>
          <span>导出</span>
        </button>
        <button
          type="button"
          class="batch-book-tab-btn"
          :class="{ active: batchBookTab === 'import' }"
          @click="batchBookTab = 'import'"
        >
          <i class="fa-solid fa-file-import"></i>
          <span>导入</span>
        </button>
        <button
          type="button"
          class="batch-book-tab-btn"
          :class="{ active: batchBookTab === 'delete' }"
          @click="batchBookTab = 'delete'"
        >
          <i class="fa-solid fa-trash-can"></i>
          <span>删除</span>
        </button>
      </div>

      <!-- 批量导出 -->
      <div v-if="batchBookTab === 'export'" class="batch-export-body">
        <div class="batch-book-tools">
          <button type="button" class="mini-tool-btn" @click="selectAllBooks">全选</button>
          <button type="button" class="mini-tool-btn" @click="invertSelectBooks">反选</button>
          <button
            v-if="lorebookState.bookScope !== 'all' && filteredBooks.length > 0"
            type="button"
            class="mini-tool-btn"
            @click="selectCurrentScopeBooks"
          >
            当前范围
          </button>
          <button type="button" class="mini-tool-btn" @click="selectedBookNames = []">清空</button>
          <span class="batch-selected-count">{{ selectedBookNames.length }} / {{ lorebookState.books.length }}</span>
        </div>
        <div class="batch-books-scroll">
          <label
            v-for="b in lorebookState.books"
            :key="b"
            class="batch-book-item"
            :class="{ selected: selectedBookSet.has(b) }"
          >
            <input type="checkbox" :value="b" v-model="selectedBookNames" class="batch-checkbox" />
            <i class="fa-solid fa-book-bookmark"></i>
            <span class="batch-book-name">{{ b }}</span>
            <button
              type="button"
              class="batch-single-export-btn"
              :disabled="isBatchExporting"
              :title="`导出 ${b}`"
              @click="handleExportSingleBook(b, $event)"
            >
              <i class="fa-solid fa-download"></i>
            </button>
          </label>
        </div>
        <div class="batch-export-actions" v-if="selectedBookNames.length">
          <button
            type="button"
            class="batch-execute-import-btn"
            :disabled="isBatchExporting"
            @click="handleExecuteBatchExportBooks('zip')"
          >
            <i class="fa-solid" :class="isBatchExporting ? 'fa-spinner fa-spin' : (selectedBookNames.length > 1 ? 'fa-file-zipper' : 'fa-file-export')"></i>
            <span>
              {{
                isBatchExporting
                  ? `正在导出 ${batchProgressText}`
                  : selectedBookNames.length > 1
                    ? `导出 ZIP · ${selectedBookNames.length} 本`
                    : '导出 JSON'
              }}
            </span>
          </button>
          <button
            v-if="selectedBookNames.length > 1"
            type="button"
            class="batch-secondary-export-btn"
            :disabled="isBatchExporting"
            @click="handleExecuteBatchExportBooks('json')"
          >
            <i class="fa-solid fa-file-code"></i>
            <span>逐个导出</span>
          </button>
        </div>
      </div>

      <!-- 批量删除 -->
      <div v-else-if="batchBookTab === 'delete'" class="batch-delete-body">
        <div class="batch-book-tools">
          <button type="button" class="mini-tool-btn" @click="selectAllBooks">全选</button>
          <button type="button" class="mini-tool-btn" @click="invertSelectBooks">反选</button>
          <button type="button" class="mini-tool-btn" @click="selectedBookNames = []">清空</button>
          <span class="batch-selected-count">{{ selectedBookNames.length }} / {{ lorebookState.books.length }}</span>
        </div>
        <div class="batch-books-scroll">
          <label
            v-for="b in lorebookState.books"
            :key="b"
            class="batch-book-item"
            :class="{ selected: selectedBookSet.has(b) }"
          >
            <input type="checkbox" :value="b" v-model="selectedBookNames" class="batch-checkbox" />
            <i class="fa-solid fa-book-bookmark"></i>
            <span class="batch-book-name">{{ b }}</span>
          </label>
        </div>
        <div class="batch-delete-confirm-box" v-if="selectedBookNames.length">
          <button
            type="button"
            class="batch-danger-execute-btn"
            :disabled="isBatchDeleting"
            @click="handleExecuteBatchDeleteBooks"
          >
            <i class="fa-solid" :class="isBatchDeleting ? 'fa-spinner fa-spin' : 'fa-trash-can'"></i>
            <span>{{ isBatchDeleting ? `正在删除 ${batchProgressText}` : `删除 ${selectedBookNames.length} 本` }}</span>
          </button>
        </div>
      </div>

      <!-- 批量导入 -->
      <div v-else class="batch-import-body">
        <input
          type="file"
          ref="batchFileInput"
          multiple
          accept=".json"
          style="display: none;"
          @change="handleBatchFileSelect"
        />
        <div
          class="import-dropzone"
          :class="{ 'dropzone-active': isDraggingDropzone }"
          @click="triggerBatchFilePicker"
          @dragover.prevent="isDraggingDropzone = true"
          @dragleave.prevent="isDraggingDropzone = false"
          @drop.prevent="handleBatchFileDrop"
        >
          <i class="fa-solid fa-cloud-arrow-up drop-icon"></i>
          <span class="drop-text">点击或拖入 JSON 文件</span>
          <span class="drop-subtext">支持多选批量导入</span>
        </div>

        <div v-if="batchImportFilesList.length" class="batch-file-preview-list">
          <div class="preview-head">
            <span>已选 {{ batchImportFilesList.length }} 个文件</span>
            <button type="button" class="mini-tool-btn text-xs" :disabled="isBatchImporting" @click="batchImportFilesList = []">清除</button>
          </div>
          <div class="file-names-scroll">
            <div v-for="(f, i) in batchImportFilesList" :key="i" class="file-preview-row">
              <i class="fa-solid fa-file-code"></i>
              <span class="preview-filename">{{ f.name }}</span>
              <span class="preview-filesize">{{ (f.size / 1024).toFixed(1) }} KB</span>
            </div>
          </div>
          <button
            type="button"
            class="batch-execute-import-btn"
            :disabled="isBatchImporting"
            @click="handleExecuteBatchImport"
          >
            <i class="fa-solid" :class="isBatchImporting ? 'fa-spinner fa-spin' : 'fa-file-import'"></i>
            <span>{{ isBatchImporting ? `正在导入 ${batchProgressText}` : `导入 ${batchImportFilesList.length} 个文件` }}</span>
          </button>
        </div>
      </div>

      <div class="modal-btns">
        <button class="icon-btn" @click="emit('close')" title="关闭">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
  </div>
</template>

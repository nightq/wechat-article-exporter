<script setup lang="ts">
import type { ICellRendererParams } from 'ag-grid-community';
import { Loader } from 'lucide-vue-next';

interface Props {
  params: ICellRendererParams & {
    onSync?: (params: ICellRendererParams) => void;
    onSyncLatest5?: (params: ICellRendererParams) => void;
    onSyncToContentDB?: (params: ICellRendererParams) => void;
    onStop?: (params: ICellRendererParams) => void;
    isDeleting: boolean;
    isSyncing: boolean;
    syncingRowId: string | null;
  };
}
const props = defineProps<Props>();

function sync() {
  props.params.onSync && props.params.onSync(props.params);
}
function syncLatest5() {
  props.params.onSyncLatest5 && props.params.onSyncLatest5(props.params);
}
function syncToContentDB() {
  props.params.onSyncToContentDB && props.params.onSyncToContentDB(props.params);
}
function stop() {
  props.params.onStop && props.params.onStop(props.params);
}
const isDisabled = computed(() => props.params.isDeleting || props.params.isSyncing);
const isLoading = computed(() => props.params.isSyncing && props.params.node.id === props.params.syncingRowId);
</script>

<template>
  <div class="flex items-center justify-center gap-2">
    <UButton
      v-if="isLoading"
      color="green"
      size="xs"
      variant="solid"
      @click="stop"
    >
      <Loader :size="14" class="animate-spin" />
      停止
    </UButton>

    <UButton
      v-else
      icon="i-lucide:arrow-up-to-line"
      color="green"
      size="xs"
      variant="outline"
      :disabled="isDisabled"
      @click="syncLatest5"
      title="同步最新5篇"
    ></UButton>

    <UButton
      v-if="!isLoading"
      icon="i-heroicons:arrow-path-rounded-square-20-solid"
      color="blue"
      size="xs"
      :disabled="isDisabled"
      @click="sync"
    ></UButton>
  </div>
</template>

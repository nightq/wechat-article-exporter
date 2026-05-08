<script setup lang="ts">
import type { ChipColor } from '#ui/types';
import { getMyAccounts } from '~/apis';
import CredentialsDialog, { type CredentialState } from '~/components/global/CredentialsDialog.vue';
import QQGroupModal from '~/components/modal/QQGroup.vue';
import { docsWebSite } from '~/config';
import { importMpAccounts } from '~/store/v2/info';
import { gotoLink } from '~/utils';

const modal = useModal();
const toast = useToast();

// Sync to ContentDB
async function triggerBatchSync() {
  try {
    toast.add({ title: '正在触发批量同步...', description: '后台正在处理，请稍后查看任务历史', color: 'blue' });
    const response = await $fetch<any>('/api/mp/batchSync', {
      method: 'POST',
      body: { count: 2 },
      ignoreResponseError: true,
    });

    if (response.ret === 0) {
      toast.add({ title: '同步任务已创建', description: `共处理 ${response.total} 个公众号`, color: 'green' });
    } else {
      toast.add({ title: '同步失败', description: response.errmsg || '未知错误', color: 'red' });
    }
  } catch (e: any) {
    toast.add({ title: '请求异常', description: e.message || '网络错误', color: 'red' });
  }
}

// 从服务器恢复公众号列表
async function restoreAccountsFromServer() {
  try {
    toast.add({ title: '正在恢复公众号列表...', description: '从服务器拉取数据中', color: 'blue' });
    const result = await getMyAccounts();

    if (result.ret === 0 && result.accounts.length > 0) {
      await importMpAccounts(result.accounts);
      toast.add({
        title: '恢复成功',
        description: `已从服务器恢复 ${result.accounts.length} 个公众号`,
        color: 'green',
      });
    } else if (result.accounts.length === 0) {
      toast.add({ title: '没有找到公众号', description: '服务器上没有存储的公众号数据', color: 'amber' });
    } else {
      toast.add({ title: '恢复失败', description: result.errmsg || '未知错误', color: 'red' });
    }
  } catch (e: any) {
    toast.add({ title: '恢复异常', description: e.message || '网络错误', color: 'red' });
  }
}

// CredentialDialog 相关变量
const credentialsDialogOpen = ref(false);
const credentialState = ref<CredentialState>('inactive');
const credentialPendingCount = ref(0);
const credentialColor: ComputedRef<ChipColor> = computed<ChipColor>(() => {
  switch (credentialState.value) {
    case 'active':
      return 'green';
    case 'inactive':
      return 'gray';
    case 'warning':
      return 'amber';
    default:
      return 'gray';
  }
});

const credentialBadgeText = computed(() => {
  const count = credentialPendingCount.value;
  if (count <= 0) return '';
  return count > 9 ? '+' : `${count}`;
});
const isCredentialActive = computed(() => credentialState.value === 'active');
</script>

<template>
  <ul class="hidden md:flex items-center gap-5">
    <!-- 从服务器恢复公众号列表 -->
    <li>
      <UTooltip text="从服务器恢复公众号列表">
        <UIcon
          @click="restoreAccountsFromServer"
          name="i-lucide:database"
          class="size-7 text-zinc-400 hover:text-green-500 cursor-pointer transition-colors"
        />
      </UTooltip>
    </li>

    <!-- 批量同步到内容库 -->
    <li>
      <UTooltip text="批量同步最新2篇文章到内容库">
        <UIcon
          @click="triggerBatchSync"
          name="i-lucide:cloud-upload"
          class="size-7 text-zinc-400 hover:text-blue-500 cursor-pointer transition-colors"
        />
      </UTooltip>
    </li>

    <!-- 通知 -->
    <!--    <li>-->
    <!--      <UTooltip text="通知">-->
    <!--        <UChip text="3" size="2xl" color="amber">-->
    <!--          <UIcon name="i-lucide:bell" class="action-icon" />-->
    <!--        </UChip>-->
    <!--      </UTooltip>-->
    <!--    </li>-->

    <li>
      <UTooltip text="加入QQ群">
        <UIcon
          @click="modal.open(QQGroupModal)"
          name="i-tdesign:logo-qq-filled"
          class="size-7 text-zinc-400 hover:text-blue-500 cursor-pointer transition-colors"
        />
      </UTooltip>
    </li>

    <!-- Credential -->
    <li>
      <CredentialsDialog
        v-model:open="credentialsDialogOpen"
        v-model:state="credentialState"
        @update:pending-count="credentialPendingCount = $event"
      />
      <UTooltip text="抓取 Credentials">
        <div class="relative">
          <UIcon
            @click="credentialsDialogOpen = true"
            name="i-lucide:dog"
            :class="[
              'size-7 cursor-pointer transition-colors',
              { 'text-zinc-400 hover:text-blue-500': !isCredentialActive },
              { 'text-green-500 hover:text-green-600': isCredentialActive },
            ]"
          />
          <span
            v-if="credentialBadgeText"
            class="absolute -top-1 -right-1 text-[10px] leading-none rounded-full bg-rose-500 text-white px-1.5 py-0.5 min-w-[16px] text-center"
          >
            {{ credentialBadgeText }}
          </span>
        </div>
      </UTooltip>
    </li>

    <!-- 文档 -->
    <li>
      <UTooltip text="文档">
        <UIcon
          name="i-lucide:book-open"
          @click="gotoLink(docsWebSite)"
          class="size-7 text-zinc-400 hover:text-blue-500 cursor-pointer transition-colors"
        />
      </UTooltip>
    </li>

    <!-- GitHub -->
    <li>
      <UTooltip text="GitHub">
        <UIcon
          @click="gotoLink('https://github.com/wechat-article/wechat-article-exporter')"
          name="i-lucide:github"
          class="size-7 text-zinc-400 hover:text-blue-500 cursor-pointer transition-colors"
        />
      </UTooltip>
    </li>
  </ul>
</template>

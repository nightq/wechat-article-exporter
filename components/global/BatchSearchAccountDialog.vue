<template>
  <USlideover v-model="isOpen" side="left" :ui="{ overlay: { background: 'bg-zinc-400/75' } }">
    <div
      class="rounded-lg divide-y divide-gray-100 dark:divide-gray-800 shadow bg-white dark:bg-gray-900 flex flex-col flex-1 overflow-y-scroll"
    >
      <div class="sticky top-0 bg-white py-4 px-2 shadow">
        <h2 class="text-lg font-semibold px-2 mb-2">批量添加公众号</h2>
        <div class="px-2">
          <p class="text-sm text-slate-500 mb-2">
            请输入公众号名称，每行一个。系统将自动搜索并添加。
          </p>
          <textarea
            v-model="inputNames"
            class="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            rows="8"
            placeholder="微信派&#10; coder_threads&#10; 前端之禅"
          />
          <div class="flex items-center gap-2 mt-2">
            <UButton
              color="blue"
              :loading="searching"
              :disabled="!inputNames.trim()"
              @click="batchSearch"
            >
              开始搜索
            </UButton>
            <p class="text-sm text-slate-500">
              搜索结果将显示在下方
            </p>
          </div>
        </div>
      </div>
      <div class="flex-1">
        <!-- 筛选状态 -->
        <div v-if="filtering" class="text-center mt-2 py-2 text-blue-500 text-sm">
          正在筛选已存在的账号...
        </div>

        <!-- 搜索结果统计 -->
        <div v-if="searchResult.summary" class="px-2 py-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-md mb-2">
          <div class="flex justify-between items-center mb-2">
            <h3 class="text-sm font-semibold text-blue-800 dark:text-blue-300">搜索结果统计</h3>
            <span class="text-xs text-blue-600 dark:text-blue-400">成功: {{ searchResult.successCount }} | 已存在: {{ searchResult.existsCount }} | 失败: {{ searchResult.failureCount }} | 未找到: {{ searchResult.notFoundCount }}</span>
          </div>

          <!-- 已存在列表 -->
          <div v-if="searchResult.exists.length > 0" class="mt-2">
            <p class="text-xs font-medium text-blue-600 dark:text-blue-400 mb-1">已存在跳过 ({{ searchResult.exists.length }}):</p>
            <ul class="space-y-1">
              <li v-for="(name, index) in searchResult.exists" :key="index" class="text-xs text-blue-700 dark:text-blue-300 flex items-center gap-1">
                <i class="i-lucide:shield-check size-3 flex-shrink-0" />
                <span class="truncate">{{ name }}</span>
              </li>
            </ul>
          </div>

          <!-- 搜索失败列表 -->
          <div v-if="searchResult.failures.length > 0" class="mt-2">
            <p class="text-xs font-medium text-rose-600 dark:text-rose-400 mb-1">搜索失败 ({{ searchResult.failures.length }}):</p>
            <ul class="space-y-1">
              <li v-for="(item, index) in searchResult.failures" :key="index" class="text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1">
                <i class="i-lucide:x-circle size-3 flex-shrink-0" />
                <span class="truncate">{{ item.name }}: {{ item.error }}</span>
              </li>
            </ul>
          </div>

          <!-- 未找到列表 -->
          <div v-if="searchResult.notFound.length > 0" class="mt-2">
            <p class="text-xs font-medium text-amber-600 dark:text-amber-400 mb-1">未找到 ({{ searchResult.notFound.length }}):</p>
            <ul class="space-y-1">
              <li v-for="(name, index) in searchResult.notFound" :key="index" class="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
                <i class="i-lucide:search-minus size-3 flex-shrink-0" />
                <span class="truncate">{{ name }}</span>
              </li>
            </ul>
          </div>

          <!-- 成功列表 -->
          <div v-if="searchResult.successes.length > 0" class="mt-2">
            <p class="text-xs font-medium text-green-600 dark:text-green-400 mb-1">搜索成功 ({{ searchResult.successes.length }}):</p>
            <ul class="space-y-1">
              <li v-for="(account, index) in searchResult.successes" :key="index" class="text-xs text-green-700 dark:text-green-300 flex items-center gap-1">
                <i class="i-lucide:check-circle size-3 flex-shrink-0" />
                <span class="truncate">{{ account.nickname }}</span>
              </li>
            </ul>
          </div>
        </div>

        <!-- 搜索结果列表 -->
        <ul class="divide-y antialiased">
          <li
            v-for="account in accountList"
            :key="account.fakeid"
            class="flex items-center px-2 py-3 hover:bg-slate-50 hover:cursor-pointer transition-colors"
            @click="selectAccount(account)"
          >
            <img class="size-16 mr-3 rounded-full" :src="account.round_head_img" alt="" />
            <div class="flex-1 min-w-0">
              <div class="flex justify-between items-center">
                <p class="font-semibold truncate">{{ account.nickname }}</p>
                <p class="text-sky-500 font-medium text-xs">
                  {{ ACCOUNT_TYPE[account.service_type] }}
                </p>
              </div>
              <p class="text-gray-500 text-xs truncate">微信号: {{ account.alias || '未设置' }}</p>
            </div>
          </li>
        </ul>

        <p v-if="loading" class="flex justify-center items-center my-2 py-2">
          <Loader :size="28" class="animate-spin text-slate-500" />
        </p>
        <p v-else-if="noMoreData && !searching" class="text-center mt-2 py-2 text-slate-400 text-sm">已全部加载完毕</p>
        <button
          v-else-if="accountList.length > 0 && !searching"
          @click="loadData"
          class="block mx-auto my-2 h-8 px-4 text-sm font-semibold rounded-md border border-slate-200 text-slate-900 dark:text-slate-300 hover:border-slate-400"
          type="button"
        >
          加载更多
        </button>

        <div v-if="searching" class="text-center mt-2 py-2 text-slate-500 text-sm">
          搜索中...
        </div>

        <!-- 添加所有按钮 -->
        <div v-if="!searching && !filtering && accountList.length > 0" class="px-2 py-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-md mt-2">
          <p class="text-sm text-green-600 dark:text-green-400 mb-2">
            已找到 {{ accountList.length }} 个公众号（搜索结果实时更新中...）
          </p>
          <UButton color="green" size="sm" class="w-full" @click="addAllAccounts">
            一键添加所有
          </UButton>
        </div>
      </div>
      <div class="sticky bottom-0 bg-white py-3 px-2 shadow border-t border-gray-100 dark:border-gray-800">
        <UButton color="gray" class="w-full" @click="close">关闭</UButton>
      </div>
    </div>
  </USlideover>
</template>

<script setup lang="ts">
import { Loader } from 'lucide-vue-next';
import { searchAccounts } from '~/apis';
import LoginModal from '~/components/modal/Login.vue';
import { ACCOUNT_LIST_PAGE_SIZE, ACCOUNT_TYPE } from '~/config';
import type { AccountInfo } from '~/types/types';
import { getAllInfo } from '~/store/v2/info';

const toast = useToast();
const modal = useModal();

const isOpen = ref(false);
const inputNames = ref('');
const searching = ref(false);
const accountList = reactive<AccountInfo[]>([]);
let begin = 0;
let currentKeyword = '';

const loading = ref(false);
const noMoreData = ref(false);
const filtering = ref(false);

// 搜索结果统计
const searchResult = ref({
  summary: false,
  successCount: 0,
  failureCount: 0,
  notFoundCount: 0,
  existsCount: 0,
  successes: [] as AccountInfo[],
  failures: [] as { name: string; error: string }[],
  notFound: [] as string[],
  exists: [] as string[],
});

const close = () => {
  isOpen.value = false;
  resetSearchResult();
};

const emit = defineEmits(['select:account', 'batch:added']);

function open() {
  isOpen.value = true;
  accountList.length = 0;
  inputNames.value = '';
  begin = 0;
  noMoreData.value = false;
  currentKeyword = '';
  resetSearchResult();
}

// 批量添加所有账号
async function addAllAccounts() {
  if (accountList.length === 0) return;

  let addedCount = 0;
  for (const account of accountList) {
    isOpen.value = false;
    emit('select:account', account);
    addedCount++;
  }

  // 发送批量添加完成事件
  emit('batch:added', addedCount);

  // 重置对话框
  accountList.length = 0;
  resetSearchResult();
}

function resetSearchResult() {
  searchResult.value = {
    summary: false,
    successCount: 0,
    failureCount: 0,
    notFoundCount: 0,
    existsCount: 0,
    successes: [],
    failures: [],
    notFound: [],
    exists: [],
  };
}

// 生成随机延迟（毫秒）
function getRandomDelay(min = 500, max = 1500): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// 搜索单个公众号
async function searchSingleAccount(name: string): Promise<AccountInfo | null> {
  try {
    const [accounts] = await searchAccounts(0, name);
    if (accounts.length > 0) {
      return accounts[0];
    }
    return null;
  } catch (e: any) {
    console.error(`搜索公众号 ${name} 失败:`, e);
    throw e;
  }
}

async function batchSearch() {
  const names = inputNames.value
    .split('\n')
    .map(n => n.trim())
    .filter(n => n.length > 0);

  if (names.length === 0) {
    toast.add({
      color: 'rose',
      title: '错误',
      description: '请输入公众号名称',
      icon: 'i-octicon:bell-24',
    });
    return;
  }

  // 第一阶段：先过滤已存在的账号（获取已导入账号列表，不加延时）
  filtering.value = true;
  const existingAccounts = await getAllInfo();
  // 同时检查 fakeid 和 nickname，提高匹配准确率
  const existingFakeids = new Set(existingAccounts.map(a => a.fakeid));
  // 使用小写去除空格后匹配，提高匹配成功率
  const existingNicknames = new Set(existingAccounts
    .filter(a => a.nickname)
    .map(a => a.nickname!.trim().toLowerCase()));
  filtering.value = false;

  console.log('[BatchSearch] 已存在账号数量:', existingAccounts.length);
  console.log('[BatchSearch] 已存在 fakeids:', existingFakeids.size);
  console.log('[BatchSearch] 已存在 nicknames:', existingNicknames.size);

  searching.value = true;
  accountList.length = 0;
  begin = 0;
  noMoreData.value = false;
  currentKeyword = '';
  resetSearchResult();

  let successCount = 0;
  let failureCount = 0;
  let notFoundCount = 0;
  let existsCount = 0;
  const failures: { name: string; error: string }[] = [];
  const notFound: string[] = [];
  const successes: AccountInfo[] = [];
  const exists: string[] = [];

  // 第二阶段：逐个搜索剩余的公众号
  // 过滤掉已存在的账号，只搜索新的账号
  const namesToSearch: string[] = [];
  for (const name of names) {
    // 检查 fakeid 是否已存在
    if (existingFakeids.has(name.trim())) {
      exists.push(name);
      existsCount++;
      continue;
    }
    // 检查 nickname 是否已存在（忽略大小写和空格）
    const normalizedInput = name.trim().toLowerCase();
    if (existingNicknames.has(normalizedInput)) {
      exists.push(name);
      existsCount++;
      continue;
    }
    namesToSearch.push(name);
  }

  console.log('[BatchSearch] 需要搜索的数量:', namesToSearch.length);
  console.log('[BatchSearch] 已存在跳过的数量:', exists.length);

  // 对需要搜索的名称加延时
  for (let i = 0; i < namesToSearch.length; i++) {
    const name = namesToSearch[i];

    // 每次搜索前暂停随机时间，防止 API 访问过快
    if (i > 0) {
      const delay = getRandomDelay(800, 2000);
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    try {
      const account = await searchSingleAccount(name);
      if (account) {
        // 再次检查是否已存在（防止并发插入或名称匹配到不同账号）
        if (existingFakeids.has(account.fakeid)) {
          exists.push(name);
          existsCount++;
        } else if (!accountList.some(a => a.fakeid === account.fakeid)) {
          accountList.push(account);
          successes.push(account);
          successCount++;
        }
      } else {
        notFound.push(name);
        notFoundCount++;
      }
    } catch (e: any) {
      failures.push({
        name: name,
        error: e.message || '未知错误',
      });
      failureCount++;
    }

    // 实时更新搜索结果统计
    searchResult.value = {
      summary: true,
      successCount,
      failureCount,
      notFoundCount,
      existsCount,
      successes: [...successes],
      failures: [...failures],
      notFound: [...notFound],
      exists: [...exists],
    };
  }

  // 显示总体统计信息
  const totalProcessed = successCount + failureCount + notFoundCount + existsCount;
  if (totalProcessed > 0) {
    toast.add({
      color: successCount > 0 ? 'green' : 'amber',
      title: '搜索完成',
      description: `成功: ${successCount} | 已存在: ${existsCount} | 失败: ${failureCount} | 未找到: ${notFoundCount}`,
      icon: 'i-octicon:check-24',
    });
  }

  searching.value = false;
  currentKeyword = names[0] || '';
}

/**
 * 加载更多公众号数据
 */
async function loadData() {
  if (!currentKeyword && accountList.length === 0) {
    return;
  }

  loading.value = true;

  try {
    const [accounts, completed] = await searchAccounts(begin, currentKeyword);
    accountList.push(...accounts);
    begin += ACCOUNT_LIST_PAGE_SIZE;
    noMoreData.value = completed;
  } catch (e: any) {
    if (e.message === 'session expired') {
      modal.open(LoginModal);
    } else {
      console.error(e);
      toast.add({
        color: 'rose',
        title: '错误',
        description: e.message,
        icon: 'i-octicon:bell-24',
      });
    }
  } finally {
    loading.value = false;
  }
}

/**
 * 选择公众号
 * @param account
 */
function selectAccount(account: AccountInfo) {
  isOpen.value = false;
  emit('select:account', account);
}

defineExpose({
  open,
});
</script>

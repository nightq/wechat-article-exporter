<script setup lang="ts">
import type {
  ColDef,
  GetRowIdParams,
  GridApi,
  GridOptions,
  GridReadyEvent,
  ICellRendererParams,
  SelectionChangedEvent,
  ValueGetterParams,
} from 'ag-grid-community';
import { AgGridVue } from 'ag-grid-vue3';
import { defu } from 'defu';
import { formatTimeStamp } from '#shared/utils/helpers';
import { getArticleList, getLatest5Articles } from '~/apis';
import AutoSyncManager from '~/components/AutoSyncManager.vue';
import BatchSearchAccountDialog from '~/components/global/BatchSearchAccountDialog.vue';
import GlobalSearchAccountDialog from '~/components/global/SearchAccountDialog.vue';
import GridAccountActions from '~/components/grid/AccountActions.vue';
import GridLoadProgress from '~/components/grid/LoadProgress.vue';
import ConfirmModal from '~/components/modal/Confirm.vue';
import LoginModal from '~/components/modal/Login.vue';
import toastFactory from '~/composables/toast';
import useLoginCheck from '~/composables/useLoginCheck';
import { IMAGE_PROXY, websiteName } from '~/config';
import { sharedGridOptions } from '~/config/shared-grid-options';
import { deleteAccountData } from '~/store/v2';
import { getArticleCache, hitCache, updateArticleCache } from '~/store/v2/article';
import { db } from '~/store/v2/db';
import { getAllInfo, getInfoCache, importMpAccounts, type MpAccount, updateInfoCache } from '~/store/v2/info';
import type { SyncTask } from '~/store/v2/sync-task';
import type { AccountManifest, MpAccount as MpAccountType } from '~/types/account';
import type { Preferences } from '~/types/preferences';
import { exportAccountJsonFile } from '~/utils/exporter';
import { createBooleanColumnFilterParams, createDateColumnFilterParams } from '~/utils/grid';

useHead({
  title: `公众号管理 | ${websiteName}`,
});

interface PromiseInstance {
  resolve: (value: unknown) => void;
  reject: (reason?: any) => void;
}

const toast = toastFactory();
const modal = useModal();
const { checkLogin } = useLoginCheck();

const { getSyncTimestamp } = useSyncDeadline();
const syncToTimestamp = getSyncTimestamp();

const preferences = usePreferences();

// 账号事件总线，用于和 Credentials 面板保持列表同步
const { accountEventBus } = useAccountEventBus();
accountEventBus.on(event => {
  if (event === 'account-added' || event === 'account-removed') {
    refresh();
  }
});

const searchAccountDialogRef = ref<typeof GlobalSearchAccountDialog | null>(null);
const batchSearchAccountDialogRef = ref<typeof BatchSearchAccountDialog | null>(null);

// 批量同步所有已添加的公众号
const batchSyncLoading = ref(false);
const syncToRemoteLoading = ref(false);

async function syncAccountsToRemote() {
  syncToRemoteLoading.value = true;
  try {
    // 1. 从 IndexedDB 读取所有公众号
    const accounts = await db.info.toArray();
    if (accounts.length === 0) {
      toast.error('本地没有公众号数据', '请先在本地添加公众号');
      return;
    }

    toast.info('正在同步...', `正在将 ${accounts.length} 个公众号推送到远端`);

    // 2. 推送到远端 KV
    const res = await fetch('/api/debug/sync-accounts-to-kv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accounts }),
    });

    const result = await res.json();

    if (result.status === 'ok') {
      toast.success('同步成功', `成功推送 ${result.synced_count} 个公众号`);
    } else {
      toast.error('同步失败', result.error || '未知错误');
    }
  } catch (e: any) {
    toast.error('同步异常', e.message);
  } finally {
    syncToRemoteLoading.value = false;
  }
}
async function batchSyncAllAccounts() {
  if (!checkLogin()) return;

  try {
    batchSyncLoading.value = true;

    const result = await $fetch<any>('/api/mp/batchSync', {
      method: 'POST',
      body: {
        autoTrigger: false,
      },
      ignoreResponseError: true,
    });

    if (result.ret === 0) {
      toast.add({
        color: 'green',
        title: '批量同步任务已启动',
        description: `任务ID: ${result.taskId}`,
        icon: 'i-octicon:check-24',
      });
      // 刷新任务列表
      await getBatchSyncTasks();
    } else {
      toast.error('批量同步失败', result.errmsg || '未知错误');
    }
  } catch (e: any) {
    toast.error('批量同步失败', e.message);
  } finally {
    batchSyncLoading.value = false;
  }
}

// 将 AccountInfo 转换为 MpAccount
function accountInfoToMpAccount(account: any) {
  return {
    fakeid: account.fakeid,
    completed: false,
    count: 0,
    articles: 0,
    nickname: account.nickname,
    round_head_img: account.round_head_img,
    total_count: 0,
  };
}

const addBtnLoading = ref(false);
function addAccount() {
  if (!checkLogin()) return;

  searchAccountDialogRef.value!.open();
}
function addBatchAccounts() {
  if (!checkLogin()) return;

  batchSearchAccountDialogRef.value!.open();
}

// 单个账号添加（来自全局搜索）
async function onSelectAccount(account: MpAccount) {
  addBtnLoading.value = true;
  await loadAccountArticle(account, false);
  await refresh();
  addBtnLoading.value = false;
  toast.success('公众号添加成功', `已成功添加公众号【${account.nickname}】，并同步了第一页的文章数据`);
  accountEventBus.emit('account-added', { fakeid: account.fakeid });
}

// 批量搜索模式下的单个账号添加
async function onSelectBatchAccount(account: any) {
  const accountData = accountInfoToMpAccount(account);
  addBtnLoading.value = true;
  try {
    await loadAccountArticle(accountData, false);
    await refresh();
    toast.success('公众号添加成功', `已成功添加公众号【${accountData.nickname}】`);
  } catch (e: any) {
    toast.error('添加失败', e.message);
  } finally {
    addBtnLoading.value = false;
  }
  accountEventBus.emit('account-added', { fakeid: accountData.fakeid });

  // 在账号添加完成后添加随机延迟，避免频繁调用
  const delay = Math.floor(Math.random() * 2000) + 500; // 0.5-2.5秒随机延迟
  await new Promise(resolve => setTimeout(resolve, delay));
}

// 处理批量添加完成事件
function onBatchAdded(count: number) {
  if (count > 0) {
    toast.add({
      color: 'green',
      title: '批量添加完成',
      description: `成功添加 ${count} 个公众号，开始同步文章...`,
      icon: 'i-octicon:check-24',
    });

    // 延迟一段时间再开始同步，让用户看到成功消息
    setTimeout(() => {
      syncBatchAddedAccounts(count);
    }, 1000);
  }
}

// 同步批量添加的公众号文章，带随机延迟
async function syncBatchAddedAccounts(count: number) {
  if (!checkLogin()) return;

  isCanceled.value = false;
  addBtnLoading.value = true;

  try {
    // 从 IndexedDB 中获取刚添加的公众号列表
    const allAccounts = await getAllInfo();
    const recentAccounts = allAccounts.slice(-count); // 获取最后添加的 accounts

    if (recentAccounts.length === 0) {
      toast.add({
        color: 'amber',
        title: '提示',
        description: '没有找到刚添加的公众号',
        icon: 'i-octicon:info-24',
      });
      return;
    }

    // 逐个同步，带随机延迟
    for (let i = 0; i < recentAccounts.length; i++) {
      const account = recentAccounts[i];

      // 添加前几个账号的随机延迟（避免同时触发）
      if (i > 0) {
        const delay = Math.floor(Math.random() * 3000) + 1000; // 1-4秒随机延迟
        await new Promise(resolve => setTimeout(resolve, delay));
      }

      await loadAccountArticle(account, false);
    }

    toast.success('同步完成', `已成功同步 ${recentAccounts.length} 个公众号的文章`);
  } catch (e: any) {
    toast.error('同步失败', e.message);
  } finally {
    addBtnLoading.value = false;
  }
}

// 表示同步过程中是否执行了取消操作
const isCanceled = ref(false);
const isDeleting = ref(false);
const isSyncing = ref(false);

// 当前正在同步的公众号id
const syncingRowId = ref<string | null>(null);

const syncTimer = ref<number | null>(null);

async function _load(
  account: MpAccount,
  begin: number,
  loadMore: boolean,
  promise: PromiseInstance,
  skipDelay = false
) {
  if (isCanceled.value) {
    isCanceled.value = false; // 这里需要将状态复位
    promise.reject(new Error('已取消同步'));
    return;
  }

  syncingRowId.value = account.fakeid;
  isSyncing.value = true;

  // 首次加载时添加随机延迟，防止 API 访问过快
  if (begin === 0 && !skipDelay) {
    const delay = Math.floor(Math.random() * 2000) + 500; // 0.5-2.5秒随机延迟
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  const [articles = [], completed] = await getArticleList(account, begin);
  if (isCanceled.value) {
    isCanceled.value = false;
    promise.reject(new Error('已取消同步'));
    return;
  }
  if (completed) {
    await updateRow(account.fakeid);
    syncingRowId.value = null;
    isSyncing.value = false;
    promise.resolve(account);
    return;
  }

  const count = articles.filter(article => article.itemidx === 1).length; // 消息数
  begin += count;

  // 检查是否可以「快进」，也就是存在比 lastArticle 更早的缓存数据
  // todo: 这里还可以继续优化，防止出现多段不连续的范围
  const lastArticle = articles.at(-1);
  if (lastArticle && lastArticle.create_time < account.last_update_time!) {
    if (await hitCache(account.fakeid, lastArticle.create_time)) {
      const cachedArticles = (await getArticleCache(account.fakeid, lastArticle.create_time)) || [];

      // 更新 begin 参数
      const count = cachedArticles.filter(article => article.itemidx === 1).length;
      begin += count;
      articles.push(...cachedArticles);
    }
  }

  if (articles.at(-1)!.create_time < syncToTimestamp) {
    // 已同步到配置的时间范围
    loadMore = false;
  }

  await updateRow(account.fakeid);
  if (loadMore) {
    syncTimer.value = window.setTimeout(
      () => {
        if (isCanceled.value) {
          console.warn('已取消同步');
          isCanceled.value = false;
          promise.reject(new Error('已取消同步'));
          return;
        }
        _load(account, begin, true, promise);
      },
      ((preferences.value as unknown as Preferences).accountSyncSeconds || 5) * 1000
    );
  } else {
    syncingRowId.value = null;
    isSyncing.value = false;
    promise.resolve(account);
  }
}

// 同步指定公众号
async function loadAccountArticle(account: MpAccount, loadMore = true) {
  return new Promise((resolve, reject) => {
    const promise: PromiseInstance = { resolve, reject };

    // 调用 _load 时跳过延时，因为延时已经在调用方处理了
    _load(account, 0, loadMore, promise, true).catch(e => {
      syncingRowId.value = null;
      isSyncing.value = false;

      if (e.message === 'session expired') {
        modal.open(LoginModal);
      }
      reject(e);
    });
  });
}

// 同步指定公众号的最新 N 篇文章
async function loadAccountLatest5Articles(account: MpAccount, count: number = 2) {
  if (!checkLogin()) return;

  try {
    isCanceled.value = false;
    // 传入公众号名字和文章数量
    const result = await getLatest5Articles(account.nickname, count);

    if (result.ret === 0) {
      // 更新文章缓存
      const articles = result.articles || [];
      if (articles.length > 0) {
        // 格式化为 AppMsgEx 类型
        const formattedArticles = articles.map((article: any) => ({
          appmsgid: article.appmsgid,
          itemidx: article.itemidx,
          title: article.title,
          create_time: article.create_time,
          update_time: article.update_time,
          digest: article.digest,
          author: article.author,
          link: article.link,
          cover: article.cover,
          is_deleted: article.is_deleted || false,
        }));
        // 写入缓存
        // @ts-expect-error internal function
        await updateArticleCache(account, {
          publish_page: JSON.stringify({
            total_count: formattedArticles.length,
            publish_list: formattedArticles.map(a => ({
              publish_info: JSON.stringify({
                appmsgex: [a],
              }),
            })),
          }),
        });
      }
      toast.success('同步最新文章完成', `公众号【${account.nickname}】的最新${count}篇文章已同步`);
    } else {
      toast.error('同步失败', result.errmsg || '获取文章失败');
    }
  } catch (e: any) {
    toast.error('同步失败', e.message);
  }
}

// 同步所有公众号
async function loadSelectedAccountArticle() {
  if (!checkLogin()) return;

  isCanceled.value = false;

  try {
    const rows = getSelectedRows();
    // 逐个同步，带随机延迟
    for (let i = 0; i < rows.length; i++) {
      const account = rows[i];

      // 第一个不延时，后续的随机延时
      if (i > 0) {
        const delay = Math.floor(Math.random() * 3000) + 1000; // 1-4秒随机延迟
        await new Promise(resolve => setTimeout(resolve, delay));
      }

      await loadAccountArticle(account);
    }
    toast.success(`已成功同步 ${rows.length} 个公众号`);
  } catch (e: any) {
    toast.error('同步失败', e.message);
  }
}

let globalRowData: MpAccount[] = [];

const columnDefs = ref<ColDef[]>([
  {
    colId: 'fakeid',
    headerName: 'fakeid',
    field: 'fakeid',
    cellDataType: 'text',
    filter: 'agTextColumnFilter',
    minWidth: 200,
    cellClass: 'font-mono',
    initialHide: true,
  },
  {
    colId: 'round_head_img',
    headerName: '头像',
    field: 'round_head_img',
    sortable: false,
    filter: false,
    cellRenderer: (params: ICellRendererParams) => {
      return `<img alt="" src="${IMAGE_PROXY + params.value}" style="height: 30px; width: 30px; object-fit: cover; border: 1px solid #e5e7eb; border-radius: 100%;" />`;
    },
    cellClass: 'flex justify-center items-center',
    minWidth: 80,
  },
  {
    colId: 'nickname',
    headerName: '名称',
    field: 'nickname',
    cellDataType: 'text',
    filter: 'agTextColumnFilter',
    tooltipField: 'nickname',
    minWidth: 200,
  },
  {
    colId: 'create_time',
    headerName: '添加时间',
    field: 'create_time',
    valueFormatter: p => (p.value ? formatTimeStamp(p.value) : ''),
    filter: 'agDateColumnFilter',
    filterParams: createDateColumnFilterParams(),
    filterValueGetter: (params: ValueGetterParams) => {
      return new Date(params.getValue('create_time') * 1000);
    },
    sort: 'desc',
    minWidth: 180,
    initialHide: true,
    cellClass: 'flex justify-center items-center font-mono',
  },
  {
    colId: 'update_time',
    headerName: '最后同步时间',
    field: 'update_time',
    valueFormatter: p => (p.value ? formatTimeStamp(p.value) : ''),
    filter: 'agDateColumnFilter',
    filterParams: createDateColumnFilterParams(),
    filterValueGetter: (params: ValueGetterParams) => {
      return new Date(params.getValue('update_time') * 1000);
    },
    minWidth: 180,
    cellClass: 'flex justify-center items-center font-mono',
  },
  {
    colId: 'total_count',
    headerName: '消息总数',
    field: 'total_count',
    cellDataType: 'number',
    cellRenderer: 'agAnimateShowChangeCellRenderer',
    filter: 'agNumberColumnFilter',
    cellClass: 'flex justify-center items-center font-mono',
    minWidth: 150,
  },
  {
    colId: 'count',
    headerName: '已同步消息数',
    field: 'count',
    cellDataType: 'number',
    cellRenderer: 'agAnimateShowChangeCellRenderer',
    filter: 'agNumberColumnFilter',
    cellClass: 'flex justify-center items-center font-mono',
    minWidth: 180,
  },
  {
    colId: 'articles',
    headerName: '已同步文章数',
    field: 'articles',
    cellDataType: 'number',
    cellRenderer: 'agAnimateShowChangeCellRenderer',
    filter: 'agNumberColumnFilter',
    cellClass: 'flex justify-center items-center font-mono',
    minWidth: 180,
    initialHide: true,
  },
  {
    colId: 'load_percent',
    headerName: '同步进度',
    valueGetter: params => (params.data.total_count === 0 ? 0 : params.data.count / params.data.total_count),
    cellDataType: 'number',
    cellRenderer: GridLoadProgress,
    filter: 'agNumberColumnFilter',
    minWidth: 200,
  },
  {
    colId: 'completed',
    headerName: '是否同步完成',
    field: 'completed',
    cellDataType: 'boolean',
    filter: 'agSetColumnFilter',
    filterParams: createBooleanColumnFilterParams('已同步完成', '未同步完成'),
    cellClass: 'flex justify-center items-center',
    headerClass: 'justify-center',
    minWidth: 200,
  },
  {
    colId: 'action',
    headerName: '操作',
    field: 'fakeid',
    sortable: false,
    filter: false,
    cellRenderer: GridAccountActions,
    cellRendererParams: {
      onSync: (params: ICellRendererParams) => {
        if (!checkLogin()) return;

        isCanceled.value = false;
        loadAccountArticle(params.data)
          .then(() => {
            toast.success('同步完成', `公众号【${params.data.nickname}】的文章已同步完毕`);
          })
          .catch(e => {
            toast.error('同步失败', e.message);
          });
      },
      onSyncLatest5: (params: ICellRendererParams) => {
        if (!checkLogin()) return;

        loadAccountLatest5Articles(params.data);
      },
      onSyncToContentDB: async (params: ICellRendererParams) => {
        if (!checkLogin()) return;

        try {
          // 使用 $fetch，自动携带 cookie（与批量同步相同）
          const result = await $fetch<any>('/api/mp/batchSync', {
            method: 'POST',
            body: {
              fakeids: [params.data.fakeid],
              count: 5,
              autoTrigger: false,
            },
            ignoreResponseError: true,
          });

          if (result.ret === 0) {
            toast.add({
              color: 'green',
              title: '同步任务已创建',
              description: `公众号【${params.data.nickname}】的同步任务已启动，任务ID: ${result.taskId}`,
              icon: 'i-octicon:check-24',
            });
            // 刷新任务列表
            await getBatchSyncTasks();
          } else {
            toast.error('同步失败', result.errmsg || '未知错误');
          }
        } catch (e: any) {
          toast.error('同步失败', e.message);
        }
      },
      onStop: (params: ICellRendererParams) => {
        isCanceled.value = true;
        if (syncTimer.value) {
          window.clearTimeout(syncTimer.value);
          syncTimer.value = null;
        }

        syncingRowId.value = null;
        isSyncing.value = false;
      },
      isDeleting: isDeleting,
      isSyncing: isSyncing,
      syncingRowId: syncingRowId,
    },
    cellClass: 'flex justify-center items-center',
    maxWidth: 100,
    pinned: 'right',
  },
]);

// 注意，`defu`函数最左边的参数优先级最高
const gridOptions: GridOptions = defu(
  {
    getRowId: (params: GetRowIdParams) => String(params.data.fakeid),
  },
  sharedGridOptions
);

const gridApi = shallowRef<GridApi | null>(null);
function onGridReady(params: GridReadyEvent) {
  gridApi.value = params.api;

  restoreColumnState();
  refresh();
}

function onColumnStateChange() {
  if (gridApi.value) {
    saveColumnState();
  }
}
function saveColumnState() {
  const state = gridApi.value?.getColumnState();
  localStorage.setItem('agGridColumnState-account', JSON.stringify(state));
}

function restoreColumnState() {
  const stateStr = localStorage.getItem('agGridColumnState-account');
  if (stateStr) {
    const state = JSON.parse(stateStr);
    gridApi.value?.applyColumnState({
      state,
      applyOrder: true,
    });
  }
}

async function refresh() {
  globalRowData = await getAllInfo();
  gridApi.value?.setGridOption('rowData', globalRowData);
}

async function updateRow(fakeid: string) {
  const rowNode = gridApi.value?.getRowNode(fakeid);
  if (rowNode) {
    const info = await getInfoCache(fakeid);
    rowNode.updateData(info);
  }
}

// 当前是否有选中的行
const hasSelectedRows = ref(false);
function onSelectionChanged(evt: SelectionChangedEvent) {
  hasSelectedRows.value = (evt.selectedNodes?.map(node => node.data) || []).length > 0;
}
function getSelectedRows() {
  const rows: MpAccount[] = [];
  gridApi.value?.forEachNodeAfterFilterAndSort(node => {
    if (node.isSelected()) {
      rows.push(node.data);
    }
  });
  return rows;
}

// 删除所选的公众号数据
function deleteSelectedAccounts() {
  const rows = getSelectedRows();
  const ids = rows.map(info => info.fakeid);
  modal.open(ConfirmModal, {
    title: '确定要删除所选公众号的数据吗？',
    description: '删除之后，该公众号的所有数据(包括已下载的文章和留言等)都将被清空。',
    async onConfirm() {
      try {
        isDeleting.value = true;
        await deleteAccountData(ids);
        // 通知 Credentials 面板这些公众号已被移除
        ids.forEach(fakeid => accountEventBus.emit('account-removed', { fakeid: fakeid }));
      } finally {
        isDeleting.value = false;
        await refresh();
      }
    },
  });
}

// 导入公众号
const fileRef = ref<HTMLInputElement | null>(null);
const importBtnLoading = ref(false);
function importAccount() {
  fileRef.value!.click();
}
async function handleFileChange(evt: Event) {
  const files = (evt.target as HTMLInputElement).files;
  if (files && files.length > 0) {
    const file = files[0];

    try {
      importBtnLoading.value = true;

      // 解析 JSON
      const jsonData = JSON.parse(await file.text());
      if (jsonData.usefor !== 'wechat-article-exporter') {
        // 文件格式不正确
        toast.error('导入公众号失败', '导入文件格式不正确，请选择该网站导出的文件进行导入。');
        return;
      }
      const infos = jsonData.accounts;
      if (!infos || infos.length <= 0) {
        // 文件格式不正确
        toast.error('导入公众号失败', '导入文件格式不正确，请选择该网站导出的文件进行导入。');
        return;
      }

      await importMpAccounts(infos);
      await refresh();

      // 自动同步到服务端 KV
      try {
        await $fetch('/api/debug/sync-accounts-to-kv', {
          method: 'POST',
          body: { accounts: infos },
        });
      } catch (e) {
        console.error('同步公众号到服务端失败:', e);
      }
    } catch (error) {
      console.error('导入公众号时 JSON 解析失败:', error);
      toast.error('导入公众号', (error as Error).message);
    } finally {
      importBtnLoading.value = false;
    }
  }
}

// 导出公众号
const exportBtnLoading = ref(false);
function exportAccount() {
  exportBtnLoading.value = true;
  try {
    const rows = getSelectedRows();
    const data: AccountManifest = {
      version: '1.0',
      usefor: 'wechat-article-exporter',
      accounts: rows,
    };
    exportAccountJsonFile(data, '公众号');
    toast.success('导出公众号', `成功导出了 ${rows.length} 个公众号`);
  } finally {
    exportBtnLoading.value = false;
  }
}

const { getActualDateRange } = useSyncDeadline();
</script>

<template>
  <div class="h-full">
    <Teleport defer to="#title">
      <h1 class="text-[28px] leading-[34px] text-slate-12 dark:text-slate-50 font-bold">公众号管理</h1>
    </Teleport>

    <div class="flex flex-col h-full divide-y divide-gray-200">
      <!-- 顶部操作区 -->
      <header class="flex items-stretch gap-3 px-3 py-3">
        <UButton icon="i-lucide:user-plus" color="blue" :disabled="isDeleting || addBtnLoading" @click="addAccount">
          {{ addBtnLoading ? '添加中...' : '添加' }}
        </UButton>
        <UButton icon="i-lucide:users" color="blue" :disabled="isDeleting" @click="addBatchAccounts">
          批量添加
        </UButton>
        <UButton icon="i-lucide:arrow-down-to-line" color="blue" :loading="importBtnLoading" @click="importAccount">
          批量导入
          <input ref="fileRef" type="file" accept=".json" class="hidden" @change="handleFileChange" />
        </UButton>
        <UButton
          icon="i-lucide:arrow-up-from-line"
          color="blue"
          :loading="exportBtnLoading"
          :disabled="!hasSelectedRows"
          @click="exportAccount"
        >
          批量导出
        </UButton>
        <UButton
          icon="i-lucide:cloud-upload"
          color="green"
          variant="outline"
          :loading="syncToRemoteLoading"
          @click="syncAccountsToRemote"
          title="将本地 IndexedDB 中的所有公众号推送到服务端 KV"
        >
          推送本地到远端
        </UButton>
        <UButton
          color="rose"
          icon="i-lucide:user-minus"
          class="disabled:opacity-35"
          :loading="isDeleting"
          :disabled="!hasSelectedRows"
          @click="deleteSelectedAccounts"
        >
          删除
        </UButton>
        <UButton
          color="black"
          icon="i-heroicons:arrow-path-rounded-square-20-solid"
          class="disabled:opacity-35"
          :loading="isSyncing"
          :disabled="isDeleting || !hasSelectedRows"
          @click="loadSelectedAccountArticle"
          >同步</UButton
        >
        <!-- 自动同步管理器 -->
        <AutoSyncManager />
        <div class="hidden xl:flex flex-1 justify-end">
          <span class="self-end text-sm text-blue-500 font-medium">同步范围: {{ getActualDateRange() }}</span>
        </div>
      </header>

      <!-- 数据表格 -->
      <ag-grid-vue
        style="width: 100%; height: 100%"
        :rowData="globalRowData"
        :columnDefs="columnDefs"
        :gridOptions="gridOptions"
        @grid-ready="onGridReady"
        @selection-changed="onSelectionChanged"
        @column-moved="onColumnStateChange"
        @column-visible="onColumnStateChange"
        @column-pinned="onColumnStateChange"
        @column-resized="onColumnStateChange"
      ></ag-grid-vue>
    </div>

    <!-- 添加公众号弹框 -->
    <GlobalSearchAccountDialog ref="searchAccountDialogRef" @select:account="onSelectAccount" />
    <BatchSearchAccountDialog ref="batchSearchAccountDialogRef" @select:account="onSelectBatchAccount" @batch:added="onBatchAdded" />
  </div>
</template>

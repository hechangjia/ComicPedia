"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getComicSummaries, getTask, deleteComic, clearAllComics, saveTask, deleteComicsByIds } from "@/lib/client/db";
import { useListCache } from "@/stores/listCache";
import { recoverZombieTask } from "@/lib/client/generator";
import { reconcileTaskLifecycle, shouldAttemptOffPageReconcile } from "@/hooks/useTaskPageLifecycle";
import { GenerateTask, TaskListItem } from "@/lib/types";
import { exportTasksAsZip, importDataFromFile } from "@/lib/exportImport";
import type { ExportProgress } from "@/lib/exportImport";
import { StorageIndicator } from "@/components/StorageIndicator";
import { Spinner } from "@/components/ui/Spinner";
import { HistoryCard } from "@/components/history/HistoryCard";
import { TrashPanel } from "@/components/history/TrashPanel";
import { buildHistoryOverview, filterHistoryItems, type HistoryFilterId } from "./historyCardStatus";
import { parseHistoryFilter } from "./historyNavigation";
import { ChevronLeft, Clock, Download, Trash2, Upload } from "lucide-react";


export default function HistoryPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"history" | "trash">(() =>
    searchParams.get("tab") === "trash" ? "trash" : "history"
  );
  const {
    getTaskSummaries,
    setTaskSummaries,
    invalidateTasks,
    invalidateTaskSummaries,
  } = useListCache();
  const [history, setHistory] = useState<TaskListItem[]>(() => getTaskSummaries()?.items ?? []);
  const [hasMore, setHasMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);
  const clearConfirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selective export/delete state
  const [exportMode, setExportMode] = useState(false);
  const [deleteMode, setDeleteMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const urlFilter = useMemo(() => parseHistoryFilter(searchParams.get("filter")), [searchParams]);
  const [activeFilter, setActiveFilter] = useState<HistoryFilterId>(urlFilter);
  const historyOverview = buildHistoryOverview(history);
  const visibleHistory = useMemo(() => {
    const filtered = filterHistoryItems(history, activeFilter);
    // 确保没有重复的 key
    return Array.from(new Map(filtered.map(item => [item.id, item])).values());
  }, [activeFilter, history]);

  const selectionMode = exportMode || deleteMode;

  // 同步 selectedIds 到 ref
  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  const loadHistory = useCallback(async (page: number) => {
    try {
      if (page > 1) setLoadingMore(true);
      const result = await getComicSummaries(page, 50);

      const tasks = result.items;
      const zombieIds = tasks
        .filter((t) => t.status === "generating" || t.status === "scripting")
        .map((t) => t.id);
      const stuckServerTaskIds = tasks
        .filter((t) => shouldAttemptOffPageReconcile(t))
        .map((t) => t.id);

      if (zombieIds.length > 0 || stuckServerTaskIds.length > 0) {
        await Promise.allSettled([
          ...zombieIds.map((id) => recoverZombieTask(id)),
          ...stuckServerTaskIds.map((id) => reconcileTaskLifecycle(id)),
        ]);
        const refreshed = await getComicSummaries(page, 50);
        if (page === 1) {
          // 去重
          const uniqueItems = Array.from(new Map(refreshed.items.map(item => [item.id, item])).values());
          setHistory(uniqueItems);
          setTaskSummaries(uniqueItems, refreshed.total);
        } else {
          setHistory((prev) => {
            // 合并并去重
            const existingIds = new Set(prev.map(item => item.id));
            const newItems = refreshed.items.filter(item => !existingIds.has(item.id));
            const merged = [...prev, ...newItems];
            // 在 setHistory 回调外调用 setTasks
            setTimeout(() => setTaskSummaries(merged, refreshed.total), 0);
            return merged;
          });
        }
        setHasMore(refreshed.hasMore);
        setCurrentPage(page);
        return;
      }

      if (page === 1) {
        // 去重
        const uniqueItems = Array.from(new Map(tasks.map(item => [item.id, item])).values());
        setHistory(uniqueItems);
        setTaskSummaries(uniqueItems, result.total);
      } else {
        setHistory((prev) => {
          // 合并并去重
          const existingIds = new Set(prev.map(item => item.id));
          const newItems = tasks.filter(item => !existingIds.has(item.id));
          const merged = [...prev, ...newItems];
          // 在 setHistory 回调外调用 setTasks
          setTimeout(() => setTaskSummaries(merged, result.total), 0);
          return merged;
        });
      }
      setHasMore(result.hasMore);
      setCurrentPage(page);
    } catch (e) {
      console.error("Load history failed:", e);
    } finally {
      setLoadingMore(false);
    }
  }, [setTaskSummaries]);

  useEffect(() => {
    loadHistory(1);
  }, [loadHistory]);

  useEffect(() => {
    setActiveFilter(urlFilter);
  }, [urlFilter]);

  useEffect(() => {
    if (activeFilter === urlFilter) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    if (activeFilter === "all") {
      params.delete("filter");
    } else {
      params.set("filter", activeFilter);
    }

    const query = params.toString();
    router.replace(query ? `/history?${query}` : "/history", { scroll: false });
  }, [activeFilter, router, searchParams, urlFilter]);

  useEffect(() => {
    return () => {
      if (clearConfirmTimeoutRef.current) {
        clearTimeout(clearConfirmTimeoutRef.current);
      }
    };
  }, []);

  const loadMore = useCallback(() => {
    if (!loadingMore && hasMore) {
      loadHistory(currentPage + 1);
    }
  }, [currentPage, hasMore, loadHistory, loadingMore]);

  const handleRemove = useCallback(async (id: string) => {
    try {
      setActionError(null);
      await deleteComic(id);
      invalidateTasks();
      invalidateTaskSummaries();
      await loadHistory(1);
    } catch (error) {
      console.error("Delete failed:", error);
      setActionError("删除失败，任务仍保留。请检查连接后重试。");
    }
  }, [invalidateTaskSummaries, invalidateTasks, loadHistory]);

  const handleClearAll = useCallback(async () => {
    if (confirmClear) {
      if (clearConfirmTimeoutRef.current) {
        clearTimeout(clearConfirmTimeoutRef.current);
        clearConfirmTimeoutRef.current = null;
      }
      try {
        setActionError(null);
        await clearAllComics();
      } catch (error) {
        console.error("Clear history failed:", error);
        setActionError("清空失败，历史记录没有改变。");
        setConfirmClear(false);
        return;
      }
      setHistory([]);
      setHasMore(false);
      setCurrentPage(1);
      setConfirmClear(false);
      invalidateTasks();
      invalidateTaskSummaries();
      return;
    }

    setConfirmClear(true);
    if (clearConfirmTimeoutRef.current) {
      clearTimeout(clearConfirmTimeoutRef.current);
    }
    clearConfirmTimeoutRef.current = setTimeout(() => {
      setConfirmClear(false);
      clearConfirmTimeoutRef.current = null;
    }, 3000);
  }, [confirmClear, invalidateTaskSummaries, invalidateTasks]);

  // ── Export ──

  const enterExportMode = useCallback(() => {
    setExportMode(true);
    setDeleteMode(false);
    setSelectedIds(new Set());
  }, []);

  const exitExportMode = useCallback(() => {
    setExportMode(false);
    setSelectedIds(new Set());
  }, []);

  const enterDeleteMode = useCallback(() => {
    setDeleteMode(true);
    setExportMode(false);
    setSelectedIds(new Set());
  }, []);

  const exitDeleteMode = useCallback(() => {
    setDeleteMode(false);
    setSelectedIds(new Set());
  }, []);

  const exitSelectionMode = useCallback(() => {
    setExportMode(false);
    setDeleteMode(false);
    setSelectedIds(new Set());
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(visibleHistory.map((t) => t.id)));
  }, [visibleHistory]);

  const handleFilterChange = useCallback((filter: HistoryFilterId) => {
    setActiveFilter(filter);
    setSelectedIds(new Set());
  }, []);

  const handleExportSelected = useCallback(async () => {
    const selected = history.filter((t) => selectedIdsRef.current.has(t.id));
    if (selected.length === 0) return;
    try {
      const fullTasks = await Promise.all(selected.map(async (task) => {
        const full = await getTask(task.id);
        if (!full) throw new Error(`Task ${task.id} is no longer available`);
        return full;
      }));
      await exportTasksAsZip(fullTasks, setExportProgress);
    } catch (err) {
      console.error("Export failed:", err);
      alert("导出失败，请查看控制台日志");
    } finally {
      setExportProgress(null);
    }
    exitExportMode();
  }, [exitExportMode, history]);

  const handleExportAll = useCallback(async () => {
    if (history.length === 0) return;
    try {
      const allSummaries: TaskListItem[] = [];
      let page = 1;
      let hasMorePages = true;
      while (hasMorePages) {
        const result = await getComicSummaries(page, 100);
        allSummaries.push(...result.items);
        hasMorePages = result.hasMore;
        page += 1;
      }
      const fullTasks = await Promise.all(allSummaries.map(async (task) => {
        const full = await getTask(task.id);
        if (!full) throw new Error(`Task ${task.id} is no longer available`);
        return full;
      }));
      await exportTasksAsZip(fullTasks, setExportProgress);
    } catch (err) {
      console.error("Export failed:", err);
      alert("导出失败，请查看控制台日志");
    } finally {
      setExportProgress(null);
    }
  }, [history]);

  const handleDeleteSelected = useCallback(async () => {
    // 使用 ref 来获取最新的 selectedIds
    const idsToDelete = Array.from(selectedIdsRef.current);
    const selected = history.filter((t) => selectedIdsRef.current.has(t.id));

    if (selected.length === 0) return;

    if (!confirm(`确定删除选中的 ${selected.length} 个漫画？此操作不可恢复。`)) {
      return;
    }

    try {
      setActionError(null);
      await deleteComicsByIds(idsToDelete);
      invalidateTasks();
      invalidateTaskSummaries();
      // 先更新本地状态
      setHistory(prev => prev.filter(t => !idsToDelete.includes(t.id)));
      // 再退出删除模式
      exitDeleteMode();
      // 异步刷新确保与服务端同步
      setTimeout(() => loadHistory(1), 0);
    } catch (err) {
      console.error("Delete failed:", err);
      setActionError("删除失败，选中的任务仍保留。请稍后重试。");
    }
  }, [exitDeleteMode, history, invalidateTaskSummaries, invalidateTasks, loadHistory]);

  // ── Import ──

  const handleImport = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setExportProgress({ phase: "collecting", current: 0, total: 0 });
      const result = await importDataFromFile(file, setExportProgress);

      if (result.type !== "tasks") {
        alert("该文件包含的是角色库数据，请在「角色库」页面导入");
        return;
      }

      const arr = result.items as GenerateTask[];
      let count = 0;
      for (const task of arr) {
        if (!task.id) continue;
        // 确保日期字段存在
        if (!task.createdAt) task.createdAt = new Date();
        if (!task.updatedAt) task.updatedAt = new Date();
        await saveTask(task);
        count++;
      }
      if (count > 0) await loadHistory(1);
      alert(`成功导入 ${count} 个漫画任务` + (result.imageCount > 0 ? `（含 ${result.imageCount} 张图片）` : ""));
    } catch (err) {
      console.error("Import failed:", err);
      alert("导入失败：文件格式不正确");
    } finally {
      setExportProgress(null);
    }
    e.target.value = "";
  }, [loadHistory]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {actionError && (
        <div role="alert" className="rounded-lg border border-error/30 bg-error/5 px-4 py-3 text-sm text-error flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button type="button" className="underline" onClick={() => setActionError(null)}>关闭</button>
        </div>
      )}
      {/* 头部 */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="w-4 h-4" />
            返回
          </Link>
          {/* Tab 切换: 历史 / 回收站 */}
          <div className="flex gap-1 p-1 rounded-lg bg-muted/50">
            <button
              onClick={() => setActiveTab("history")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                activeTab === "history"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              历史记录
            </button>
            <button
              onClick={() => setActiveTab("trash")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-1.5 ${
                activeTab === "trash"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              回收站
            </button>
          </div>
        </div>

        {history.length > 0 && selectionMode ? (
          /* ── Selection toolbar (export or delete) ── */
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              已选 {selectedIds.size} / {visibleHistory.length}
            </span>
            <button
              onClick={selectedIds.size === visibleHistory.length ? () => setSelectedIds(new Set()) : selectAll}
              className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors"
            >
              {selectedIds.size === visibleHistory.length ? "取消全选" : "全选"}
            </button>
            {exportMode ? (
              <>
                <button
                  onClick={handleExportSelected}
                  disabled={selectedIds.size === 0}
                  className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  导出 {selectedIds.size} 个
                </button>
                <button
                  onClick={exitExportMode}
                  className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors"
                >
                  取消
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={handleDeleteSelected}
                  disabled={selectedIds.size === 0}
                  className="px-4 py-2 text-sm rounded-lg bg-error text-white hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  删除 {selectedIds.size} 个
                </button>
                <button
                  onClick={exitDeleteMode}
                  className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors"
                >
                  取消
                </button>
              </>
            )}
          </div>
        ) : history.length > 0 ? (
          /* ── Normal toolbar ── */
          <div className="flex items-center gap-2">
            {/* 选择导出 */}
            <button
              onClick={enterExportMode}
              className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors flex items-center gap-1.5"
              title="选择并导出"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">导出</span>
            </button>
            {/* 选择删除 */}
            <button
              onClick={enterDeleteMode}
              className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors flex items-center gap-1.5"
              title="选择并删除"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">批量删除</span>
            </button>
            {/* 全部导出 */}
            <button
              onClick={handleExportAll}
              className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors"
              title="一键导出所有漫画（含图片）"
            >
              <span className="hidden sm:inline">全部导出</span>
              <span className="sm:hidden text-xs">全部</span>
            </button>
            {/* 导入 */}
            <input ref={importFileRef} type="file" accept=".json,.zip" onChange={handleImport} className="hidden" />
            <button
              onClick={() => importFileRef.current?.click()}
              className="px-3 py-2 text-sm rounded-lg border hover:bg-accent transition-colors flex items-center gap-1.5"
              title="导入漫画数据（支持 ZIP 和 JSON）"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">导入</span>
            </button>
            {/* 清空 */}
            <button
              onClick={handleClearAll}
              className={`px-4 py-2 text-sm rounded-lg transition-colors ${
                confirmClear
                  ? "bg-error text-white hover:bg-error/90"
                  : "border hover:bg-accent"
              }`}
            >
              {confirmClear ? "确认清空？" : "清空全部"}
            </button>
          </div>
        ) : null}
      </div>

      {/* ── 回收站 Tab ── */}
      {activeTab === "trash" && (
        <TrashPanel onChanged={() => loadHistory(1)} />
      )}

      {/* ── 历史记录 Tab ── */}
      {activeTab === "history" && (
      <>
      {history.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <span className="px-2.5 py-1 text-xs rounded-full bg-muted text-muted-foreground">
            总任务 {historyOverview.total}
          </span>
          <span className="px-2.5 py-1 text-xs rounded-full bg-success/10 text-success">
            已完成 {historyOverview.completed}
          </span>
          {historyOverview.imageQueueRunning > 0 && (
            <span className="px-2.5 py-1 text-xs rounded-full bg-warning text-white">
              图片队列中 {historyOverview.imageQueueRunning}
            </span>
          )}
          {historyOverview.imageQueuePaused > 0 && (
            <span className="px-2.5 py-1 text-xs rounded-full bg-secondary text-secondary-foreground">
              队列已暂停 {historyOverview.imageQueuePaused}
            </span>
          )}
          {historyOverview.comfyuiRemotePending > 0 && (
            <span className="px-2.5 py-1 text-xs rounded-full bg-primary/10 text-primary">
              ComfyUI 回收 {historyOverview.comfyuiRemotePending}
            </span>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {[
            { id: "all" as const, label: "全部", count: historyOverview.total },
            { id: "image_queue_running" as const, label: "图片队列中", count: historyOverview.imageQueueRunning },
            { id: "image_queue_paused" as const, label: "队列已暂停", count: historyOverview.imageQueuePaused },
            { id: "comfyui_remote_pending" as const, label: "ComfyUI 回收中", count: historyOverview.comfyuiRemotePending },
          ].filter((item) => item.id === "all" || item.count > 0 || activeFilter === item.id).map((item) => {
            const isActive = activeFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleFilterChange(item.id)}
                className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${
                  isActive
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background hover:bg-accent"
                }`}
              >
                {item.label} {item.count}
              </button>
            );
          })}
        </div>
      )}

      {/* 空状态 */}
      {history.length === 0 && (
        <div className="text-center py-16 space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-muted flex items-center justify-center">
            <Clock className="w-8 h-8 text-muted-foreground" />
          </div>
          <p className="text-muted-foreground">暂无历史记录</p>
          <div className="flex items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-block px-6 py-2 rounded-lg bg-primary text-primary-foreground"
            >
              生成第一个漫画
            </Link>
            {/* 空状态也允许导入 */}
            <input ref={importFileRef} type="file" accept=".json,.zip" onChange={handleImport} className="hidden" />
            <button
              onClick={() => importFileRef.current?.click()}
              className="px-4 py-2 text-sm rounded-lg border hover:bg-accent transition-colors flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              导入
            </button>
          </div>
        </div>
      )}

      {/* 历史卡片网格 */}
      {history.length > 0 && visibleHistory.length === 0 && (
        <div className="rounded-xl border bg-card p-8 text-center space-y-3">
          <p className="text-sm text-muted-foreground">当前筛选下暂无任务</p>
          <button
            type="button"
            onClick={() => handleFilterChange("all")}
            className="px-4 py-2 text-sm rounded-lg border hover:bg-accent transition-colors"
          >
            查看全部
          </button>
        </div>
      )}

      {visibleHistory.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visibleHistory.map((item) => (
            <HistoryCard
              key={item.id}
              item={item}
              activeFilter={activeFilter}
              exportMode={exportMode}
              deleteMode={deleteMode}
              isSelected={selectedIds.has(item.id)}
              onToggleSelect={toggleSelect}
              onRemove={handleRemove}
            />
          ))}
        </div>
      )}

      {/* 加载更多 */}
      {hasMore && history.length > 0 && (
        <div className="flex justify-center pt-2">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="px-6 py-2 text-sm rounded-lg border hover:bg-accent transition-colors disabled:opacity-50"
          >
            {loadingMore ? "加载中..." : "加载更多"}
          </button>
        </div>
      )}

      {/* 存储用量 */}
      <div className="flex justify-center pt-4">
        <StorageIndicator />
      </div>
      </>
      )}

      {/* Export/Import progress overlay */}
      {exportProgress && exportProgress.phase !== "done" && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
          <div className="bg-card rounded-xl p-6 shadow-lg max-w-sm w-full mx-4 space-y-3">
            <div className="flex items-center gap-3">
              <Spinner size="sm" />
              <span className="text-sm font-medium">
                {exportProgress.phase === "collecting" && "正在收集图片引用..."}
                {exportProgress.phase === "fetching" && `正在处理图片 ${exportProgress.current}/${exportProgress.total}...`}
                {exportProgress.phase === "packing" && "正在打包 ZIP..."}
              </span>
            </div>
            {exportProgress.phase === "fetching" && exportProgress.total > 0 && (
              <div className="w-full bg-muted rounded-full h-2">
                <div
                  className="bg-primary h-2 rounded-full transition-all"
                  style={{ width: `${Math.round((exportProgress.current / exportProgress.total) * 100)}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

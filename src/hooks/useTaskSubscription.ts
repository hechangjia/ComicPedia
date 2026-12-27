import { useEffect, useState, useRef } from "react";
import { GenerateTask } from "@/lib/types";
import { getTask } from "@/lib/client/db";
import { recoverZombieTask } from "@/lib/client/generator";
import { getTaskStateAuthority, shouldAttemptZombieRecovery, shouldPollTaskFromServer } from "@/lib/taskStateAuthority";
import { reconcileTaskLifecycle, shouldAttemptOffPageReconcile } from "@/hooks/useTaskPageLifecycle";
import { useTaskStore } from "@/stores/taskStore";

/** Terminal states that no longer need polling */
const TERMINAL_STATUSES = new Set<GenerateTask["status"]>(["completed", "failed"]);

export function isRecoverableLocalStatus(status: GenerateTask["status"]): boolean {
  return shouldAttemptZombieRecovery({ status });
}

export function isServerPollingStatus(status: GenerateTask["status"]): boolean {
  return getTaskStateAuthority(status) === "server_durable";
}

export function shouldAcceptPolledTask(current: GenerateTask | null | undefined, next: GenerateTask): boolean {
  if (!current) return true;
  return new Date(next.updatedAt).getTime() >= new Date(current.updatedAt).getTime();
}

export function shouldContinuePollingAfterRead(task: GenerateTask | null | undefined): boolean {
  if (!task) {
    return true;
  }
  if (shouldPollTaskFromServer(task)) {
    return true;
  }
  return task.status === "failed" && !!task.script;
}

/**
 * Subscribe to task state changes.
 * Uses Zustand store selector for real-time updates + adaptive polling fallback.
 * Polling automatically stops when task reaches a terminal state.
 */
export function useTaskSubscription(taskId: string) {
  // Zustand selector: generator pushes changes via notifyListeners → store.updateTask
  const storeTask = useTaskStore((state) => state.tasks[taskId]);
  const [task, setTask] = useState<GenerateTask | null>(null);
  const [error, setError] = useState("");
  const taskRef = useRef(task);

  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  // Sync Zustand store changes to local state
  useEffect(() => {
    if (!storeTask) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setTask(storeTask);
    });

    return () => {
      cancelled = true;
    };
  }, [storeTask]);

  // Initial load: recover zombie state → hydrate from DB to store
  useEffect(() => {
    if (!taskId) return;

    let cancelled = false;

    async function hydrateTask() {
      try {
        let loadedTask = await useTaskStore.getState().loadTask(taskId);
        if (!loadedTask) {
          if (!cancelled) {
            setError("Task not found");
          }
          return;
        }

        if (shouldAttemptOffPageReconcile(loadedTask)) {
          const reconciledTask = await reconcileTaskLifecycle(taskId).catch(() => undefined);
          if (cancelled) return;
          if (reconciledTask) {
            useTaskStore.getState().updateTask(reconciledTask);
            loadedTask = reconciledTask;
          }
        }

        if (isRecoverableLocalStatus(loadedTask.status)) {
          await recoverZombieTask(taskId);
          loadedTask = await getTask(taskId) ?? loadedTask;
          useTaskStore.getState().updateTask(loadedTask);
        }

        if (!cancelled) {
          setTask(loadedTask);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Task load failed");
        }
      }
    }

    void hydrateTask();

    return () => {
      cancelled = true;
    };
  }, [taskId]);

  // Adaptive polling fallback (refreshes store via loadTask; store changes auto-trigger selector)
  // Stops automatically when task reaches a terminal state.
  useEffect(() => {
    if (!taskId) return;

    let pollTimer: ReturnType<typeof setTimeout>;
    let stopped = false;

    function schedulePoll() {
      if (stopped) return;

      const current = taskRef.current;

      // Stop polling for terminal states — no further changes expected
      if (current && TERMINAL_STATUSES.has(current.status)) {
        // For failed tasks that still have a script, keep polling
        // (user might retry individual panels)
        if (current.status === "failed" && !current.script) return;
        if (current.status === "completed") return;
      }

      pollTimer = setTimeout(async () => {
        if (stopped) return;

        // Skip server polling during active generation — real-time updates
        // come via notifyListeners → Zustand store. Polling the server would
        // return stale pre-generation data and cause UI flickering.
        const currentSnapshot = useTaskStore.getState().tasks[taskId] ?? taskRef.current;
        const currentStatus = currentSnapshot?.status;
        if (currentStatus && getTaskStateAuthority(currentStatus) === "client_local") {
          schedulePoll();
          return;
        }

        let t: GenerateTask | undefined;
        try {
          t = await getTask(taskId);
        } catch {
          // A transient API or IndexedDB failure must not kill the subscription.
          schedulePoll();
          return;
        }
        // A state transition or unmount invalidates this polling run.
        if (stopped) return;
        if (!t) {
          schedulePoll();
          return;
        }

        // Never let a stale IndexedDB read roll back a newer action/event snapshot.
        const latestSnapshot = useTaskStore.getState().tasks[taskId] ?? taskRef.current;
        if (shouldAcceptPolledTask(latestSnapshot, t)) {
          useTaskStore.getState().updateTask(t);
          // The local ref may lag the selector microtask. Keep scheduling decisions current.
          taskRef.current = t;
          if (!shouldContinuePollingAfterRead(t)) return;
        }

        // A rejected stale snapshot must not stop polling based on its terminal status.
        schedulePoll();
      }, getPollingInterval(current));
    }

    schedulePoll();

    return () => {
      stopped = true;
      clearTimeout(pollTimer);
    };
    // Re-arm after completed -> deep_review_running (or an image retry).
    // Snapshot-only updates do not restart the timer.
  }, [taskId, task?.status]);

  return { task, setTask, error };
}

/** Return polling interval (ms) based on task status */
export function getPollingInterval(task: GenerateTask | null): number {
  if (!task) return 2000;
  if (isServerPollingStatus(task.status)) {
    return 2000;
  }
  switch (task.status) {
    case "created":
    case "scripting":
    case "generating":
    case "pending":
      return 2000;
    case "completed":
    case "failed":
      return 8000;
    default:
      return 5000;
  }
}

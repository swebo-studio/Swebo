/**
 * Tells the notepad (components/AdminTasks) that an action may have added a
 * note, so its badge updates without waiting for the next poll. Browser only.
 */
export const ADMIN_TASKS_EVENT = "admin-tasks-changed";

export function notifyTasksChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ADMIN_TASKS_EVENT));
}

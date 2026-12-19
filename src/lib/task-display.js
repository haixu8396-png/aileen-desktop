/** Keep task details out of the idle task card unless a task has meaningful state. */
export function shouldShowTaskWorkspace(workspace, taskState) {
  return Boolean(workspace && taskState && (taskState.running || taskState.finished));
}

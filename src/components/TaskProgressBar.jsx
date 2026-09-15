import React, { useState } from 'react';
import './TaskProgressBar.css';

const ACTIVE_STATUSES = new Set(['running', 'pending', 'queued']);

const TaskProgressBar = ({ tasks, onStopTask }) => {
  const [stopping, setStopping] = useState(false);
  const runningTasks = (tasks || []).filter((task) =>
    ACTIVE_STATUSES.has(task.status),
  );
  const currentTask =
    runningTasks.length > 0
      ? runningTasks.reduce((best, t) =>
          (t.progress ?? 0) >= (best.progress ?? 0) ? t : best,
        runningTasks[0])
      : null;

  if (!currentTask) {
    return null;
  }

  const indeterminate = Boolean(currentTask.progressIndeterminate);
  const hasPercent =
    !indeterminate &&
    currentTask.progress != null &&
    Number(currentTask.progress) > 0;
  const progress = hasPercent
    ? Math.max(0, Math.min(100, Number(currentTask.progress)))
    : 0;
  const fillWidth = hasPercent ? Math.max(progress, 4) : 100;
  const taskName = currentTask.name || currentTask.type || 'AI task';
  const statusMessage = currentTask.statusMessage || currentTask.status || 'running';
  const percentLabel = hasPercent
    ? `${Math.round(progress)}%`
    : indeterminate
      ? 'Working…'
      : 'Starting…';
  const canStop = typeof onStopTask === 'function';

  const handleStop = async () => {
    if (!canStop || stopping) return;
    setStopping(true);
    try {
      await onStopTask(currentTask);
    } finally {
      setStopping(false);
    }
  };

  return (
    <div className="task-progress-bar">
      <div className="progress-container">
        <div className="progress-info">
          <span className="task-name" title={taskName}>
            {taskName}
            {statusMessage && statusMessage !== 'running' ? (
              <span className="task-status-message"> — {statusMessage}</span>
            ) : null}
          </span>
          <div className="progress-info-actions">
            <span className="progress-percentage">{percentLabel}</span>
            {canStop ? (
              <button
                type="button"
                className="task-progress-stop"
                onClick={() => void handleStop()}
                disabled={stopping}
                title="Stop this job where it is — do not proceed further"
                data-testid="task-progress-stop-btn"
              >
                {stopping ? '…' : 'Stop'}
              </button>
            ) : null}
          </div>
        </div>
        <div
          className={`progress-track${indeterminate || !hasPercent ? ' progress-track-indeterminate' : ''}`}
        >
          <div
            className={`progress-fill${indeterminate || !hasPercent ? ' progress-fill-indeterminate' : ''}`}
            style={hasPercent ? { width: `${fillWidth}%` } : undefined}
          />
        </div>
      </div>
    </div>
  );
};

export default TaskProgressBar;

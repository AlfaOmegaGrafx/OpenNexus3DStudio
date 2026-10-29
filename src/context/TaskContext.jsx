import React, { createContext, useContext, useRef, useEffect, useState, useCallback } from 'react';
import { TaskManager, ensureAbsoluteUrl } from '../library/taskManager';
import { sortTasksForDisplay } from '../library/taskPersistence.js';

const TaskContext = createContext();

export const useTask = () => {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error('useTask must be used within a TaskProvider');
  }
  return context;
};

export const TaskProvider = ({ children }) => {
  const taskManagerRef = useRef(null);
  const wasConnectedRef = useRef(false);
  const [isConnected, setIsConnected] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Initialize task manager (wrap in try/catch so app always loads even if API code fails)
  useEffect(() => {
    if (taskManagerRef.current) return;
    try {
      taskManagerRef.current = new TaskManager();
    } catch (err) {
      console.warn('TaskContext: TaskManager init failed (app will work without API):', err?.message || err);
      return;
    }

    const manager = taskManagerRef.current;
    try {
      setTasks(sortTasksForDisplay(manager.getAllTasks()));

      const hydrateFromManager = () => {
        setTasks(sortTasksForDisplay(manager.getAllTasks()));
      };

      const syncFromApi = () =>
        manager
          .syncTasksWithApiHistory()
          .then(() => manager.resumeInterruptedJobs())
          .then(() => {
            hydrateFromManager();
          });

      manager.on('tasksSynced', hydrateFromManager);
      manager.on('tasksPruned', hydrateFromManager);
      manager.on('taskRemoved', hydrateFromManager);

      manager.on('connectionStatusChanged', (data) => {
        const becameConnected = data.connected && !wasConnectedRef.current;
        wasConnectedRef.current = Boolean(data.connected);
        setIsConnected(data.connected);
        if (becameConnected) {
          syncFromApi().catch((error) => {
            console.warn(
              'TaskContext: Failed to sync tasks from API history:',
              error?.message || error,
            );
          });
        }
      });

      manager.on('tasksRestored', () => {
        hydrateFromManager();
        if (manager.isConnected) {
          syncFromApi().catch((error) => {
            console.warn(
              'TaskContext: Failed to sync restored tasks with API:',
              error?.message || error,
            );
          });
        }
      });

      manager.checkConnection().then((connected) => {
        wasConnectedRef.current = Boolean(connected);
        setIsConnected(connected);
        if (connected) {
          syncFromApi().catch((error) => {
            console.warn(
              'TaskContext: Failed to sync tasks after connect:',
              error?.message || error,
            );
          });
        }
      }).catch(() => {
        setIsConnected(false);
      });

      const onLabContinuitySync = () => {
        syncFromApi().catch((error) => {
          console.warn(
            'TaskContext: lab-continuity syncTasks failed:',
            error?.message || error,
          );
        });
      };
      window.addEventListener('opennexus.labContinuity.syncTasks', onLabContinuitySync);
      manager._labContinuitySyncHandler = onLabContinuitySync;

      manager.on('taskCreated', (data) => {
        setTasks((prev) => sortTasksForDisplay([...prev, data.task]));
      });

      manager.on('taskStarted', (data) => {
        setTasks(prev => prev.map(task =>
          task.id === data.task.id ? data.task : task
        ));
      });

      manager.on('taskUpdated', (data) => {
        setTasks(prev => prev.map(task =>
          task.id === data.task.id ? { ...data.task } : task
        ));
      });

      manager.on('taskProgress', (data) => {
        if (
          data?.progress == null &&
          data?.indeterminate == null &&
          !data?.status
        ) {
          return;
        }
        setTasks(prev =>
          prev.map(task => {
            if (data.taskId && task.id !== data.taskId) return task;
            if (!data.taskId && task.status !== 'running' && task.status !== 'pending') {
              return task;
            }
            if (!data.taskId) {
              const firstRunning = prev.find(
                (t) => t.status === 'running' || t.status === 'pending',
              );
              if (firstRunning && task.id !== firstRunning.id) return task;
            }
            return {
              ...task,
              ...(data.task || {}),
              progress:
                data.progress !== undefined ? data.progress : task.progress,
              progressIndeterminate:
                data.indeterminate !== undefined
                  ? data.indeterminate
                  : task.progressIndeterminate,
              statusMessage: data.status ?? task.statusMessage,
              status: 'running',
            };
          }),
        );
      });

      manager.on('taskCompleted', (data) => {
        setTasks(prev => prev.map(task =>
          task.id === data.task.id ? data.task : task
        ));
      });

      manager.on('taskFailed', (data) => {
        setTasks(prev => prev.map(task =>
          task.id === data.task.id ? data.task : task
        ));
      });

      manager.on('taskRemoved', (data) => {
        setTasks(prev => prev.filter(task => task.id !== data.task.id));
      });

      manager.on('tasksCleared', () => {
        setTasks(prev => prev.filter(task => task.status !== 'completed'));
      });

      manager.on('allTasksCleared', () => {
        setTasks([]);
      });
    } catch (err) {
      console.warn('TaskContext: API setup failed (app works without API):', err?.message || err);
    }
  }, []);

  const getApiEndpoint = useCallback(() => {
    return taskManagerRef.current?.getApiEndpoint?.() || ensureAbsoluteUrl(import.meta.env.VITE_API_ENDPOINT ?? '');
  }, []);

  // Periodic connection check with exponential backoff
  useEffect(() => {
    let isChecking = false;
    let consecutiveFailures = 0;
    let timeoutId = null;
    const initialInterval = 10000; // Start with 10 seconds
    const maxBackoff = 60000; // Max 60 seconds between checks when disconnected

    const getNextInterval = () => {
      if (consecutiveFailures === 0) {
        return initialInterval;
      }
      // Exponential backoff: 10s, 20s, 40s, 60s (max)
      return Math.min(initialInterval * Math.pow(2, consecutiveFailures - 1), maxBackoff);
    };

    const performCheck = async () => {
      if (isChecking || !taskManagerRef.current) return;
      
      isChecking = true;
      try {
        const connected = await taskManagerRef.current.checkConnection();
        setIsConnected(Boolean(connected));

        if (connected) {
          consecutiveFailures = 0;
        } else {
          consecutiveFailures++;
        }
      } catch (error) {
        consecutiveFailures++;
      } finally {
        isChecking = false;
        
        // Schedule next check with updated interval
        const nextInterval = getNextInterval();
        timeoutId = setTimeout(() => {
          performCheck();
        }, nextInterval);
      }
    };

    // Initial check
    performCheck();

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  // Check API connection with debouncing
  const checkConnection = useCallback(async () => {
    if (taskManagerRef.current) {
      const result = await taskManagerRef.current.checkConnection();
      return result;
    }
    return false;
  }, []);

  const forceConnectionCheck = useCallback(async () => {
    if (taskManagerRef.current) {
      try {
        const result = await taskManagerRef.current.checkConnection();
        setIsConnected(result);
        return result;
      } catch (error) {
        setIsConnected(false);
        return false;
      }
    }
    return false;
  }, []);

  // Set API endpoint
  const setApiEndpoint = useCallback((endpoint) => {
    if (taskManagerRef.current) {
      taskManagerRef.current.setApiEndpoint(endpoint);
    }
  }, []);

  const createTask = (taskData) => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.createTask(taskData);
    }
    return null;
  };

  // Start task
  const startTask = async (taskId, modelData = null) => {
    if (taskManagerRef.current) {
      try {
        setIsLoading(true);
        
        // Update task status to running
        setTasks(prev => prev.map(task => 
          task.id === taskId ? { ...task, status: 'running', progress: 0 } : task
        ));
        
        const apiResult = await taskManagerRef.current.startTask(taskId, modelData);
        const latest = taskManagerRef.current.getTask(taskId);
        if (latest) {
          setTasks(prev => prev.map(task => (task.id === taskId ? { ...latest } : task)));
        }
        return apiResult;
      } catch (error) {
        // Update task status to failed
        setTasks(prev => prev.map(task => 
          task.id === taskId ? { ...task, status: 'failed', error: error.message } : task
        ));
        throw error;
      } finally {
        setIsLoading(false);
      }
    }
  };

  const createAndStartTask = async (taskData, modelData = null) => {
    const task = createTask(taskData);
    if (task) {
      setTasks((prev) =>
        prev.some((t) => t.id === task.id) ? prev : [...prev, task],
      );
      return await startTask(task.id, modelData);
    }
    return null;
  };

  // Get task by ID
  const getTask = (taskId) => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.getTask(taskId);
    }
  };

  // Get all tasks
  const getAllTasks = () => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.getAllTasks();
    }
    return [];
  };

  // Get tasks by status
  const getTasksByStatus = (status) => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.getTasksByStatus(status);
    }
    return [];
  };

  // Get tasks by type
  const getTasksByType = (type) => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.getTasksByType(type);
    }
    return [];
  };

  // Remove task locally only (legacy)
  const removeTask = (taskId) => {
    if (taskManagerRef.current) {
      taskManagerRef.current.removeTask(taskId);
      setTasks((prev) => prev.filter((task) => task.id !== taskId));
    }
  };

  const deleteTask = async (taskId) => {
    if (!taskManagerRef.current) return null;
    try {
      setIsLoading(true);
      const result = await taskManagerRef.current.deleteTask(taskId);
      setTasks((prev) => prev.filter((task) => task.id !== taskId));
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const cancelTask = async (taskId) => {
    if (!taskManagerRef.current) return null;
    const result = await taskManagerRef.current.cancelTask(taskId);
    const latest = taskManagerRef.current.getTask(taskId);
    if (latest) {
      setTasks((prev) => prev.map((task) => (task.id === taskId ? { ...latest } : task)));
    }
    return result;
  };

  const cancelActiveTasks = async () => {
    if (!taskManagerRef.current) return { cancelled: 0, jobIds: [] };
    const result = await taskManagerRef.current.cancelActiveTasks();
    const latest = sortTasksForDisplay(taskManagerRef.current.getAllTasks());
    setTasks(latest);
    return result;
  };

  const syncTasksFromApi = async () => {
    if (!taskManagerRef.current) return [];
    if (!taskManagerRef.current.isConnected) {
      const connected = await taskManagerRef.current.checkConnection();
      setIsConnected(connected);
      if (!connected) {
        throw new Error('Not connected to DGX API');
      }
    }
    setIsLoading(true);
    try {
      await taskManagerRef.current.syncTasksWithApiHistory();
      await taskManagerRef.current.resumeInterruptedJobs();
      const latest = sortTasksForDisplay(taskManagerRef.current.getAllTasks());
      setTasks(latest);
      return latest;
    } finally {
      setIsLoading(false);
    }
  };

  const adoptJobHandoff = async (jobId, opts = {}) => {
    if (!taskManagerRef.current) {
      throw new Error('Task manager not initialized');
    }
    if (!taskManagerRef.current.isConnected) {
      const connected = await taskManagerRef.current.checkConnection();
      setIsConnected(connected);
      if (!connected) {
        throw new Error('Not connected to DGX API');
      }
    }
    setIsLoading(true);
    try {
      const task = await taskManagerRef.current.adoptJobFromHandoff(jobId, opts);
      setTasks(sortTasksForDisplay(taskManagerRef.current.getAllTasks()));
      return task;
    } finally {
      setIsLoading(false);
    }
  };

  const clearCompletedTasks = () => {
    if (taskManagerRef.current) {
      taskManagerRef.current.clearCompletedTasks();
      setTasks(prev => prev.filter(task => task.status !== 'completed'));
    }
  };

  // Clear all tasks
  const clearAllTasks = () => {
    if (taskManagerRef.current) {
      taskManagerRef.current.clearAllTasks();
    }
  };

  // Get task statistics
  const getTaskStats = () => {
    if (taskManagerRef.current) {
      return taskManagerRef.current.getTaskStats();
    }
    return { total: 0, pending: 0, running: 0, completed: 0, failed: 0 };
  };

  // Cleanup
  useEffect(() => {
    return () => {
      if (taskManagerRef.current) {
        if (taskManagerRef.current._labContinuitySyncHandler) {
          window.removeEventListener(
            'opennexus.labContinuity.syncTasks',
            taskManagerRef.current._labContinuitySyncHandler,
          );
        }
        // Remove all event listeners
        taskManagerRef.current.off('connectionStatusChanged');
        taskManagerRef.current.off('tasksRestored');
        taskManagerRef.current.off('tasksSynced');
        taskManagerRef.current.off('taskCreated');
        taskManagerRef.current.off('taskStarted');
        taskManagerRef.current.off('taskUpdated');
        taskManagerRef.current.off('taskProgress');
        taskManagerRef.current.off('taskCompleted');
        taskManagerRef.current.off('taskFailed');
        taskManagerRef.current.off('taskRemoved');
        taskManagerRef.current.off('tasksCleared');
        taskManagerRef.current.off('allTasksCleared');
        
        taskManagerRef.current.dispose();
      }
    };
  }, []);

  const value = {
    // State
    isConnected,
    tasks,
    isLoading,
    
    // Actions
    checkConnection,
    forceConnectionCheck,
    setApiEndpoint,
    getApiEndpoint,
    createTask,
    startTask,
    createAndStartTask,
    getTask,
    getAllTasks,
    getTasksByStatus,
    getTasksByType,
    removeTask,
    deleteTask,
    cancelTask,
    cancelActiveTasks,
    syncTasksFromApi,
    adoptJobHandoff,
    clearCompletedTasks,
    clearAllTasks,
    getTaskStats,
    
    // Manager reference
    taskManager: taskManagerRef.current
  };

  return (
    <TaskContext.Provider value={value}>
      {children}
    </TaskContext.Provider>
  );
};

import { afterEach, describe, expect, it } from 'vitest'
import { TaskManager } from '../library/taskManager.js'
import { writeTaskStorageSnapshot } from '../library/taskPersistence.js'

describe('applyExternalTaskSnapshot', () => {
  let taskManager

  afterEach(() => {
    taskManager?.dispose()
    localStorage.clear()
  })

  it('clears a running OpenNexus row when the other window saved the job completed', () => {
    taskManager = new TaskManager('http://127.0.0.1:7842')
    const now = new Date().toISOString()
    taskManager.tasks.set('local-image', {
      id: 'local-image',
      status: 'running',
      job_id: 'a8f63906-75f8-45de-8a0f-866d5e463d63',
      progress: 40,
      createdAt: now,
      updatedAt: now,
    })
    writeTaskStorageSnapshot(
      [
        {
          id: 'studio-image',
          status: 'completed',
          job_id: 'a8f63906-75f8-45de-8a0f-866d5e463d63',
          progress: 100,
          createdAt: now,
          updatedAt: now,
          completedAt: now,
        },
      ],
      taskManager.apiEndpoint,
    )

    expect(taskManager.applyExternalTaskSnapshot()).toBe(true)
    expect(taskManager.getTask('local-image').status).toBe('completed')
  })
})

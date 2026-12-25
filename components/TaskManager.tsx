"use client";

import { FormEvent, useEffect, useState } from "react";

type TaskStatus = "todo" | "doing" | "done";

type Task = {
  id: number;
  tenant_id: number;
  title: string;
  status: TaskStatus;
  created_at: string;
};

async function readErrorMessage(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
    ) {
      return data.error;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export default function TaskManager() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function fetchTasks() {
    const response = await fetch("/api/tasks");
    if (!response.ok) {
      throw new Error(await readErrorMessage(response, "Failed to load tasks"));
    }

    const data = (await response.json()) as { tasks: Task[] };
    setTasks(data.tasks);
  }

  useEffect(() => {
    let active = true;

    async function loadInitialTasks() {
      try {
        const response = await fetch("/api/tasks");
        if (!response.ok) {
          throw new Error(
            await readErrorMessage(response, "Failed to load tasks")
          );
        }

        const data = (await response.json()) as { tasks: Task[] };
        if (active) {
          setTasks(data.tasks);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load tasks"
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    loadInitialTasks();

    return () => {
      active = false;
    };
  }, []);

  async function handleCreateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });

      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, "Failed to create task")
        );
      }

      setTitle("");
      await fetchTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleStatusChange(taskId: number, status: TaskStatus) {
    setBusyTaskId(taskId);
    setError(null);

    try {
      const response = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, "Failed to update task")
        );
      }

      const updatedTask = (await response.json()) as Task;
      setTasks((prev) =>
        prev.map((task) => (task.id === taskId ? updatedTask : task))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleDeleteTask(taskId: number) {
    setBusyTaskId(taskId);
    setError(null);

    try {
      const response = await fetch(`/api/tasks/${taskId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, "Failed to delete task")
        );
      }

      setTasks((prev) => prev.filter((task) => task.id !== taskId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task");
    } finally {
      setBusyTaskId(null);
    }
  }

  return (
    <main className="task-page">
      <h1 className="page-title">Tasks</h1>

      <form className="task-form" onSubmit={handleCreateTask}>
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Enter a task title"
          aria-label="Task title"
          maxLength={200}
          disabled={isSubmitting}
          className="task-input"
        />
        <button
          type="submit"
          disabled={isSubmitting}
          className="submit-button"
        >
          {isSubmitting ? "Adding..." : "Add Task"}
        </button>
      </form>

      {error && (
        <p role="alert" className="status-error">
          {error}
        </p>
      )}

      {isLoading ? (
        <p className="status-message">Loading tasks...</p>
      ) : tasks.length === 0 ? (
        !error && <p className="status-message">No tasks yet.</p>
      ) : (
        <ul className="task-list">
          {tasks.map((task) => {
            const isBusy = busyTaskId === task.id;
            return (
              <li key={task.id} className="task-item">
                <span className="task-title">{task.title}</span>
                <div className="task-actions">
                  <select
                    aria-label={`Status for ${task.title}`}
                    value={task.status}
                    disabled={isBusy}
                    onChange={(event) =>
                      handleStatusChange(
                        task.id,
                        event.target.value as TaskStatus
                      )
                    }
                    className="status-select"
                  >
                    <option value="todo">todo</option>
                    <option value="doing">doing</option>
                    <option value="done">done</option>
                  </select>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDeleteTask(task.id)}
                    className="delete-button"
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

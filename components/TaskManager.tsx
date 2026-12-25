"use client";

import { FormEvent, useEffect, useState } from "react";

type TaskStatus = "todo" | "doing" | "done";
type ReportStatus = "queued" | "running" | "done" | "failed";

type Task = {
  id: number;
  tenant_id: number;
  title: string;
  status: TaskStatus;
  created_at: string;
};

type Report = {
  id: number;
  tenant_id: number;
  status: ReportStatus;
  created_at: string;
  updated_at: string;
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
  const [report, setReport] = useState<Report | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!report || (report.status !== "queued" && report.status !== "running")) {
      return;
    }

    let active = true;
    const reportId = report.id;

    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/reports/${reportId}`);
        if (!response.ok) {
          throw new Error(
            await readErrorMessage(response, "Failed to fetch report status")
          );
        }

        const updated = (await response.json()) as Report;
        if (active) {
          setReport(updated);
          setReportError(null);
        }
      } catch (err) {
        if (active) {
          setReportError(
            err instanceof Error ? err.message : "Failed to fetch report status"
          );
        }
      }
    }, 1000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [report]);

  async function handleGenerateReport() {
    if (isGeneratingReport) {
      return;
    }

    setIsGeneratingReport(true);
    setReportError(null);

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(
          await readErrorMessage(response, "Failed to generate report")
        );
      }

      const created = (await response.json()) as Report;
      setReport(created);
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : "Failed to generate report"
      );
    } finally {
      setIsGeneratingReport(false);
    }
  }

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

      <section className="report-section">
        <div className="report-header">
          <h2 className="section-title">Report</h2>
          <button
            type="button"
            disabled={isGeneratingReport}
            onClick={handleGenerateReport}
            className="submit-button"
          >
            {isGeneratingReport ? "Starting..." : "Generate Report"}
          </button>
        </div>

        {reportError && (
          <p role="alert" className="status-error">
            {reportError}
          </p>
        )}

        {report && (
          <div className="report-status">
            <span>Report ID: {report.id}</span>
            <span>Status: {report.status}</span>
          </div>
        )}
      </section>
    </main>
  );
}

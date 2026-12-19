// To-dos you type on Jarvis, per project. Saved in ~/.matthq/todos.json, never in the repos.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Todo } from "../src/data/jarvis";
import { hqHome } from "./paths";

const KEEP_DONE = 20;

export class Todos {
  private readonly file = join(hqHome(), "todos.json");
  private all: Record<string, Todo[]> = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};

  of(path: string): Todo[] {
    return this.all[path] ?? [];
  }

  add(path: string, text: string) {
    const clean = text.trim().replace(/\s+/g, " ").slice(0, 300);
    if (!clean) return;
    this.save(path, [...this.of(path), { id: randomUUID(), text: clean, at: new Date().toISOString(), doneAt: null }]);
  }

  set(path: string, id: string, state: "open" | "done" | "removed") {
    const list = this.of(path);
    if (state === "removed") return this.save(path, list.filter((t) => t.id !== id));
    this.save(path, list.map((t) => (t.id === id ? { ...t, doneAt: state === "done" ? new Date().toISOString() : null } : t)));
  }

  private save(path: string, list: Todo[]) {
    const done = list
      .filter((t) => t.doneAt)
      .sort((a, b) => (b.doneAt as string).localeCompare(a.doneAt as string))
      .slice(0, KEEP_DONE);
    this.all[path] = [...list.filter((t) => !t.doneAt), ...done];
    mkdirSync(hqHome(), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.all, null, 2) + "\n");
    renameSync(tmp, this.file);
  }
}

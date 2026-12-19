import type { JarvisStatus } from "./jarvis";
import type { StackConfig } from "./stack";
import type {
  AccessDecision,
  AccessRequest,
  ActionItem,
  McpState,
  NewMcpServer,
  ActivityEvent,
  AgentMessage,
  AgentPatch,
  AgentStatus,
  Board,
  Environment,
  HqConfig,
  NewAgentInput,
  OfficeSnapshot,
  SbxState,
  RemoveAgentOptions,
  SetupCheckId,
  SetupState,
  WelcomeInput,
  WorkspaceInfo,
  ProjectConfig,
  ProjectCandidate,
  T3Thread,
  T3ThreadDetail,
  ProjectSummary,
  PullRequest,
  SandboxSettings,
  Task,
  WorkflowPatch,
} from "./types";

export type OfficeEvent =
  | { type: "snapshot"; snapshot: OfficeSnapshot }
  | { type: "setup.updated"; setup: SetupState }
  | { type: "sbx.updated"; sbx: SbxState }
  | { type: "workspace.info"; info: WorkspaceInfo }
  | { type: "config.updated"; config: HqConfig }
  | { type: "agent.updated"; agent: AgentStatus }
  | { type: "agent.removed"; agentId: string }
  | { type: "board.updated"; board: Board }
  | { type: "task.updated"; task: Task }
  | { type: "task.removed"; taskId: string }
  | { type: "pr.updated"; pr: PullRequest }
  | { type: "env.updated"; env: Environment }
  | { type: "env.removed"; name: string }
  | { type: "message"; message: AgentMessage }
  | { type: "activity"; event: ActivityEvent }
  | { type: "terminal.output"; agentId: string; data: string }
  | { type: "access.updated"; request: AccessRequest }
  | { type: "mcp.updated"; mcp: McpState }
  | { type: "action.updated"; item: ActionItem }
  | { type: "t3.updated"; threads: T3Thread[] }
  /** Answer to `showT3Thread`; null when T3 Code couldn't show the chat. */
  | { type: "t3.detail"; id: string; detail: T3ThreadDetail | null }
  // HQ-wide, not about one project:
  | { type: "projects"; projects: ProjectSummary[]; candidates: ProjectCandidate[] }
  /** Every project on this machine, in HQ or not. Sent while this browser watches (see watchJarvis). */
  | { type: "jarvis"; status: JarvisStatus }
  /** The project this browser now shows (null: none in HQ yet). Its snapshot follows. */
  | { type: "project.selected"; id: string | null }
  | { type: "project.error"; text: string };

export type SimSpeed = 1 | 2 | 4;

export type ConnectionStatus = "connecting" | "open" | "reconnecting" | "unauthorized";

export interface DataPreset {
  id: string;
  label: string;
}

/** Controls that only exist on the mock source. The UI hides them when absent. */
export interface DevControls {
  presets: DataPreset[];
  loadPreset(id: string): void;
  setSpeed(multiplier: SimSpeed): void;
  /** Demo only: a random agent asks for a blocked domain. */
  simulateAccessRequest(): void;
}

export interface OfficeDataSource {
  connect(onEvent: (e: OfficeEvent) => void, onStatus?: (s: ConnectionStatus) => void): () => void; // returns disconnect

  sendTerminalInput(agentId: string, data: string): void;
  resizeTerminal(agentId: string, cols: number, rows: number): void;
  assignTask(taskId: string, agentId: string): void;
  /** Starts a T3 Code chat for a to-do task. */
  sendTaskToT3(taskId: string): void;
  /** Asks for a T3 Code chat's status; answered with a `t3.detail` event. */
  showT3Thread(id: string): void;
  /** You → an agent, delivered like any Team MCP message. */
  sendMessage(toId: string, text: string): void;

  // agent sessions
  startAgent(id: string): void;
  stopAgent(id: string): void;
  openWorkspace(id: string): void; // opens the agent's folder on the host
  /** Opens a plain shell in the agent's sandbox (or folder); output on terminal id `shell:<id>`. */
  openShell(id: string): void;
  closeShell(id: string): void;
  /** The Terminal panel: your own shell on this machine in `dir` (empty = the repo); terminal id `shell:@host`. */
  openHostShell(dir: string, fresh?: boolean): void;
  closeHostShell(): void;
  /** Makes a port inside the agent's sandbox reachable at localhost:<port> on this machine. */
  forwardPort(agentId: string, port: number): void;
  unforwardPort(agentId: string, port: number): void;
  /** Removes and recreates the agent's sandbox (e.g. to apply new CPU/memory). The folder is kept. */
  recreateSandbox(id: string): void;

  // setup checklist
  recheckSetup(): void;
  /** Runs a check's fix command in a visible terminal (output on terminal id `setup:<checkId>`). */
  runSetupFix(id: SetupCheckId): void;

  addAgent(input: NewAgentInput): void;
  updateAgent(id: string, patch: AgentPatch): void;
  /** Stops the agent and removes it from the team; optionally deletes its sandbox and HQ-made folder. Ignored for the lead. */
  removeAgent(id: string, opts?: RemoveAgentOptions): void;
  /** Asks what removing would delete; answered with a `workspace.info` event. */
  inspectWorkspace(id: string): void;
  updateSandbox(agentId: string, patch: Partial<SandboxSettings>): void;
  /** A service key for one agent's sandbox, or every sandbox (agentId null). The value goes to sbx via stdin; HQ never keeps it. */
  setSecret(agentId: string | null, service: string, value: string): void;
  removeSecret(agentId: string | null, service: string): void;
  /** Machine-wide upstream proxy for sandbox traffic (null clears it). */
  setProxy(url: string | null): void;
  /** Creates the agent's env file if needed and opens it in the default editor. */
  openEnvFile(agentId: string): void;
  /** Closes an action item; HQ tells the agent (done: with your note; dismissed: continue without it). */
  resolveActionItem(id: string, decision: "done" | "dismissed", note?: string): void;

  // MCP servers (Docker Sandboxes' registry)
  refreshMcp(): void;
  addMcp(input: NewMcpServer): void;
  /** Runs `sbx mcp auth <name>` in a visible terminal (id `setup:mcp-auth-<name>`). */
  authMcp(name: string): void;
  /** Unregisters a server from sbx (affects every sandbox on this machine). */
  removeMcp(name: string): void;
  /** Which servers an agent gets. New ones are attached right away if it's running. */
  setAgentMcp(agentId: string, names: string[]): void;
  /** Answers requests an agent's sandbox blocked (sbx's approval queue). "all" with dismiss clears them all. */
  answerApproval(agentId: string, approvalId: string, decision: "allow" | "dismiss"): void;
  /** Re-reads policy rules, keys and proxy from sbx. */
  refreshSbx(): void;
  updateWorkflow(patch: WorkflowPatch): void;
  updateProject(patch: Partial<ProjectConfig>): void;
  createBoard(title: string): void;
  updateBoard(id: string, patch: Partial<Pick<Board, "title" | "status">>): void;

  /** The project's stack (null clears it). */
  updateStack(stack: StackConfig | null): void;
  /** Answers an agent's request_access: allow for that agent, for every agent, or deny. */
  resolveAccess(requestId: string, decision: AccessDecision): void;

  // projects in HQ
  /** Shows another project in this browser. */
  selectProject(id: string): void;
  /** Adds the git repo at `path` to HQ and shows it. */
  addProject(path: string): void;
  /** Takes a project out of HQ. Its repo, folders and sandboxes are kept. Refused while its agents run. */
  removeProject(id: string): void;

  // Jarvis: every project on this machine
  /** Starts or stops `jarvis` events for this browser. HQ only reads the projects while someone watches. */
  watchJarvis(on: boolean): void;
  refreshJarvis(): void;
  addTodo(path: string, text: string): void;
  setTodo(path: string, id: string, state: "open" | "done" | "removed"): void;

  /** Finishes first-run setup: saves the project's team and review tool. */
  completeWelcome(input: WelcomeInput): void;

  dev?: DevControls;
}

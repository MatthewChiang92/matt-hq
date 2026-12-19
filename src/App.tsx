import { useEffect } from "react";
import { OfficeCanvas } from "./office/OfficeCanvas";
import { connectOffice, useOffice } from "./store/office";
import { ui, useUi } from "./store/ui";
import { DebugPanel } from "./ui/DebugPanel";
import { DrawerHost } from "./ui/drawers/Drawer";
import { ActivityFeed } from "./ui/hud/ActivityFeed";
import { ConnectionBanner } from "./ui/hud/ConnectionBanner";
import { SetupChecklist } from "./ui/setup/SetupChecklist";
import { WelcomeModal } from "./ui/setup/WelcomeModal";
import { AddProjectModal } from "./ui/setup/AddProjectModal";
import { JarvisPage } from "./ui/jarvis/JarvisPage";
import { PhoneProject } from "./ui/hud/PhoneProject";
import { useIsPhone } from "./ui/kit";
import { TeamPanel } from "./ui/hud/TeamPanel";
import { Tooltip } from "./ui/hud/Tooltip";
import { TopBar } from "./ui/hud/TopBar";
import { SettingsModal } from "./ui/settings/SettingsModal";
import { T3ChatModal } from "./ui/hud/T3ChatModal";

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // Never steal keys from inputs or the terminal.
      if (el && (el.closest("input, textarea, select, [contenteditable], .xterm") || e.metaKey || e.ctrlKey || e.altKey)) {
        if (e.key === "Escape" && el.closest(".xterm")) el.blur();
        return;
      }
      const { settings, drawer, setupOpen, homeOpen, addProjectOpen, t3Open } = useUi.getState();
      if (e.key === "Escape" && addProjectOpen) return ui.closeAddProject();
      if (homeOpen) {
        if (e.key === "Escape" && useOffice.getState().snap) ui.closeHome();
        return;
      }
      if (e.key === "Escape") {
        if (t3Open) ui.closeT3();
        else if (setupOpen) ui.closeSetup();
        else if (settings) ui.closeSettings();
        else if (drawer) ui.closeDrawer();
        return;
      }
      if (settings || setupOpen || t3Open) return;
      let handled = true;
      if (e.key === "d" || e.key === "D") ui.toggleDebug();
      else if (e.key === "+" || e.key === "=") ui.zoom(1);
      else if (e.key === "-") ui.zoom(-1);
      else if (/^[1-9]$/.test(e.key)) {
        const team = useOffice.getState().snap?.config.team ?? [];
        const agent = team[Number(e.key) - 1];
        if (agent) ui.openAgent(agent.id);
      } else handled = false;
      // The drawer focuses its terminal; don't let this key land in it too.
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** On a real HQ, open the setup checklist once (after the welcome) if anything needed is missing. */
function useSetupPrompt() {
  useEffect(() => {
    let shown = false;
    return useOffice.subscribe((s) => {
      if (shown || !s.live || !s.snap || s.snap.welcome) return;
      shown = true;
      const needed = s.snap.setup.checks.some((c) => c.status !== "ok" && c.neededFor !== "github" && c.neededFor !== "local");
      if (needed) ui.openSetup();
    });
  }, []);
}

export function App() {
  useEffect(() => connectOffice(), []);
  useKeyboard();
  useSetupPrompt();
  const ready = useOffice((s) => s.snap !== null);
  const setupOpen = useUi((s) => s.setupOpen);
  const welcome = useOffice((s) => s.live && !!s.snap?.welcome);
  const noProjects = useOffice((s) => s.projects !== null && s.projectId === null);
  const addProjectOpen = useUi((s) => s.addProjectOpen);
  const home = useUi((s) => s.homeOpen) || noProjects;

  const phone = useIsPhone();

  // A phone gets lists and full-screen panels; the office needs a big screen.
  if (phone)
    return (
      <>
        <ConnectionBanner />
        {ready && !home && (
          <>
            <PhoneProject />
            <DrawerHost />
            <SettingsModal />
            <T3ChatModal />
            {welcome && <WelcomeModal />}
          </>
        )}
        {home && <JarvisPage />}
        {addProjectOpen && <AddProjectModal />}
      </>
    );

  return (
    <>
      <OfficeCanvas />
      <ConnectionBanner />
      {ready && (
        <>
          <TopBar />
          <TeamPanel />
          <ActivityFeed />
          <DrawerHost />
          <DebugPanel />
          <SettingsModal />
          <T3ChatModal />
          {!home && (welcome ? <WelcomeModal /> : setupOpen && <SetupChecklist />)}
          <Tooltip />
        </>
      )}
      {home && <JarvisPage />}
      {addProjectOpen && <AddProjectModal />}
    </>
  );
}

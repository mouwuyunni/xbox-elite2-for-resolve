import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  isMockMode,
  MOCK_SCENARIOS,
  mockBackend,
  type CursorLockOwner,
  type MockScenarioId,
  type RuntimeState,
  type WindowLabel,
} from "../ipc";
import { SPRING_EXPRESSIVE, SPRING_SNAPPY } from "../styles";
import { IconFlask } from "./Icons";

interface MockControlBarProps {
  windowLabel: WindowLabel;
  state: RuntimeState;
}

const LOCK_OWNERS: Array<{ id: CursorLockOwner; label: string }> = [
  { id: "none", label: "无锁" },
  { id: "left_stick", label: "左摇杆" },
  { id: "right_stick", label: "右摇杆" },
  { id: "trigger", label: "扳机" },
];

const WINDOWS: Array<{ id: WindowLabel; label: string }> = [
  { id: "main", label: "#main" },
  { id: "hud", label: "#hud" },
  { id: "cursor-halo", label: "#cursor-halo" },
];

const MOCK_BUTTONS = [
  "LB",
  "RB",
  "LS",
  "RS",
  "A",
  "B",
  "X",
  "Y",
  "DPAD_UP",
  "DPAD_RIGHT",
  "VIEW",
  "MENU",
] as const;

/**
 * Floating offline preview controller.
 * Strictly renders ONLY when running outside Tauri (browser preview / `?mock=1`).
 */
export function MockControlBar(props: MockControlBarProps) {
  if (!isMockMode()) {
    return null;
  }
  if (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("clean") === "1"
  ) {
    return null;
  }
  return <MockControlBarInner {...props} />;
}

function MockControlBarInner({ windowLabel, state }: MockControlBarProps) {
  const [expanded, setExpanded] = useState(windowLabel !== "main");
  const [activeScenario, setActiveScenario] = useState<MockScenarioId>(() =>
    mockBackend.getScenario()
  );
  const [heldButtons, setHeldButtons] = useState<string[]>(() =>
    mockBackend.getMockButtons()
  );
  const [autoDemo, setAutoDemo] = useState<boolean>(() =>
    mockBackend.isMockAutoDemo()
  );

  const selectScenario = (id: MockScenarioId) => {
    setActiveScenario(id);
    mockBackend.setScenario(id);
  };

  const toggleButton = (key: string) => {
    setHeldButtons(mockBackend.toggleMockButton(key));
  };

  const toggleAutoDemo = () => {
    const next = !autoDemo;
    setAutoDemo(next);
    mockBackend.setMockAutoDemo(next);
  };

  const switchWindowHash = (target: WindowLabel) => {
    window.location.hash = target;
  };

  return (
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2">
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={SPRING_EXPRESSIVE}
            className="w-[340px] rounded-[22px] bg-[#1E1F22]/95 p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.55)] backdrop-blur-xl"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#3B82F6]/20 text-[#60A5FA]">
                  <IconFlask className="h-3.5 w-3.5" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-[#F2F4F8]">
                    离线 Mock 调试器
                  </div>
                  <div className="text-[10px] text-[#A1A7B3]">
                    纯浏览器预览自动启用 · 跨标签页同步
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-[#16171A] p-0.5">
                {WINDOWS.map((win) => {
                  const current = win.id === windowLabel;
                  return (
                    <button
                      key={win.id}
                      type="button"
                      onClick={() => switchWindowHash(win.id)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        current
                          ? "bg-[#3B82F6] text-white"
                          : "text-[#A1A7B3] hover:text-[#F2F4F8]"
                      }`}
                    >
                      {win.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-2.5">
              <div className="mb-1.5 text-[10px] font-medium tracking-wide text-[#6F7684] uppercase">
                运行场景预设
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {MOCK_SCENARIOS.map((item) => {
                  const selected = activeScenario === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectScenario(item.id)}
                      className={`rounded-[12px] px-2.5 py-1.5 text-left transition-colors ${
                        selected
                          ? "bg-[#3B82F6]/22 text-[#60A5FA]"
                          : "bg-[#16171A] text-[#A1A7B3] hover:bg-[#282A2E] hover:text-[#F2F4F8]"
                      }`}
                    >
                      <div className="text-[11px] font-medium">{item.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-2.5">
              <div className="mb-1.5 text-[10px] font-medium tracking-wide text-[#6F7684] uppercase">
                光标互斥锁占用
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-[14px] bg-[#16171A] p-1">
                {LOCK_OWNERS.map((owner) => {
                  const active = state.cursorLockOwner === owner.id;
                  return (
                    <button
                      key={owner.id}
                      type="button"
                      onClick={() => mockBackend.setCursorLockOwner(owner.id)}
                      className={`rounded-[10px] py-1 text-[10px] font-medium transition-colors ${
                        active
                          ? "bg-[#282A2E] text-[#F2F4F8]"
                          : "text-[#6F7684] hover:text-[#A1A7B3]"
                      }`}
                    >
                      {owner.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => mockBackend.toggleResolveFocus()}
                className="rounded-full bg-[#282A2E] px-2.5 py-1 text-[10px] font-medium text-[#F2F4F8] transition-colors hover:bg-[#303338]"
              >
                焦点: {state.isResolveFocused ? "Resolve" : "失焦"}
              </button>
              <button
                type="button"
                onClick={() => mockBackend.toggleControllerConnected()}
                className="rounded-full bg-[#282A2E] px-2.5 py-1 text-[10px] font-medium text-[#F2F4F8] transition-colors hover:bg-[#303338]"
              >
                手柄: {state.controllerConnected ? "已连" : "断开"}
              </button>
              <button
                type="button"
                onClick={() => mockBackend.toggleVirtualMouseDown()}
                className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                  state.isVirtualMouseDown
                    ? "bg-[#3B82F6] text-white"
                    : "bg-[#282A2E] text-[#F2F4F8] hover:bg-[#303338]"
                }`}
              >
                光标左键: {state.isVirtualMouseDown ? "按住" : "松开"}
              </button>
              <button
                type="button"
                onClick={() =>
                  mockBackend.triggerAlert(
                    "physical_mouse",
                    "物理鼠标接管，已执行输入释放"
                  )
                }
                className="rounded-full bg-[#FBBF24]/15 px-2.5 py-1 text-[10px] font-medium text-[#FBBF24] transition-colors hover:bg-[#FBBF24]/25"
              >
                触发看门狗告警
              </button>
              {state.mode === "calibrating" && (
                <button
                  type="button"
                  onClick={() => mockBackend.simulateCoordPick()}
                  className="rounded-full bg-[#3B82F6] px-2.5 py-1 text-[10px] font-medium text-white transition-colors hover:bg-[#2563EB]"
                >
                  模拟点击拾取
                </button>
              )}
            </div>

            {windowLabel === "main" && (
              <div className="mt-2.5 border-t border-white/8 pt-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-medium tracking-wide text-[#6F7684] uppercase">
                    模拟手柄按键（透视图测试）
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleAutoDemo}
                      className={`rounded-full px-2 py-0.5 text-[9.5px] font-medium transition-colors ${
                        autoDemo
                          ? "bg-[#3B82F6]/25 text-[#60A5FA]"
                          : "bg-[#16171A] text-[#6F7684]"
                      }`}
                    >
                      自动演示: {autoDemo ? "开" : "关"}
                    </button>
                    {heldButtons.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          mockBackend.clearMockButtons();
                          setHeldButtons([]);
                        }}
                        className="rounded-full bg-[#16171A] px-2 py-0.5 text-[9.5px] text-[#A1A7B3] hover:text-white"
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {MOCK_BUTTONS.map((btn) => {
                    const active = heldButtons.includes(btn);
                    return (
                      <button
                        key={btn}
                        type="button"
                        onClick={() => toggleButton(btn)}
                        className={`rounded-[8px] px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                          active
                            ? "bg-[#3B82F6] text-white"
                            : "bg-[#16171A] text-[#A1A7B3] hover:bg-[#282A2E] hover:text-[#F2F4F8]"
                        }`}
                      >
                        {btn === "DPAD_UP"
                          ? "D↑"
                          : btn === "DPAD_RIGHT"
                            ? "D→"
                            : btn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.96 }}
        transition={SPRING_SNAPPY}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex items-center gap-2 rounded-full bg-[#282A2E]/95 px-3.5 py-2 text-xs font-medium text-[#F2F4F8] shadow-[0_8px_28px_rgba(0,0,0,0.45)] backdrop-blur-xl hover:bg-[#303338]"
      >
        <IconFlask className="h-3.5 w-3.5 text-[#60A5FA]" />
        <span>Mock 预览</span>
        <span className="rounded-full bg-[#16171A] px-2 py-0.5 text-[10px] text-[#A1A7B3]">
          {state.mode}
        </span>
      </motion.button>
    </div>
  );
}

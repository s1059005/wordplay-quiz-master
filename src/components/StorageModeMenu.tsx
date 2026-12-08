import React, { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StorageMode } from "@/utils/cloudSync";
import { AlertTriangle, ChevronDown, Cloud, HardDrive, Lock, RefreshCw } from "lucide-react";

interface StorageModeMenuProps {
  storageMode: StorageMode;
  isCloudLoaded: boolean;
  hasAccessPin: boolean;
  loadError: string | null;
  saveStatus: "saved" | "saving" | "error";
  isSwitching: boolean;
  isQuizActive: boolean;
  onSwitchToLocal: () => void;
  onSwitchToCloud: () => void;
  onRetryCloud: () => void;
  onLockCloud: () => void;
}

const StorageModeMenu: React.FC<StorageModeMenuProps> = ({
  storageMode,
  isCloudLoaded,
  hasAccessPin,
  loadError,
  saveStatus,
  isSwitching,
  isQuizActive,
  onSwitchToLocal,
  onSwitchToCloud,
  onRetryCloud,
  onLockCloud,
}) => {
  const [open, setOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"toLocal" | "toCloud" | "lock" | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setPendingAction(null);
    }
  };

  const runOrConfirm = (action: "toLocal" | "toCloud" | "lock", callback: () => void) => {
    if (isQuizActive && pendingAction !== action) {
      setPendingAction(action);
      return;
    }
    setPendingAction(null);
    setOpen(false);
    callback();
  };

  const isLocal = storageMode === "local";
  const hasCloudError = !isLocal && (saveStatus === "error" || Boolean(loadError));
  const isCloudBusy = !isLocal && !loadError && (saveStatus === "saving" || !isCloudLoaded);

  const triggerStyle = isLocal
    ? "border-sky-400/80 text-sky-300 hover:bg-sky-400/15"
    : hasCloudError
    ? "border-red-400 text-red-300 hover:bg-red-500/20 animate-pulse"
    : isCloudBusy
    ? "border-primary text-primary hover:bg-primary/15"
    : "border-green-500/70 text-green-400 hover:bg-green-500/15";

  const statusText = isLocal
    ? "本機模式"
    : loadError
    ? "連線失敗"
    : !isCloudLoaded
    ? "載入中"
    : saveStatus === "saving"
    ? "儲存中"
    : saveStatus === "error"
    ? "儲存失敗"
    : "雲端已存";

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="切換儲存模式（雲端 / 本機）"
          className={`absolute top-4 left-4 h-9 px-2.5 flex items-center gap-1.5 border-2 bg-black/70 rounded font-pixel text-[9px] transition-colors ${triggerStyle}`}
        >
          {isLocal ? (
            <HardDrive className="w-3.5 h-3.5" />
          ) : isCloudBusy ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : hasCloudError ? (
            <AlertTriangle className="w-3.5 h-3.5" />
          ) : (
            <Cloud className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">{statusText}</span>
          <ChevronDown className="w-3 h-3 opacity-70" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-72 border-4 border-primary bg-background p-4 shadow-xl space-y-3"
      >
        <div className="space-y-1 border-b border-primary/20 pb-2.5">
          <div className="font-pixel text-[10px] text-primary flex items-center gap-1.5">
            {isLocal ? (
              <>
                <HardDrive className="w-3.5 h-3.5 text-sky-300" />
                <span>目前：本機單機模式</span>
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5 text-green-400" />
                <span>目前：雲端同步模式</span>
              </>
            )}
          </div>
          <p className="font-vt323 text-base text-primary/70 leading-snug">
            {isLocal
              ? "進度僅保存於此瀏覽器（localStorage），與雲端資料完全隔離。"
              : "進度自動保存於 Cloudflare D1 雲端資料庫，與其他裝置共用。"}
          </p>
        </div>

        {pendingAction ? (
          <div className="p-2.5 border-2 border-yellow-400/70 bg-yellow-950/30 space-y-2">
            <p className="font-vt323 text-base text-yellow-200 leading-snug">
              ⚠️ 目前測驗尚未完成，切換模式會結束本次作答，確定要切換嗎？
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => {
                  const action = pendingAction;
                  setPendingAction(null);
                  setOpen(false);
                  if (action === "toLocal") onSwitchToLocal();
                  else if (action === "toCloud") onSwitchToCloud();
                  else if (action === "lock") onLockCloud();
                }}
                className="retro-button text-[9px] py-1.5"
              >
                確定切換
              </button>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="retro-button text-[9px] py-1.5 border-primary/40 text-primary/70"
              >
                繼續作答
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {!isLocal && hasCloudError && (
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => {
                  setOpen(false);
                  onRetryCloud();
                }}
                className="w-full retro-button text-[10px] py-2 flex items-center justify-center gap-1.5 border-red-400 text-red-300 hover:bg-red-500 hover:text-black"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重試雲端連線 / 儲存
              </button>
            )}

            {isLocal ? (
              <button
                type="button"
                disabled={isSwitching}
                onClick={() => runOrConfirm("toCloud", onSwitchToCloud)}
                className="w-full retro-button text-[10px] py-2.5 flex items-center justify-center gap-1.5 border-green-500/80 text-green-300 hover:bg-green-500 hover:text-black"
              >
                <Cloud className="w-3.5 h-3.5" />
                {hasAccessPin ? "切回雲端模式" : "前往雲端版（輸入密碼）"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => runOrConfirm("toLocal", onSwitchToLocal)}
                  className="w-full retro-button text-[10px] py-2.5 flex items-center justify-center gap-1.5 border-sky-400/70 text-sky-300 hover:bg-sky-400 hover:text-black"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  {isSwitching ? "儲存切換中..." : "暫時切換至本機模式"}
                </button>
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => runOrConfirm("lock", onLockCloud)}
                  className="w-full retro-button text-[9px] py-2 flex items-center justify-center gap-1.5 border-primary/40 text-primary/80"
                >
                  <Lock className="w-3.5 h-3.5" />
                  鎖定並清除本機記住的密碼
                </button>
              </>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default StorageModeMenu;

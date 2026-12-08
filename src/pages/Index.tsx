
import { useState, useEffect, useRef, useCallback } from "react";
import { useBgMusic } from "@/hooks/useBgMusic";
import FileUploader from "@/components/FileUploader";
import QuizSettings from "@/components/QuizSettings";
import QuizQuestion from "@/components/QuizQuestion";
import QuizResult from "@/components/QuizResult";
import QuizHistory from "@/components/QuizHistory";
import QuizCompletion from "@/components/QuizCompletion";
import UserSelector from "@/components/UserSelector";
import { VocabWord, QuizState, QuizSettings as QuizSettingsType, User, QuizResult as QuizResultType } from "@/types";
import { calculateScore } from "@/utils/quizUtils";
import { v4 as uuidv4 } from "uuid";
import { Progress } from "@/components/ui/progress";
import StoryPlayer from "@/components/StoryPlayer";
import SpiritCodex from "@/components/SpiritCodex";
import VocabManager from "@/components/VocabManager";
import StorageModeMenu from "@/components/StorageModeMenu";
import {
  StorageMode,
  fetchCloudUsers,
  saveCloudUsers,
  loadAccessPin,
  saveAccessPin,
  clearAccessPin,
  loadStorageMode,
  saveStorageMode,
  loadLocalUsers,
  saveLocalUsers,
  UnauthorizedError,
} from "@/utils/cloudSync";
import { RefreshCw, AlertTriangle, Lock, HardDrive, Cloud } from "lucide-react";
import { toast } from "sonner";


const Index = () => {
  const [initialConfig] = useState(() => {
    const mode = loadStorageMode();
    const pin = loadAccessPin();
    const localUsers = mode === "local" ? loadLocalUsers() : [];
    return {
      mode,
      pin,
      localUsers,
      initialSelectedUserId: localUsers.length > 0 ? localUsers[0].id : null,
    };
  });

  const [storageMode, setStorageMode] = useState<StorageMode>(initialConfig.mode);
  const [users, setUsers] = useState<User[]>(initialConfig.localUsers);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(initialConfig.initialSelectedUserId);
  const [accessPin, setAccessPin] = useState<string>(initialConfig.pin);
  const [pinInput, setPinInput] = useState<string>("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifyingPin, setIsVerifyingPin] = useState<boolean>(false);
  const [isSwitchingMode, setIsSwitchingMode] = useState<boolean>(false);
  const [needsPin, setNeedsPin] = useState<boolean>(() => !initialConfig.pin);
  const [isCloudLoaded, setIsCloudLoaded] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [quizState, setQuizState] = useState<QuizState | null>(null);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [showStoryPlayer, setShowStoryPlayer] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'home' | 'codex' | 'manage'>('home');
  const [dismissedCompletion, setDismissedCompletion] = useState<boolean>(false);

  const storageModeRef = useRef<StorageMode>(storageMode);
  storageModeRef.current = storageMode;
  const usersRef = useRef<User[]>(users);
  usersRef.current = users;
  const accessPinRef = useRef<string>(accessPin);
  accessPinRef.current = accessPin;
  const skipNextSaveRef = useRef<boolean>(true);
  const hasUnsavedRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);


  // 背景音樂控制
  const { play: playBgm, stop: stopBgm, muted: bgmMuted, toggleMute: toggleBgm, setVolume: setBgmVolume } = useBgMusic("/bgm.mp3");

  const handleStoryPlayStateChange = (isStoryPlaying: boolean) => {
    if (isStoryPlaying) {
      setBgmVolume(0.05); // 故事播放時降低背景音樂音量
    } else {
      setBgmVolume(0.35); // 暫停或結束時恢復背景音樂音量
    }
  };


  // 首頁時播放音樂，測試中 / 查看結果時停止；muted 改變時也重新判斷
  useEffect(() => {
    const isHomePage = !quizState && !showHistory && activeTab === 'home';
    if (isHomePage) {
      playBgm();
    } else {
      stopBgm();
    }
  }, [quizState, showHistory, activeTab, playBgm, stopBgm, bgmMuted]);

  // 從 Cloudflare D1 載入所有玩家資料
  const loadFromCloud = useCallback(async (pinToUse?: string) => {
    if (storageModeRef.current !== 'cloud') return;
    const pin = (pinToUse ?? accessPinRef.current).trim();
    if (!pin) {
      setNeedsPin(true);
      return;
    }

    setLoadError(null);
    setPinError(null);
    setIsVerifyingPin(true);

    try {
      const cloudUsers = await fetchCloudUsers(pin);
      if (storageModeRef.current !== 'cloud') return;

      saveAccessPin(pin);
      accessPinRef.current = pin;
      setAccessPin(pin);
      setNeedsPin(false);
      skipNextSaveRef.current = true;
      setUsers(cloudUsers);
      setSelectedUserId((prev) => {
        if (prev && cloudUsers.some((u) => u.id === prev)) return prev;
        return cloudUsers.length > 0 ? cloudUsers[0].id : null;
      });
      setIsCloudLoaded(true);
      setSaveStatus('saved');
    } catch (error) {
      if (storageModeRef.current !== 'cloud') return;

      if (error instanceof UnauthorizedError) {
        clearAccessPin();
        accessPinRef.current = "";
        setAccessPin("");
        setIsCloudLoaded(false);
        setNeedsPin(true);
        if (pinToUse !== undefined) {
          setPinError("通行密碼錯誤，請再試一次");
        }
      } else {
        console.error("Error loading users from cloud:", error);
        setLoadError(error instanceof Error ? error.message : "無法連線到雲端資料庫");
      }
    } finally {
      setIsVerifyingPin(false);
    }
  }, []);

  useEffect(() => {
    if (storageModeRef.current === 'cloud' && accessPinRef.current) {
      loadFromCloud(accessPinRef.current);
    }
  }, [loadFromCloud]);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) {
      setPinError("請輸入通行密碼");
      return;
    }
    loadFromCloud(pinInput.trim());
  };

  // 立即將目前 users 寫入雲端
  const flushToCloud = useCallback(async (keepalive = false): Promise<boolean> => {
    if (storageModeRef.current !== 'cloud' || !isCloudLoaded || !accessPinRef.current) return true;
    setSaveStatus('saving');
    try {
      await saveCloudUsers(usersRef.current, accessPinRef.current, keepalive);
      hasUnsavedRef.current = false;
      setSaveStatus('saved');
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        clearAccessPin();
        accessPinRef.current = "";
        setAccessPin("");
        setIsCloudLoaded(false);
        setNeedsPin(true);
        setPinError("通行密碼已變更或失效，請重新輸入");
        return false;
      }
      console.error("Error saving users to cloud:", error);
      setSaveStatus('error');
      if (!keepalive) {
        toast.error("雲端儲存失敗，請點選左上角重試。");
      }
      return false;
    }
  }, [isCloudLoaded]);

  // 資料變動時依目前儲存模式自動儲存（本機立即寫入 localStorage；雲端防抖動 600ms 上傳 D1）
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    if (storageMode === 'local') {
      saveLocalUsers(users);
      return;
    }

    if (!isCloudLoaded) return;

    hasUnsavedRef.current = true;
    setSaveStatus('saving');

    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushToCloud(false);
    }, 600);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [users, storageMode, isCloudLoaded, flushToCloud]);

  // 切到背景或關閉分頁前立即補送尚未寫入的雲端變更
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === "hidden" &&
        storageModeRef.current === 'cloud' &&
        hasUnsavedRef.current
      ) {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        flushToCloud(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [flushToCloud]);

  // 切換至本機 localStorage 模式
  const handleSwitchToLocal = async () => {
    if (isSwitchingMode) return;
    setIsSwitchingMode(true);
    try {
      if (storageModeRef.current === 'cloud' && isCloudLoaded && hasUnsavedRef.current) {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const flushed = await flushToCloud(false);
        if (!flushed) {
          toast.error("尚有雲端變更未儲存成功，已取消切換以防資料遺失");
          return;
        }
      }

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      saveStorageMode('local');
      storageModeRef.current = 'local';
      setStorageMode('local');
      setIsCloudLoaded(false);
      setLoadError(null);
      setSaveStatus('saved');
      hasUnsavedRef.current = false;

      const localUsers = loadLocalUsers();
      skipNextSaveRef.current = true;
      setUsers(localUsers);
      setSelectedUserId(localUsers.length > 0 ? localUsers[0].id : null);
      setQuizState(null);
      setShowHistory(false);
      setShowStoryPlayer(false);
      setActiveTab('home');
      setDismissedCompletion(false);
      toast.info("已切換至本機單機模式（進度僅存於此裝置）");
    } finally {
      setIsSwitchingMode(false);
    }
  };

  // 切回雲端模式（有密碼直接載入，無密碼顯示輸入畫面）
  const handleSwitchToCloud = () => {
    if (isSwitchingMode) return;
    if (storageModeRef.current === 'local') {
      saveLocalUsers(usersRef.current);
    }

    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    hasUnsavedRef.current = false;

    saveStorageMode('cloud');
    storageModeRef.current = 'cloud';
    setStorageMode('cloud');
    setLoadError(null);
    setPinError(null);
    setIsCloudLoaded(false);
    setQuizState(null);
    setShowHistory(false);
    setShowStoryPlayer(false);
    setActiveTab('home');
    setDismissedCompletion(false);

    skipNextSaveRef.current = true;
    setUsers([]);
    setSelectedUserId(null);

    const pin = accessPinRef.current.trim();
    if (pin) {
      setNeedsPin(false);
      loadFromCloud(pin);
    } else {
      setNeedsPin(true);
    }
  };

  // 鎖定雲端並清除本機記住的通行密碼
  const handleLockCloud = async () => {
    if (isSwitchingMode) return;
    setIsSwitchingMode(true);
    try {
      if (storageModeRef.current === 'cloud' && isCloudLoaded && hasUnsavedRef.current) {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const flushed = await flushToCloud(false);
        if (!flushed) {
          toast.error("尚有雲端變更未儲存成功，已取消鎖定以防資料遺失");
          return;
        }
      }

      clearAccessPin();
      accessPinRef.current = "";
      setAccessPin("");
      setPinInput("");
      setPinError(null);
      setLoadError(null);
      setIsCloudLoaded(false);
      setNeedsPin(true);
      hasUnsavedRef.current = false;

      skipNextSaveRef.current = true;
      setUsers([]);
      setSelectedUserId(null);
      setQuizState(null);
      setShowHistory(false);
      setShowStoryPlayer(false);
      setActiveTab('home');
      setDismissedCompletion(false);
      toast.info("已鎖定並清除此裝置記住的通行密碼");
    } finally {
      setIsSwitchingMode(false);
    }
  };

  const handleAddUser = (name: string) => {
    const newUser: User = {
      id: uuidv4(),
      name,
      words: [],
      quizHistory: [],
      wordScores: {}
    };

    setUsers(prev => [...prev, newUser]);
    setSelectedUserId(newUser.id);
    setQuizState(null);
    setShowHistory(false);
    setDismissedCompletion(false);
  };

  const handleDeleteUser = (userId: string) => {
    setUsers(prev => prev.filter(user => user.id !== userId));

    if (selectedUserId === userId) {
      setSelectedUserId(null);
      setQuizState(null);
      setShowHistory(false);
      setDismissedCompletion(false);
    }
  };

  const handleSelectUser = (userId: string) => {
    setSelectedUserId(userId);
    setQuizState(null);
    setShowHistory(false);
    setShowStoryPlayer(false); // 切換使用者時關閉播放器
    setActiveTab('home');      // 切換使用者時回到首頁
    setDismissedCompletion(false);
  };


  const handleWordsLoaded = (loadedWords: VocabWord[], fileName: string) => {
    if (!selectedUserId) return;

    // Update the selected user's words and file information,
    // and clear wordScores so old quiz progress is removed from localStorage
    setUsers(prev =>
      prev.map(user => {
        if (user.id === selectedUserId) {
          return {
            ...user,
            words: loadedWords,
            wordScores: {}, // 清除舊題庫的學習進度
            completionMessage1: undefined,
            completionMessage2: undefined,
            passCount: 0,
            hasCountedThisPass: false,
            lastFileUpload: {
              fileName,
              uploadDate: new Date().toISOString()
            }
          };
        }
        return user;
      })
    );

    // Reset quiz state when new words are loaded
    setQuizState(null);
    setShowHistory(false);
    setDismissedCompletion(false);
  };

  const handleUpdateCompletionMessages = (message1: string, message2: string) => {
    if (!selectedUserId) return;
    setUsers(prev =>
      prev.map(user => {
        if (user.id === selectedUserId) {
          return {
            ...user,
            completionMessage1: message1,
            completionMessage2: message2
          };
        }
        return user;
      })
    );
  };

  const handleUpdateWords = (updatedWords: VocabWord[]) => {
    if (!selectedUserId) return;
    setUsers(prev =>
      prev.map(user => {
        if (user.id === selectedUserId) {
          return {
            ...user,
            words: updatedWords
          };
        }
        return user;
      })
    );
  };



  const handleStartQuiz = (settings: QuizSettingsType, selectedWords: VocabWord[]) => {
    setQuizState({
      words: selectedWords,
      currentWordIndex: 0,
      questionCount: settings.questionCount,
      answers: [],
      isComplete: false
    });
    setShowHistory(false);
  };

  const handleAnswer = (answer: string, isCorrect: boolean) => {
    if (!quizState) return;

    const currentWord = quizState.words[quizState.currentWordIndex];

    setQuizState(prev => {
      if (!prev) return null;

      // Add the answer to the list
      const updatedAnswers = [
        ...prev.answers,
        {
          wordId: currentWord.id,
          answer,
          isCorrect
        }
      ];

      const isLastQuestion = prev.currentWordIndex >= prev.questionCount - 1;

      // Move to the next word or mark complete
      const updatedState = {
        ...prev,
        currentWordIndex: isLastQuestion ? prev.currentWordIndex : prev.currentWordIndex + 1,
        answers: updatedAnswers,
        isComplete: isLastQuestion ? true : prev.isComplete
      };

      // Update word score: correct +1, incorrect -1
      if (selectedUserId) {
        setUsers(prevUsers => prevUsers.map(user => {
          if (user.id === selectedUserId) {
            const currentScore = user.wordScores[currentWord.id] ?? -1;
            // 答錯時扣分(增加需答對次數)，限制最多只扣到 -3 (即原先的 1 次加上最多增加 of 2 次)
            const newScore = isCorrect ? currentScore + 1 : Math.max(-3, currentScore - 1);
            return {
              ...user,
              wordScores: {
                ...user.wordScores,
                [currentWord.id]: newScore
              }
            };
          }
          return user;
        }));
      }

      return updatedState;
    });
  };

  const handleRestartQuiz = () => {
    // Save the quiz result before restarting
    if (quizState?.isComplete && selectedUserId) {
      const score = calculateScore(quizState.answers);

      // Create a new quiz result entry
      const quizResult: QuizResultType = {
        date: new Date().toISOString(),
        score,
        fileName: users.find(u => u.id === selectedUserId)?.lastFileUpload?.fileName
      };

      // Add the quiz result to the user's history
      setUsers(prev =>
        prev.map(user => {
          if (user.id === selectedUserId) {
            return {
              ...user,
              quizHistory: [...(user.quizHistory || []), quizResult]
            };
          }
          return user;
        })
      );
    }

    setQuizState(null);
    setShowHistory(false);
  };

  const handleToggleHistory = () => {
    setShowHistory(prev => !prev);
    if (quizState) {
      setQuizState(null);
    }
    setShowStoryPlayer(false); // 查看歷史紀錄時關閉播放器
  };


  const handleResetProgress = () => {
    if (!selectedUserId) return;

    setUsers(prev => prev.map(user => {
      if (user.id === selectedUserId) {
        return {
          ...user,
          wordScores: {},
          hasCountedThisPass: false
        };
      }
      return user;
    }));
    setDismissedCompletion(false);
  };

  // Get the selected user's words
  const selectedUser = users.find(user => user.id === selectedUserId);

  // Filter out already passed words (score >= 0 means passed)
  const availableWords = selectedUser?.words.filter(
    word => (selectedUser.wordScores[word.id] ?? -1) < 0
  ) || [];

  // Count passed words: score >= 0
  const passedCount = selectedUser?.words.filter(
    word => (selectedUser.wordScores[word.id] ?? -1) >= 0
  ).length ?? 0;

  const isAllWordsPassed = (selectedUser?.words?.length ?? 0) > 0 && availableWords.length === 0;

  // 監聽並在通關時累計通關次數 passCount
  useEffect(() => {
    if (selectedUser && isAllWordsPassed && !selectedUser.hasCountedThisPass) {
      setUsers(prev =>
        prev.map(user => {
          if (user.id === selectedUserId) {
            return {
              ...user,
              passCount: (user.passCount || 0) + 1,
              hasCountedThisPass: true
            };
          }
          return user;
        })
      );
    }
  }, [isAllWordsPassed, selectedUserId, selectedUser?.hasCountedThisPass]);

  // 決定通關祝賀詞
  let currentCompletionMessage = "";
  const passCount = selectedUser?.passCount || 0;
  if (passCount === 1) {
    currentCompletionMessage = selectedUser?.completionMessage1 || "恭喜你！首次順利通關，得到一個禮物！";
  } else if (passCount === 2) {
    currentCompletionMessage = selectedUser?.completionMessage2 || "恭喜你！第二次順利通關，再次獲得獎勵！";
  } else if (passCount >= 3) {
    // 固定的鼓勵獎勵，有復古冒險風格且富含能量
    currentCompletionMessage = "修行之路永無止境，你的毅力令人敬佩！恭喜再次通關，繼續在詞靈的世界裡挑戰自我吧！";
  }

  const selectedUserHistory = selectedUser?.quizHistory || [];

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="pt-8 pb-6 px-4 bg-black/40 border-b-4 border-primary relative">
        {/* 儲存模式狀態與切換選單 */}
        {(storageMode === 'local' || !needsPin) && (
          <StorageModeMenu
            storageMode={storageMode}
            isCloudLoaded={isCloudLoaded}
            hasAccessPin={Boolean(accessPin)}
            loadError={loadError}
            saveStatus={saveStatus}
            isSwitching={isSwitchingMode}
            isQuizActive={Boolean(quizState && !quizState.isComplete)}
            onSwitchToLocal={handleSwitchToLocal}
            onSwitchToCloud={handleSwitchToCloud}
            onRetryCloud={() => {
              if (saveStatus === 'error') {
                flushToCloud(false);
              } else {
                loadFromCloud();
              }
            }}
            onLockCloud={handleLockCloud}
          />
        )}

        {/* 音樂開關 */}
        <button
          onClick={toggleBgm}
          title={bgmMuted ? "開啟音樂" : "關閉音樂"}
          className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center border-2 border-primary bg-black/60 hover:bg-primary/20 transition-colors rounded text-lg"
          style={{ lineHeight: 1 }}
        >
          {bgmMuted ? "🔇" : "🔊"}
        </button>
        <h1
          onClick={() => { 
            setQuizState(null); 
            setShowHistory(false); 
            setActiveTab('home');
            setShowStoryPlayer(false);
          }}
          className="text-3xl font-pixel text-center text-primary drop-shadow-[2px_2px_0px_rgba(0,0,0,1)] cursor-pointer hover:text-primary/80 hover:scale-105 transition-all"
          title="返回首頁"
        >
          WORDPLAY QUIZ MASTER
        </h1>
        <p className="text-center text-primary/80 mt-2 font-vt323 text-xl">
          Test your English vocabulary in a retro adventure!
        </p>
        {selectedUser && (
          <div className="mt-4 max-w-md mx-auto">
            <p className="text-center font-pixel text-primary text-xs mb-2">
              {selectedUser.name} 的修行進度
            </p>
            <div className="flex items-center gap-3">
              <div className="flex-1 retro-progress">
                <div
                  className="retro-progress-inner"
                  style={{ width: `${(passedCount / (selectedUser.words?.length || 1)) * 100}%` }}
                />
              </div>
              <span className="text-sm font-pixel text-primary min-w-[100px] text-right">
                {passedCount}/{selectedUser.words?.length || 0}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Tab 切換列 */}
      {selectedUser && !quizState && !showHistory && (
        <div className="flex justify-center gap-0 border-b-2 border-primary/20 bg-black/30">
          <button
            className={`retro-tab ${activeTab === 'home' ? 'retro-tab-active' : ''}`}
            onClick={() => setActiveTab('home')}
          >
            ⚔️ 首頁
          </button>
          <button
            className={`retro-tab ${activeTab === 'codex' ? 'retro-tab-active' : ''}`}
            onClick={() => setActiveTab('codex')}
          >
            📖 詞靈圖鑑
            {selectedUser.words.length > 0 && (
              <span className="ml-2 inline-block px-1.5 py-0 text-[7px] border border-current codex-badge-pulse">
                {selectedUser.words.filter(w => (selectedUser.wordScores[w.id] ?? -1) >= 0).length}/{selectedUser.words.length}
              </span>
            )}
          </button>
          <button
            className={`retro-tab ${activeTab === 'manage' ? 'retro-tab-active' : ''}`}
            onClick={() => setActiveTab('manage')}
          >
            🛠️ 題庫微調
          </button>
        </div>
      )}

      <main className="flex-1 container max-w-4xl px-4 pb-12">
        {storageMode === 'cloud' && needsPin ? (
          <div className="max-w-md mx-auto mt-12 p-8 retro-border text-center space-y-5">
            <Lock className="w-10 h-10 text-primary mx-auto" />
            <div className="space-y-2">
              <h2 className="font-pixel text-sm text-primary">冒險者通行密碼（雲端版）</h2>
              <p className="font-vt323 text-xl text-primary/70">
                首次在此裝置使用雲端同步請輸入通行密碼，驗證後將自動記住
              </p>
            </div>
            <form onSubmit={handlePinSubmit} className="space-y-4">
              <input
                type="password"
                inputMode="numeric"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  if (pinError) setPinError(null);
                }}
                placeholder="請輸入密碼..."
                autoFocus
                autoComplete="current-password"
                disabled={isVerifyingPin}
                className="w-full retro-input text-center text-3xl tracking-widest py-3"
              />
              {pinError && (
                <p className="font-vt323 text-lg text-red-400">⚠️ {pinError}</p>
              )}
              <button
                type="submit"
                disabled={isVerifyingPin}
                className="w-full retro-button py-3 text-xs disabled:opacity-50"
              >
                {isVerifyingPin ? "驗證中..." : "進入雲端冒險 [UNLOCK]"}
              </button>
            </form>

            <div className="pt-4 border-t-2 border-primary/20 space-y-3">
              <div className="space-y-1">
                <p className="font-pixel text-[10px] text-sky-300">
                  不知道通行密碼嗎？
                </p>
                <p className="font-vt323 text-lg text-primary/65 leading-snug">
                  可直接切換至「本機單機版」遊玩，單字與紀錄將保存在這台裝置的瀏覽器中。
                </p>
              </div>
              <button
                type="button"
                onClick={handleSwitchToLocal}
                disabled={isVerifyingPin || isSwitchingMode}
                className="w-full retro-button py-2.5 text-xs flex items-center justify-center gap-2 border-sky-400/70 text-sky-300 hover:bg-sky-400 hover:text-black"
              >
                <HardDrive className="w-4 h-4" />
                切換至本機單機版 [LOCAL MODE]
              </button>
            </div>
          </div>
        ) : storageMode === 'cloud' && !isCloudLoaded ? (
          <div className="max-w-md mx-auto mt-12 p-8 retro-border text-center space-y-4">
            {loadError ? (
              <>
                <AlertTriangle className="w-10 h-10 text-red-400 mx-auto" />
                <p className="font-pixel text-xs text-red-400">無法連線至雲端資料庫</p>
                <p className="font-vt323 text-lg text-primary/70">{loadError}</p>
                <div className="flex flex-col gap-2.5 pt-2">
                  <button onClick={() => loadFromCloud()} className="retro-button text-xs px-6 py-2">
                    重新連線 [RETRY]
                  </button>
                  <button
                    type="button"
                    onClick={handleSwitchToLocal}
                    className="retro-button text-xs px-6 py-2 flex items-center justify-center gap-2 border-sky-400/70 text-sky-300 hover:bg-sky-400 hover:text-black"
                  >
                    <HardDrive className="w-4 h-4" />
                    先改用本機單機版 [LOCAL MODE]
                  </button>
                </div>
              </>
            ) : (
              <>
                <RefreshCw className="w-10 h-10 text-primary mx-auto animate-spin" />
                <p className="font-pixel text-xs text-primary">載入雲端冒險紀錄中...</p>
              </>
            )}
          </div>
        ) : (
          <>
            {storageMode === 'local' && !quizState && (
              <div className="mt-4 mb-2 px-3 py-2 border-2 border-sky-400/40 bg-sky-950/25 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 font-vt323 text-lg text-sky-200">
                  <HardDrive className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>目前為本機單機模式（進度僅存於此瀏覽器，不影響雲端資料）</span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchToCloud}
                  className="font-pixel text-[9px] px-2.5 py-1 border border-green-400/70 text-green-300 hover:bg-green-400 hover:text-black transition-colors flex items-center gap-1"
                >
                  <Cloud className="w-3 h-3" />
                  {accessPin ? "切回雲端模式" : "切換雲端版"}
                </button>
              </div>
            )}

            {activeTab === 'codex' && selectedUser && !quizState && !showHistory ? (
          <SpiritCodex
            words={selectedUser.words}
            wordScores={selectedUser.wordScores}
          />
        ) : activeTab === 'manage' && selectedUser && !quizState && !showHistory ? (
          <VocabManager
            words={selectedUser.words}
            onUpdateWords={handleUpdateWords}
          />
        ) : !quizState && !showHistory ? (
          <>
            {(!selectedUserId || !isAllWordsPassed || dismissedCompletion) && (
              <div className="mb-8">
                <UserSelector
                  users={users}
                  selectedUserId={selectedUserId}
                  onSelectUser={handleSelectUser}
                  onAddUser={handleAddUser}
                  onDeleteUser={handleDeleteUser}
                />
              </div>
            )}

            {selectedUserId && (
              <>
                {isAllWordsPassed && !dismissedCompletion ? (
                  <QuizCompletion
                    userName={selectedUser?.name || ""}
                    completionMessage={currentCompletionMessage}
                    onReset={handleResetProgress}
                    onBackToHome={() => {
                      setDismissedCompletion(true);
                    }}
                  />
                ) : (
                  <>
                    <div className="flex justify-between items-center mb-4 gap-3 flex-wrap">
                      <h2 className="text-xl font-semibold">Start Quiz</h2>

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setShowStoryPlayer(prev => !prev)}
                          className={`font-pixel text-xs flex items-center px-3 py-1 border-2 transition-all ${
                            showStoryPlayer
                              ? "bg-primary text-black border-primary scale-105"
                              : "bg-black/50 text-primary border-primary hover:bg-primary/20"
                          }`}
                        >
                          📜 詞靈降魔前導傳說
                        </button>

                        {selectedUserHistory.length > 0 && (
                          <button
                            onClick={handleToggleHistory}
                            className="text-primary hover:text-white font-pixel text-xs flex items-center bg-black/50 px-3 py-1 border-2 border-primary"
                          >
                            查看歷史紀錄 [H]
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-8 md:grid-cols-2">
                      <FileUploader
                        onWordsLoaded={handleWordsLoaded}
                        selectedUser={selectedUser}
                        onUpdateCompletionMessages={handleUpdateCompletionMessages}
                      />
                      <QuizSettings 
                        words={availableWords} 
                        onStartQuiz={handleStartQuiz} 
                        isAllWordsPassed={isAllWordsPassed}
                        onReset={handleResetProgress}
                      />
                    </div>


                  </>
                )}
              </>
            )}
          </>
        ) : showHistory ? (
          <div className="w-full">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-pixel text-primary">冒險紀錄</h2>

              <button
                onClick={handleToggleHistory}
                className="retro-button text-xs"
              >
                返回 [EXIT]
              </button>
            </div>

            <QuizHistory history={selectedUserHistory} />
          </div>
        ) : quizState?.isComplete ? (
          <QuizResult quizState={quizState} onRestart={handleRestartQuiz} />
        ) : (
          <QuizQuestion
            quizState={quizState!}
            wordScores={selectedUser?.wordScores ?? {}}
            onAnswer={handleAnswer}
          />
        )}
          </>
        )}
      </main>

      <footer className="py-6 text-center text-sm text-muted-foreground">
        <p>© 2025 Wordplay Quiz Master - Improve your vocabulary</p>
      </footer>

      {/* 點擊觸發的懸浮故事播放器 */}
      {showStoryPlayer && !quizState && !showHistory && selectedUserId && (
        <StoryPlayer
          onClose={() => setShowStoryPlayer(false)}
          onAudioPlayStateChange={handleStoryPlayStateChange}
        />
      )}
    </div>
  );
};

export default Index;


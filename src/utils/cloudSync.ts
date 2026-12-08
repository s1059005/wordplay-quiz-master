import { User } from "@/types";

const DEFAULT_SYNC_API_BASE_URL = "https://wordplay-sync-api.smallken.workers.dev";
export const ACCESS_PIN_STORAGE_KEY = "wordplay-access-pin";
export const USERS_STORAGE_KEY = "wordplay-quiz-users";
export const STORAGE_MODE_KEY = "wordplay-storage-mode";

export type StorageMode = "cloud" | "local";

export class UnauthorizedError extends Error {
  constructor() {
    super("通行密碼錯誤或尚未驗證");
    this.name = "UnauthorizedError";
  }
}

/** 取得雲端資料庫 API 基底網址 */
export function getCloudApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_SYNC_API_BASE_URL as string | undefined) || DEFAULT_SYNC_API_BASE_URL;
  return raw.trim().replace(/\/+$/, "");
}

/** 讀取儲存模式偏好（預設為雲端模式） */
export function loadStorageMode(): StorageMode {
  return localStorage.getItem(STORAGE_MODE_KEY) === "local" ? "local" : "cloud";
}

/** 儲存儲存模式偏好 */
export function saveStorageMode(mode: StorageMode): void {
  localStorage.setItem(STORAGE_MODE_KEY, mode);
}

/** 讀取本機已記住的通行密碼 */
export function loadAccessPin(): string {
  return (localStorage.getItem(ACCESS_PIN_STORAGE_KEY) || "").trim();
}

/** 儲存通行密碼至本機 */
export function saveAccessPin(pin: string): void {
  localStorage.setItem(ACCESS_PIN_STORAGE_KEY, pin.trim());
}

/** 清除本機已記住的通行密碼 */
export function clearAccessPin(): void {
  localStorage.removeItem(ACCESS_PIN_STORAGE_KEY);
}

/** 正規化玩家資料，確保必要欄位皆存在（含舊版 passedWordIds 遷移） */
export function normalizeUsers(raw: unknown): User[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is User => Boolean(item && typeof item === "object" && "id" in item && "name" in item))
    .map((user) => {
      let wordScores = user.wordScores || {};
      if (!user.wordScores && user.passedWordIds && user.passedWordIds.length > 0) {
        wordScores = {};
        user.passedWordIds.forEach((id: string) => {
          wordScores[id] = 0;
        });
      }
      return {
        ...user,
        words: Array.isArray(user.words) ? user.words : [],
        quizHistory: Array.isArray(user.quizHistory) ? user.quizHistory : [],
        wordScores,
        passCount: user.passCount || 0,
        hasCountedThisPass: user.hasCountedThisPass || false,
      };
    });
}

/** 從本機 localStorage 載入玩家資料 */
export function loadLocalUsers(): User[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeUsers(JSON.parse(raw));
  } catch (error) {
    console.error("Error parsing stored local users:", error);
    return [];
  }
}

/** 將玩家資料儲存至本機 localStorage */
export function saveLocalUsers(users: User[]): void {
  localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
}

/** 從 Cloudflare D1 載入所有玩家資料 */
export async function fetchCloudUsers(pin: string): Promise<User[]> {
  const baseUrl = getCloudApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/users`, {
    method: "GET",
    headers: {
      "X-Access-Pin": pin.trim(),
    },
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new UnauthorizedError();
  }

  if (!res.ok) {
    throw new Error(`無法讀取雲端資料 (HTTP ${res.status})`);
  }

  const json = await res.json();
  return normalizeUsers(json.users);
}

/** 將所有玩家資料儲存至 Cloudflare D1 */
export async function saveCloudUsers(users: User[], pin: string, keepalive = false): Promise<void> {
  const baseUrl = getCloudApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/users`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Access-Pin": pin.trim(),
    },
    body: JSON.stringify({ users }),
    keepalive,
  });

  if (res.status === 401) {
    throw new UnauthorizedError();
  }

  if (!res.ok) {
    throw new Error(`雲端儲存失敗 (HTTP ${res.status})`);
  }
}

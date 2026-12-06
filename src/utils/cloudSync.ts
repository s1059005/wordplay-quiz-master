import { User } from "@/types";

const DEFAULT_SYNC_API_BASE_URL = "https://wordplay-sync-api.smallken.workers.dev";
export const ACCESS_PIN_STORAGE_KEY = "wordplay-access-pin";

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

/** 正規化玩家資料，確保必要欄位皆存在 */
export function normalizeUsers(raw: unknown): User[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is User => Boolean(item && typeof item === "object" && "id" in item && "name" in item))
    .map((user) => ({
      ...user,
      words: Array.isArray(user.words) ? user.words : [],
      quizHistory: Array.isArray(user.quizHistory) ? user.quizHistory : [],
      wordScores: user.wordScores || {},
      passCount: user.passCount || 0,
      hasCountedThisPass: user.hasCountedThisPass || false,
    }));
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

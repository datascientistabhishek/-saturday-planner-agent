import { getKV } from "./kv";
import { getEnv } from "./env";

/** Fixed-window counters. Hard limit protects the app; the LLM allowance only degrades to rule-based. */
export async function checkRequestLimit(ip: string): Promise<{ allowed: boolean; retryAfterS: number }> {
  const { RATE_LIMIT_PER_MIN } = getEnv();
  const windowS = 60;
  const bucket = Math.floor(Date.now() / (windowS * 1000));
  const n = await getKV().incr(`rl:req:${ip}:${bucket}`, windowS + 5);
  const retryAfterS = windowS - Math.floor((Date.now() / 1000) % windowS);
  return { allowed: n <= RATE_LIMIT_PER_MIN, retryAfterS };
}

/** Consumes one unit of this IP's daily LLM allowance. Returns false when exhausted. */
export async function takeLLMAllowance(ip: string): Promise<boolean> {
  const { LLM_PER_IP_DAILY } = getEnv();
  if (LLM_PER_IP_DAILY <= 0) return false;
  const day = new Date().toISOString().slice(0, 10);
  const n = await getKV().incr(`rl:llm:${ip}:${day}`, 26 * 3600);
  return n <= LLM_PER_IP_DAILY;
}

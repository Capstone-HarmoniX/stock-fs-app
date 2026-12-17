"use client";

import { api } from "./client";

export interface ChatAnswer {
  sessionId: string;
  answer: string;
  intent: string;
  answerType: string;
  createdAt: string;
}

export function askChat(question: string, sessionId?: string) {
  return api.post<ChatAnswer>("/chat", { question, sessionId });
}

export interface ChatMessage {
  sessionId: string;
  question: string;
  answer: string;
  answerType: string;
  createdAt: string;
}

export function getChatHistory(sessionId: string, page = 1, signal?: AbortSignal) {
  return api.get<{ items: ChatMessage[]; page: number; limit: number; total: number }>(
    "/chat/history",
    { sessionId, page, limit: 100 },
    signal,
  );
}

export interface ChatSession {
  sessionId: string;
  title: string;
  messageCount: number;
  createdAt: string;
  lastMessageAt: string;
}

export function getChatSessions(signal?: AbortSignal) {
  return api.get<{ items: ChatSession[]; page: number; limit: number; total: number }>("/chat/sessions", { limit: 50 }, signal);
}

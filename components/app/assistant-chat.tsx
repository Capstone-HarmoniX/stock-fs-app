"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { RiChat3Line, RiChatHistoryLine, RiChatNewLine, RiHistoryLine, RiRobot2Line, RiSendPlane2Fill } from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { Spinner } from "@/components/base/spinner/spinner";
import { TextareaBase } from "@/components/base/textarea/textarea";
import { useSession } from "@/components/app/session-guard";
import { EmptyState, List, ListRow, ListSkeleton } from "@/components/app/ui";
import { ApiError } from "@/lib/api/client";
import { askChat, getChatHistory, getChatSessions, type ChatMessage } from "@/lib/api/chat";
import { useApi } from "@/lib/api/use-api";
import { formatDateTime } from "@/lib/format";
import { cx } from "@/utils/cx";

interface Message {
  id: number;
  role: "user" | "assistant";
  text: string;
}

export interface AssistantChat {
  messages: Message[];
  sessionId: string | null;
  thinking: boolean;
  /** A saved conversation is being loaded. */
  loading: boolean;
  ask: (text: string) => void;
  open: (sessionId: string) => void;
  newChat: () => void;
}

const SUGGESTIONS = ["Stok Teh Gelas Melati tinggal berapa?", "Toko mana yang masih bon?", "Produk apa yang stoknya menipis?"];

const NOT_FOUND = "13";

async function loadConversation(sessionId: string): Promise<Message[]> {
  const items: ChatMessage[] = [];
  for (let page = 1; ; page++) {
    const r = await getChatHistory(sessionId, page);
    items.push(...r.items);
    if (r.items.length === 0 || items.length >= r.total) break;
  }
  return items.flatMap((m, i) => [
    { id: i * 2, role: "user" as const, text: m.question },
    { id: i * 2 + 1, role: "assistant" as const, text: m.answer },
  ]);
}

/**
 * One conversation for the whole app, so the bubble and /asisten continue the same chat.
 * The open conversation is remembered per user on this device and reloaded from the server.
 */
export function useAssistantChat(): AssistantChat {
  const { user } = useSession();
  const storageKey = `byn.chat.session.${user.userId}`;
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [loading, setLoading] = useState(false);
  // Bumped whenever another conversation is shown, so a late reply never lands in the wrong one.
  const shown = useRef(0);

  const remember = useCallback(
    (id: string | null) => {
      setSessionId(id);
      if (id) localStorage.setItem(storageKey, id);
      else localStorage.removeItem(storageKey);
    },
    [storageKey],
  );

  const open = useCallback(
    async (id: string) => {
      const seq = ++shown.current;
      remember(id);
      setMessages([]);
      setLoading(true);
      try {
        const loaded = await loadConversation(id);
        if (seq === shown.current) setMessages(loaded);
      } catch (err) {
        if (seq !== shown.current) return;
        if (err instanceof ApiError && err.code === NOT_FOUND) remember(null);
        else setMessages([{ id: 0, role: "assistant", text: "Riwayat chat gagal dimuat. Coba lagi nanti." }]);
      } finally {
        if (seq === shown.current) setLoading(false);
      }
    },
    [remember],
  );

  const newChat = useCallback(() => {
    shown.current++;
    remember(null);
    setMessages([]);
    setLoading(false);
  }, [remember]);

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved) void open(saved);
  }, [storageKey, open]);

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || thinking || loading) return;
      const seq = shown.current;
      setMessages((m) => [...m, { id: Date.now(), role: "user", text: question }]);
      setThinking(true);
      try {
        // The AI can take up to 30s; send the sessionId so follow-ups share context.
        const r = await askChat(question, sessionId ?? undefined);
        if (seq !== shown.current) return;
        remember(r.sessionId);
        setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: r.answer }]);
      } catch (err) {
        if (seq !== shown.current) return;
        if (err instanceof ApiError && err.code === NOT_FOUND) remember(null);
        // Code 19 (AI down / quota) carries an Indonesian message; show it as the assistant's reply.
        setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: err instanceof ApiError ? err.message : "Maaf, asisten sedang tidak bisa dihubungi. Coba lagi nanti." }]);
      } finally {
        setThinking(false);
      }
    },
    [sessionId, thinking, loading, remember],
  );

  return useMemo(
    () => ({ messages, sessionId, thinking, loading, ask, open, newChat }),
    [messages, sessionId, thinking, loading, ask, open, newChat],
  );
}

/** "Riwayat" toggles the list of saved conversations; "Chat baru" starts an empty one. */
export function ChatToolbar({
  chat,
  showHistory,
  onShowHistory,
}: {
  chat: AssistantChat;
  showHistory: boolean;
  onShowHistory: (show: boolean) => void;
}) {
  return (
    <div className="flex gap-2">
      <Button
        size="small"
        variant="secondary"
        leadingIcon={showHistory ? RiChat3Line : RiHistoryLine}
        onClick={() => onShowHistory(!showHistory)}
        disabled={chat.thinking}
      >
        {showHistory ? "Kembali ke chat" : "Riwayat"}
      </Button>
      <Button
        size="small"
        variant="secondary"
        leadingIcon={RiChatNewLine}
        onClick={() => {
          chat.newChat();
          onShowHistory(false);
        }}
        disabled={chat.thinking || (!chat.sessionId && chat.messages.length === 0)}
      >
        Chat baru
      </Button>
    </div>
  );
}

export function ChatHistoryList({ chat, onPicked }: { chat: AssistantChat; onPicked: () => void }) {
  const { data, loading, error, refresh } = useApi((signal) => getChatSessions(signal), []);
  if (loading) return <ListSkeleton rows={4} />;
  if (error) {
    return (
      <EmptyState
        icon={RiChatHistoryLine}
        title="Gagal memuat riwayat"
        description={error}
        action={<button type="button" onClick={refresh} className="text-body-medium text-text-accent">Coba lagi</button>}
      />
    );
  }
  const sessions = data?.items ?? [];
  if (sessions.length === 0) {
    return <EmptyState icon={RiChatHistoryLine} title="Belum ada riwayat" description="Percakapan dengan asisten tersimpan di sini." />;
  }
  return (
    <List>
      {sessions.map((s) => (
        <ListRow
          key={s.sessionId}
          onClick={() => {
            chat.open(s.sessionId);
            onPicked();
          }}
          title={s.title}
          subtitle={`${formatDateTime(s.lastMessageAt)} · ${s.messageCount} pertanyaan`}
          trailing={s.sessionId === chat.sessionId ? <span className="text-caption-1-medium text-text-accent">Dibuka</span> : null}
        />
      ))}
    </List>
  );
}

export function ChatMessages({ chat }: { chat: AssistantChat }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages, chat.thinking]);

  return (
    <div className="flex flex-1 flex-col gap-3" aria-live="polite">
      {chat.loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
          <Spinner aria-label="Memuat percakapan" />
          <p className="text-body-2-regular text-text-secondary">Memuat percakapan…</p>
        </div>
      ) : chat.messages.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-3xl bg-background-secondary-default">
            <RiRobot2Line className="size-7 text-foreground-icon-secondary" aria-hidden />
          </span>
          <p className="max-w-xs text-body-regular text-text-secondary">Jawaban diambil dari data aplikasi lewat asisten AI.</p>
          <div className="flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => chat.ask(s)}
                className="rounded-full border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        chat.messages.map((m) => (
          <div
            key={m.id}
            className={cx(
              "max-w-[85%] rounded-3xl px-4 py-2.5 text-body-regular whitespace-pre-line",
              m.role === "user"
                ? "self-end rounded-ee-md bg-accent-600 text-text-white"
                : "self-start rounded-es-md bg-background-secondary-default text-text-primary",
            )}
          >
            {m.text}
          </div>
        ))
      )}
      {chat.thinking ? <AgentThinking variant="wave" label="Mencari data" className="self-start px-2" /> : null}
      <div ref={endRef} />
    </div>
  );
}

export function ChatComposer({ chat, className }: { chat: AssistantChat; className?: string }) {
  const [draft, setDraft] = useState("");
  const send = () => {
    if (!draft.trim() || chat.thinking || chat.loading) return;
    chat.ask(draft);
    setDraft("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };

  return (
    <form onSubmit={submit} className={cx("flex items-end gap-2 rounded-3xl border border-border-button-default bg-background-primary-default p-2 shadow-sm", className)}>
      <TextareaBase
        aria-label="Pertanyaan"
        placeholder="Tulis pertanyaan…"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        rows={1}
        autoResize
        maxRows={4}
        resize="none"
        className="flex-1"
        fieldClassName="border-0 shadow-none bg-transparent"
      />
      <IconButton type="submit" icon={RiSendPlane2Fill} aria-label="Kirim" disabled={!draft.trim() || chat.thinking || chat.loading} className="size-10 rounded-full" />
    </form>
  );
}

/** Phone-only: the chat in a bottom sheet over the current page. */
export function AssistantSheet({ chat, isOpen, onOpenChange }: { chat: AssistantChat; isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const [showHistory, setShowHistory] = useState(false);
  const change = (open: boolean) => {
    if (!open) setShowHistory(false);
    onOpenChange(open);
  };
  return (
    <Drawer isOpen={isOpen} onOpenChange={change} placement="bottom" className="h-[80dvh] flex-none">
      <DrawerHeader title="Asisten" description="Tanya soal stok, penjualan, dan bon" closeLabel="Tutup">
        <ChatToolbar chat={chat} showHistory={showHistory} onShowHistory={setShowHistory} />
      </DrawerHeader>
      <DrawerBody className="flex flex-col py-2">
        {showHistory ? <ChatHistoryList chat={chat} onPicked={() => setShowHistory(false)} /> : <ChatMessages chat={chat} />}
      </DrawerBody>
      {showHistory ? null : (
        <DrawerFooter className="pb-[env(safe-area-inset-bottom)]">
          <ChatComposer chat={chat} className="w-full" />
        </DrawerFooter>
      )}
    </Drawer>
  );
}

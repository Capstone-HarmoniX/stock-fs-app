"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { RiRobot2Line, RiSendPlane2Fill } from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { TextareaBase } from "@/components/base/textarea/textarea";
import { ApiError } from "@/lib/api/client";
import { askChat } from "@/lib/api/chat";
import { cx } from "@/utils/cx";

interface Message {
  id: number;
  role: "user" | "assistant";
  text: string;
}

export interface AssistantChat {
  messages: Message[];
  thinking: boolean;
  ask: (text: string) => void;
}

const SUGGESTIONS = ["Stok Teh Gelas Melati tinggal berapa?", "Toko mana yang masih bon?", "Produk apa yang stoknya menipis?"];

/** One conversation for the whole app, so the bubble and /asisten continue the same chat. */
export function useAssistantChat(): AssistantChat {
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || thinking) return;
      setMessages((m) => [...m, { id: Date.now(), role: "user", text: question }]);
      setThinking(true);
      try {
        // The AI can take up to 30s; send the sessionId so follow-ups share context.
        const r = await askChat(question, sessionId ?? undefined);
        setSessionId(r.sessionId);
        setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: r.answer }]);
      } catch (err) {
        // Code 19 (AI down / quota) carries an Indonesian message; show it as the assistant's reply.
        setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: err instanceof ApiError ? err.message : "Maaf, asisten sedang tidak bisa dihubungi. Coba lagi nanti." }]);
      } finally {
        setThinking(false);
      }
    },
    [sessionId, thinking],
  );

  return { messages, thinking, ask };
}

export function ChatMessages({ chat }: { chat: AssistantChat }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages, chat.thinking]);

  return (
    <div className="flex flex-1 flex-col gap-3" aria-live="polite">
      {chat.messages.length === 0 ? (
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
    if (!draft.trim() || chat.thinking) return;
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
      <IconButton type="submit" icon={RiSendPlane2Fill} aria-label="Kirim" disabled={!draft.trim() || chat.thinking} className="size-10 rounded-full" />
    </form>
  );
}

/** Phone-only: the chat in a bottom sheet over the current page. */
export function AssistantSheet({ chat, isOpen, onOpenChange }: { chat: AssistantChat; isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} placement="bottom" className="h-[80dvh] flex-none">
      <DrawerHeader title="Asisten" description="Tanya soal stok, penjualan, dan bon" closeLabel="Tutup" />
      <DrawerBody className="flex flex-col py-2">
        <ChatMessages chat={chat} />
      </DrawerBody>
      <DrawerFooter className="pb-[env(safe-area-inset-bottom)]">
        <ChatComposer chat={chat} className="w-full" />
      </DrawerFooter>
    </Drawer>
  );
}

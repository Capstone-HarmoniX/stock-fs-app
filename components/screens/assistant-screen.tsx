"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { RiRobot2Line, RiSendPlane2Fill } from "@remixicon/react";
import { PageHeader } from "@/components/app/ui";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { IconButton } from "@/components/base/buttons/icon-button";
import { TextareaBase } from "@/components/base/textarea/textarea";
import { outstandingByStore, stockByProduct } from "@/lib/domain";
import { formatDus, formatRupiah } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { AppState } from "@/lib/types";
import { cx } from "@/utils/cx";

interface Message {
  id: number;
  role: "user" | "assistant";
  text: string;
}

const SUGGESTIONS = ["Stok Teh Gelas Melati tinggal berapa?", "Toko mana yang masih bon?", "Produk apa yang stoknya menipis?"];

// Stand-in until /api/chat proxies the FastAPI chatbot: answers only from app data.
function demoAnswer(state: AppState, question: string): string {
  const q = question.toLowerCase();
  const stock = stockByProduct(state);
  if (q.includes("bon")) {
    const owed = [...outstandingByStore(state)].sort((a, b) => b[1] - a[1]);
    if (owed.length === 0) return "Semua bon sudah lunas.";
    const lines = owed.map(([id, n]) => `• ${state.stores.find((s) => s.id === id)?.name}: ${formatRupiah(n)}`);
    return `${owed.length} toko masih bon:\n${lines.join("\n")}`;
  }
  if (q.includes("menipis") || q.includes("habis")) {
    const low = state.products.filter((p) => (stock.get(p.id) ?? 0) < p.minStockDus);
    if (low.length === 0) return "Semua produk masih di atas stok minimum.";
    return `Stok menipis:\n${low.map((p) => `• ${p.name}: ${formatDus(stock.get(p.id) ?? 0)} (minimum ${p.minStockDus})`).join("\n")}`;
  }
  const product = state.products.find((p) => q.includes(p.name.toLowerCase()));
  if (product) return `Stok ${product.name} ${product.size} saat ini ${formatDus(stock.get(product.id) ?? 0)}.`;
  if (q.includes("stok")) return "Sebutkan nama produknya, misalnya “stok Minuman Jeruk tinggal berapa?”.";
  return "Maaf, data untuk pertanyaan itu tidak tersedia di aplikasi.";
}

export function AssistantScreen() {
  const { state } = useStore();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, thinking]);

  function ask(text: string) {
    const question = text.trim();
    if (!question || thinking) return;
    setMessages((m) => [...m, { id: Date.now(), role: "user", text: question }]);
    setDraft("");
    setThinking(true);
    setTimeout(() => {
      setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: demoAnswer(state, question) }]);
      setThinking(false);
    }, 700);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(draft);
  };

  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col gap-4 lg:min-h-[calc(100dvh-3rem)]">
      <PageHeader title="Asisten" subtitle="Tanya soal stok, penjualan, dan bon" actions={<Chip color="purple" variant="caption">Demo</Chip>} />

      <div className="flex flex-1 flex-col gap-3" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
            <span className="flex size-14 items-center justify-center rounded-3xl bg-background-secondary-default">
              <RiRobot2Line className="size-7 text-foreground-icon-secondary" aria-hidden />
            </span>
            <p className="max-w-xs text-body-regular text-text-secondary">
              Jawaban diambil dari data aplikasi. Layanan chatbot FastAPI akan menggantikan mode demo ini.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-full border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={cx(
                "max-w-[85%] rounded-3xl px-4 py-2.5 text-body-regular whitespace-pre-line",
                m.role === "user"
                  ? "self-end rounded-ee-md bg-accent-500 text-text-white"
                  : "self-start rounded-es-md bg-background-secondary-default text-text-primary",
              )}
            >
              {m.text}
            </div>
          ))
        )}
        {thinking ? <AgentThinking variant="wave" label="Mencari data" className="self-start px-2" /> : null}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={submit}
        className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] flex items-end gap-2 rounded-3xl border border-border-button-default bg-background-primary-default p-2 shadow-sm lg:bottom-6"
      >
        <TextareaBase
          aria-label="Pertanyaan"
          placeholder="Tulis pertanyaan…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(draft);
            }
          }}
          rows={1}
          autoResize
          maxRows={4}
          resize="none"
          className="flex-1"
          fieldClassName="border-0 shadow-none bg-transparent"
        />
        <IconButton type="submit" icon={RiSendPlane2Fill} aria-label="Kirim" disabled={!draft.trim() || thinking} className="size-10 rounded-full" />
      </form>
    </div>
  );
}

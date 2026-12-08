"use client";

import { ChatComposer, ChatMessages } from "@/components/app/assistant-chat";
import { useShell } from "@/components/app/app-shell";
import { PageHeader } from "@/components/app/ui";

export function AssistantScreen() {
  const { chat } = useShell();
  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col gap-4 lg:min-h-[calc(100dvh-3rem)]">
      <PageHeader title="Asisten" subtitle="Tanya soal stok, penjualan, dan bon" />
      <ChatMessages chat={chat} />
      <ChatComposer chat={chat} className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] lg:bottom-6" />
    </div>
  );
}

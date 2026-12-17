"use client";

import { useState } from "react";
import { ChatComposer, ChatHistoryList, ChatMessages, ChatToolbar } from "@/components/app/assistant-chat";
import { useShell } from "@/components/app/app-shell";
import { PageHeader } from "@/components/app/ui";

export function AssistantScreen() {
  const { chat } = useShell();
  const [showHistory, setShowHistory] = useState(false);
  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col gap-4 lg:min-h-[calc(100dvh-3rem)]">
      <PageHeader
        title="Asisten"
        subtitle="Tanya soal stok, penjualan, dan bon"
        actions={<ChatToolbar chat={chat} showHistory={showHistory} onShowHistory={setShowHistory} />}
      />
      {showHistory ? (
        <ChatHistoryList chat={chat} onPicked={() => setShowHistory(false)} />
      ) : (
        <>
          <ChatMessages chat={chat} />
          <ChatComposer chat={chat} className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] lg:bottom-6" />
        </>
      )}
    </div>
  );
}

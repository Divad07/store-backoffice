"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import * as React from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

interface Question { title: string; text?: React.ReactNode; confirm: string; cancel?: string; danger?: boolean }
interface Toast { id: number; tone: "success" | "error"; text: string }

const FeedbackContext = React.createContext<{ confirm: (q: Question) => Promise<boolean>; toast: (text: string, tone?: Toast["tone"]) => void } | null>(null);

function useFeedback() {
  const ctx = React.useContext(FeedbackContext);
  if (!ctx) throw new Error("useConfirm and useToast must be used inside <FeedbackProvider>");
  return ctx;
}
/** Asks before something that can't be undone: `if (!(await confirm({ … }))) return;` */
export const useConfirm = () => useFeedback().confirm;
/** A short "it's done" that goes away by itself. Problems that need reading belong in an <Alert> on the screen. */
export const useToast = () => useFeedback().toast;

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [question, setQuestion] = React.useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const nextId = React.useRef(0);

  const dismiss = React.useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const value = React.useMemo(() => ({
    confirm: (q: Question) => new Promise<boolean>((resolve) => {
      setQuestion({ ...q, answer: (yes) => { setQuestion(null); resolve(yes); } });
    }),
    toast: (text: string, tone: Toast["tone"] = "success") => {
      const id = ++nextId.current;
      setToasts((list) => [...list.slice(-2), { id, tone, text }]);
      window.setTimeout(() => dismiss(id), 6000);
    },
  }), [dismiss]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {question && (
        <Dialog
          title={question.title}
          onClose={() => question.answer(false)}
          footer={
            <>
              <Button type="button" variant="secondary" data-autofocus onClick={() => question.answer(false)}>{question.cancel ?? "Cancel"}</Button>
              <Button type="button" variant={question.danger ? "danger-solid" : "primary"} onClick={() => question.answer(true)}>{question.confirm}</Button>
            </>
          }
        >
          {question.text && <div className="text-sm text-ink-soft">{question.text}</div>}
        </Dialog>
      )}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:left-auto sm:right-6 sm:items-end">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-panel bg-ink py-2.5 pl-3.5 pr-2 text-sm text-white shadow-overlay">
            {t.tone === "success" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#6fd3a8]" aria-hidden /> : <AlertCircle className="mt-0.5 size-4 shrink-0 text-[#ff9d9d]" aria-hidden />}
            <p className="min-w-0 flex-1 break-words">{t.text}</p>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="rounded p-0.5 text-white/70 hover:text-white"><X className="size-4" aria-hidden /></button>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

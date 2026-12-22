"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/feedback";
import { Alert, Select, Textarea } from "@/components/ui/form";
import { Segmented } from "@/components/ui/page";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { orderError } from "@/lib/orders";
import { fillReply, unfilledField, type CannedReply, type Ticket } from "@/lib/tickets";
import { useUnsavedWarning } from "@/lib/use-unsaved";
import { cn, formatDateTime, formatWhen } from "@/lib/utils";
import { EmailBadge } from "../marketing/marketing-heading";

type Mode = "reply" | "customer";
const MODES = [
  { value: "reply", label: "Reply to customer" },
  { value: "customer", label: "Add customer's message" },
] as const;

/**
 * What was said on a ticket, oldest first, starting with the question, and a box to answer in.
 * Every change comes back as the whole ticket, given to `onChange`. `follow` shows the newest message straight away, not only after one is added.
 */
export function Conversation({ ticket, canEdit, follow = false, onChange }: { ticket: Ticket; canEdit: boolean; follow?: boolean; onChange: (ticket: Ticket) => void }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = ticket.messages.length;
  const seen = useRef(follow ? -1 : count);

  // The newest message is the one to read, in a long conversation too.
  useEffect(() => {
    if (count !== seen.current) end.current?.scrollIntoView({ block: "nearest" });
    seen.current = count;
  }, [count]);

  async function remove(id: string) {
    if (!(await confirm({ title: "Delete this message?", text: "It was never emailed, so only staff saw it. This can't be undone.", confirm: "Delete message", danger: true }))) return;
    setBusy(id);
    setError(null);
    try {
      onChange(await api<Ticket>(`/support/tickets/${ticket.id}/messages/${id}`, { method: "DELETE" }));
    } catch (err) {
      setError(orderError(err, "The message couldn't be deleted. Try again."));
    }
    setBusy(null);
  }

  const asked = ticket.createdBy ? `added by ${ticket.createdBy}` : "added by former staff";
  return (
    <Panel>
      <PanelHeader title="Conversation" description={ticket.needsReply && ticket.status === "open" ? "The customer is waiting for a reply." : undefined} />
      <ol className="space-y-3 p-4 pt-3" aria-label="Messages, oldest first">
        <Message from="customer" name={ticket.customer.name} at={ticket.createdAt} meta={`Question, ${asked}`} text={ticket.message} />
        {ticket.messages.map((m) => (
          <Message
            key={m.id}
            from={m.from}
            name={m.from === "customer" ? ticket.customer.name : (m.author ?? "Former staff")}
            at={m.createdAt}
            text={m.text}
            meta={
              m.from === "customer" ? `Written down by ${m.author ?? "former staff"}`
              : m.email ? <>Emailed{m.email.to && <> to {m.email.to}</>} <EmailBadge value={m.email.status} /></>
              : "Saved, not emailed"
            }
            problem={m.email?.error}
            onDelete={canEdit && !m.email ? () => void remove(m.id) : undefined}
            deleting={busy === m.id}
            disabled={busy !== null}
          />
        ))}
      </ol>
      <div ref={end} />
      {error && <div className="px-4 pb-3"><Alert tone="error">{error}</Alert></div>}
      {canEdit && <Composer ticket={ticket} onChange={onChange} />}
    </Panel>
  );
}

function Message({ from, name, at, text, meta, problem, onDelete, deleting, disabled }: {
  from: "customer" | "staff";
  name: string;
  at: string;
  text: string;
  meta: React.ReactNode;
  problem?: string | null;
  onDelete?: () => void;
  deleting?: boolean;
  disabled?: boolean;
}) {
  const staff = from === "staff";
  return (
    <li className={cn("flex", staff && "justify-end")}>
      <div className={cn("min-w-0 max-w-[min(100%,620px)] flex-1 rounded-control border px-3.5 py-2.5", staff ? "border-primary-tint bg-primary-tint/40" : "border-line bg-surface")}>
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-xs text-muted">
            <span className="font-medium text-ink">{name}</span>{staff ? " replied" : " wrote"}, <time dateTime={at} title={formatDateTime(at)}>{formatWhen(at)}</time>
          </p>
          {onDelete && (
            <Button type="button" variant="ghost" size="icon" className="-my-1 -mr-1.5 size-6 [&_svg]:size-3.5" aria-label="Delete message" disabled={disabled} loading={deleting} onClick={onDelete}>
              {!deleting && <Trash2 aria-hidden />}
            </Button>
          )}
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{text}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">{meta}</p>
        {problem && <p className="mt-1 break-words text-xs text-danger">{problem}</p>}
      </div>
    </li>
  );
}

function Composer({ ticket, onChange }: { ticket: Ticket; onChange: (ticket: Ticket) => void }) {
  const { me } = useSession();
  const [mode, setMode] = useState<Mode>("reply");
  const [text, setText] = useState("");
  const [replies, setReplies] = useState<CannedReply[] | null>(null);
  const [busy, setBusy] = useState<"send" | "close" | null>(null);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const unsaved = Boolean(text.trim());
  useUnsavedWarning(unsaved);

  useEffect(() => {
    api<CannedReply[]>("/support/replies").then(setReplies).catch(() => setReplies([]));
  }, []);

  const hasEmail = Boolean(ticket.customer.email);
  const reply = mode === "reply";
  const open = ticket.status === "open";

  function insert(id: string) {
    const canned = replies?.find((r) => r.id === id);
    if (!canned) return;
    const filled = fillReply(canned.text, ticket, { name: me.user.name, storeName: me.storeName });
    setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${filled}` : filled));
    setError(null);
    box.current?.focus();
  }

  async function send(close: boolean) {
    const left = reply ? unfilledField(text) : null;
    if (left) return setError({ text: `Replace ${left} with the right words before sending.`, reload: false });
    setBusy(close ? "close" : "send");
    setError(null);
    try {
      const json = reply ? { from: "staff", text, send: hasEmail, close, updatedAt: ticket.updatedAt } : { from: "customer", text };
      onChange(await api<Ticket>(`/support/tickets/${ticket.id}/messages`, { method: "POST", json }));
      setText("");
    } catch (err) {
      setError({ text: orderError(err, "That didn't work. Try again."), reload: err instanceof ApiError && err.code === "TICKET_CHANGED" });
    }
    setBusy(null);
  }

  return (
    <form className="space-y-3 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); void send(false); }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="What to add" options={MODES} value={mode} onChange={(m) => { setMode(m); setError(null); }} />
        {reply && replies && replies.length > 0 && (
          <Select aria-label="Insert a canned reply" value="" onChange={(e) => insert(e.target.value)} className="w-auto min-w-[200px] max-sm:flex-1">
            <option value="">Insert a canned reply…</option>
            {replies.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </Select>
        )}
      </div>

      {error && (
        <Alert tone="error">
          {error.text}
          {error.reload && <button type="button" className="ml-2 font-medium underline" onClick={() => window.location.reload()}>Reload</button>}
        </Alert>
      )}
      {reply && !hasEmail && <Alert tone="warning">{ticket.customer.name} has no email address, so the reply is saved here but not sent. Give it to them another way{ticket.customer.phone ? `, such as by phone on ${ticket.customer.phone}` : ""}.</Alert>}

      <Textarea
        ref={box}
        aria-label={reply ? "Your reply" : "What the customer said"}
        rows={5}
        maxLength={5000}
        value={text}
        disabled={busy !== null}
        onChange={(e) => setText(e.target.value)}
        placeholder={reply ? `Write to ${ticket.customer.name.split(/\s+/)[0]}…` : "Paste or type what the customer said by email, phone or chat"}
        className="block min-h-28 resize-y"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-xs text-muted">
          {reply
            ? hasEmail
              ? <>Emailed to {ticket.customer.email} with the greeting and sign-off of the <Link href="/marketing/templates/support_reply" className="underline hover:text-ink">Support reply</Link> email.</>
              : "Only staff see a reply that isn't emailed."
            : open ? "Shown as the customer's words. The ticket will need a reply." : "Adding it reopens the ticket."}
        </p>
        <div className="flex flex-wrap gap-2">
          {reply && open && <Button type="button" variant="secondary" loading={busy === "close"} disabled={busy !== null || !unsaved} onClick={() => void send(true)}>{hasEmail ? "Send and close" : "Save and close"}</Button>}
          <Button type="submit" loading={busy === "send"} disabled={busy !== null || !unsaved}>{!reply ? "Add message" : hasEmail ? "Send reply" : "Save reply"}</Button>
        </div>
      </div>
    </form>
  );
}

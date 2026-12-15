import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Reply,
  Smartphone,
  X,
} from 'lucide-react';
import { ProviderGlyph } from '../../src/notification-glyph';

export const chats = [
  {
    id: 'group',
    app: 'WhatsApp',
    title: 'Weekend plans',
    sender: 'Noah',
    time: 'now',
    text: 'I got the 7:30 tickets. Can you pick up Maya on your way? We’ll meet you by the front doors.',
  },
  {
    id: 'text',
    app: 'Messages',
    title: 'Maya Chen',
    sender: '',
    time: '2m',
    text: 'Just got out of practice. I’m by the side entrance next to the tennis courts. Where should I meet you?',
  },
  {
    id: 'long',
    app: 'WhatsApp',
    title: 'Film club',
    sender: 'Leo',
    time: '8m',
    text: 'Quick update on tomorrow’s shoot. The forecast says rain, so we’re starting inside the theater at 9 instead of meeting in the courtyard.\n\nI’ve got the camera and the lights. Could you bring the tripod, an extra battery and the two wireless mics? We can go over the shot list on the train.\n\nIf it clears up after lunch, we’ll head down to the river for the closing scene.',
  },
] as const;
export type Chat = (typeof chats)[number];

type Thread = { draft: string; replies: string[]; sending: boolean; failed: boolean; read: boolean };
const initial: Thread = { draft: '', replies: [], sending: false, failed: false, read: false };

// Each simulated Android reply belongs to a specific conversation. A new
// notification or a changed selection cannot redirect a pending Send.
export function useThreads() {
  const [threads, update] = useState<Record<string, Thread>>({});
  const [connected, setConnected] = useState(true);
  const online = useRef(true);
  const inFlight = useRef(new Map<string, number>());
  useEffect(
    () => () => {
      for (const timer of inFlight.current.values()) clearTimeout(timer);
      inFlight.current.clear();
    },
    []
  );
  function patch(id: string, values: Partial<Thread>) {
    update((all) => ({ ...all, [id]: { ...(all[id] || initial), ...values } }));
  }
  function connect(enabled: boolean) {
    online.current = enabled;
    setConnected(enabled);
    // A reconnect must never send a message the user thought had failed.
    if (!enabled) {
      for (const [id, timer] of inFlight.current) {
        clearTimeout(timer);
        patch(id, { sending: false, failed: true });
      }
      inFlight.current.clear();
    }
  }
  const get = (chat: Chat): Thread => threads[chat.id] || initial;
  function send(chat: Chat) {
    const text = get(chat).draft.trim();
    if (!text || inFlight.current.has(chat.id)) return;
    if (!online.current) {
      patch(chat.id, { failed: true });
      return;
    }
    patch(chat.id, { sending: true, failed: false });
    const timer = window.setTimeout(() => {
      inFlight.current.delete(chat.id);
      if (!online.current) {
        patch(chat.id, { sending: false, failed: true });
        return;
      }
      update((all) => {
        const current = all[chat.id];
        return {
          ...all,
          [chat.id]: { ...current, draft: '', sending: false, read: true, replies: [...current.replies, text] },
        };
      });
    }, 380);
    inFlight.current.set(chat.id, timer);
  }
  return { connected, connect, get, patch, send };
}
export type Threads = ReturnType<typeof useThreads>;

export function MessagePopup({
  chat,
  threads,
  expanded,
  replying,
  read,
  reply,
  cancel,
  back,
  close,
  nextSong,
}: {
  chat: Chat;
  threads: Threads;
  expanded: boolean;
  replying: boolean;
  read: () => void;
  reply: () => void;
  cancel: () => void;
  back?: () => void;
  close: () => void;
  nextSong?: () => void;
}) {
  const thread = threads.get(chat);
  const input = useRef<HTMLTextAreaElement>(null);
  const replyButton = useRef<HTMLButtonElement>(null);
  const wasReplying = useRef(false);
  const body = useRef<HTMLSpanElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  const [sent, setSent] = useState(false);
  const previousCount = useRef(thread.replies.length);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || expanded) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, chat]);
  useLayoutEffect(() => {
    if (replying) input.current?.focus({ preventScroll: true });
    else if (wasReplying.current) replyButton.current?.focus({ preventScroll: true });
    wasReplying.current = replying;
  }, [replying]);
  useLayoutEffect(() => {
    const box = input.current;
    if (box) {
      box.style.height = 'auto';
      box.style.height = Math.min(88, box.scrollHeight) + 'px';
    }
  }, [thread.draft, replying]);
  useLayoutEffect(() => {
    if (thread.replies.length > previousCount.current) {
      setSent(true);
      if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
      if (replying && document.activeElement === document.body) input.current?.focus({ preventScroll: true });
    }
    previousCount.current = thread.replies.length;
  }, [thread.replies.length]);
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(timer);
  }, [sent]);

  useEffect(() => {
    if (!sent || !replying || !nextSong || thread.draft) return;
    const timer = window.setTimeout(nextSong, 1900);
    return () => clearTimeout(timer);
  }, [sent, replying, nextSong, thread.draft]);

  const text = (
    <>
      {chat.sender && <b>{chat.sender} · </b>}
      {chat.text}
    </>
  );
  return (
    <section className="la-message" aria-label={'Notification from ' + chat.title}>
      <header>
        {back && (
          <button className="la-icon back" onClick={back} aria-label="Back to inbox">
            <ArrowLeft size={16} />
          </button>
        )}
        <ProviderGlyph app={chat.app} />
        <div className="la-name">
          <strong title={chat.title}>{chat.title}</strong>
          <small>
            {chat.app}
            <i />
            {chat.time}
          </small>
        </div>
        {!replying && (
          <button ref={replyButton} className="la-reply" onClick={reply}>
            <Reply size={14} />
            Reply
          </button>
        )}
        <button
          className="la-icon close"
          aria-label={replying ? 'Close reply' : 'Dismiss message'}
          onClick={replying ? cancel : close}
        >
          {replying ? <ChevronUp size={17} /> : <X size={16} />}
        </button>
      </header>
      {!expanded ? (
        <button className="la-read" onClick={read} aria-label={'Read full message from ' + chat.title}>
          <span ref={body} dir="auto" className="la-lines">
            {text}
          </span>
          {clipped && (
            <span className="la-more">
              Read more <ChevronDown size={13} />
            </span>
          )}
        </button>
      ) : (
        <div
          className="la-conversation"
          tabIndex={0}
          ref={scroll}
          role="log"
          aria-label={'Conversation with ' + chat.title}
        >
          <p dir="auto">{text}</p>
          {thread.replies.map((message, i) => (
            <p className="la-outgoing" dir="auto" key={i}>
              {message}
            </p>
          ))}
        </div>
      )}
      {replying && (
        <form
          className="la-compose"
          onSubmit={(event) => {
            event.preventDefault();
            threads.send(chat);
          }}
        >
          <div>
            <textarea
              rows={1}
              ref={input}
              dir="auto"
              aria-label={'Reply to ' + chat.title}
              placeholder="Reply…"
              maxLength={1500}
              value={thread.draft}
              readOnly={thread.sending}
              onChange={(event) => {
                threads.patch(chat.id, { draft: event.target.value, failed: false });
                setSent(false);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  threads.send(chat);
                }
              }}
            />
            <button
              type="submit"
              disabled={!thread.draft.trim() || thread.sending}
              aria-label={'Send to ' + chat.title}
            >
              {thread.sending ? 'Sending' : thread.failed ? 'Retry' : 'Send'}
              <ArrowUp size={15} strokeWidth={2.4} />
            </button>
          </div>
          <span role="status" className={thread.failed ? 'la-error' : ''}>
            {thread.failed ? (
              threads.connected ? (
                'Connected again. Retry when ready.'
              ) : (
                'Phone offline. Your reply is saved here.'
              )
            ) : sent ? (
              <>
                <Check size={13} />
                Sent in preview
              </>
            ) : thread.sending ? (
              'Sending…'
            ) : (
              'Enter to send · Shift + Enter for newline'
            )}
          </span>
        </form>
      )}
    </section>
  );
}

export function ChatInbox({
  threads,
  select,
  close,
}: {
  threads: Threads;
  select: (chat: Chat) => void;
  close: () => void;
}) {
  return (
    <section className="la-inbox" aria-label="Preview inbox">
      <header>
        <Bell size={17} />
        <strong>Messages</strong>
        <button className="la-icon" onClick={close} aria-label="Close inbox">
          <X size={16} />
        </button>
      </header>
      {chats.map((chat) => {
        const thread = threads.get(chat);
        const last = thread.replies.at(-1);
        return (
          <button key={chat.id} onClick={() => select(chat)} className="la-option">
            <ProviderGlyph app={chat.app} />
            <span className="la-name">
              <strong>{chat.title}</strong>
              <small>{last ? 'You · ' + last : chat.text}</small>
            </span>
            {!thread.read && <i className="la-unread" aria-label="Unread" />}
            <ChevronRight size={15} />
          </button>
        );
      })}
    </section>
  );
}

export function MessageControls({
  chat,
  threads,
  select,
  inbox,
}: {
  chat: Chat | null;
  threads: Threads;
  select: (c: Chat) => void;
  inbox: () => void;
}) {
  return (
    <div className="la-options">
      <div className="la-options-head">
        <h2>Incoming messages</h2>
        <button className="la-text-action" onClick={inbox}>
          <Bell size={14} />
          Inbox
        </button>
      </div>
      <div className="la-samples">
        {chats.map((item) => (
          <button
            key={item.id}
            onClick={() => select(item)}
            className="la-option"
            aria-pressed={chat?.id === item.id}
          >
            <ProviderGlyph app={item.app} />
            <span className="la-name">
              <strong>{item.title}</strong>
              <small>
                {item.app} ·{' '}
                {item.id === 'long' ? 'Long message' : item.sender ? 'Group chat' : 'Direct message'}
              </small>
            </span>
            {threads.get(item).draft.trim() && <span className="la-draft">Draft</span>}
            {chat?.id === item.id ? (
              <span className="la-selected">
                <Check size={13} strokeWidth={2.6} />
              </span>
            ) : (
              <ChevronRight size={16} />
            )}
          </button>
        ))}
      </div>
      <button
        className="la-connect"
        role="switch"
        aria-checked={threads.connected}
        aria-label="Simulate connected phone"
        onClick={() => threads.connect(!threads.connected)}
      >
        <Smartphone size={16} />
        Galaxy S24 <span>{threads.connected ? 'Connected' : 'Offline'}</span>
        <i />
      </button>
      <p className="la-note">Sample chats only. Replies stay in this preview.</p>
    </div>
  );
}

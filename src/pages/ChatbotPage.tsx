import { LocationInput } from '../components/LocationInput';
import React, { useEffect, useState } from 'react';
import { Sparkles, ExternalLink, Loader2, MessageSquare, Plus, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';

interface ChatMessageItem {
  role: 'user' | 'assistant';
  content: string;
  sources?: Array<{ title: string; url?: string; provider: string; suggestions?: string }>;
}

interface ChatSessionItem {
  id: number;
  title: string;
  destinationContext: string;
  messages: ChatMessageItem[];
}

const STARTER_QUESTIONS = [
  'Where should a family of 4 stay in Munnar and what are verified nearby restaurants?',
  'When is the best time of day to visit viewpoints in Varkala based on weather & sunset?',
  'Plan an estimated 4-day budget breakdown for Alappuzha with local food recommendations.',
  'Plan a relaxed three-day trip to Munnar from Thrissur in INR.',
];

export const ChatbotPage: React.FC = () => {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [destination, setDestination] = useState('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const feed = React.useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      role: 'assistant',
      content: 'Tell me about your trip. I can help with routes, places to stay, local food and daily costs.',
    },
  ]);
  React.useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    if (!user) return;
    authFetch('/api/chat/sessions')
      .then((r) => (r.ok ? r.json() : { sessions: [] }))
      .then((d: { sessions?: ChatSessionItem[] }) => {
        setSessions(d.sessions ?? []);
      })
      .catch(() => undefined);
  }, [user]);

  const startNewChat = () => {
    setActiveSessionId(null);
    setMessages([
      {
        role: 'assistant',
        content: 'New travel consultation started. Tell me your destination, dates, budget, or questions!',
      },
    ]);
  };

  const selectSession = (s: ChatSessionItem) => {
    setActiveSessionId(s.id);
    setDestination(s.destinationContext || '');
    setMessages(s.messages.length > 0 ? s.messages : []);
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const next = [...messages, { role: 'user' as const, content: trimmed }];
    setMessages(next);
    setInput('');
    setLoading(true);

    try {
      const resp = await authFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: activeSessionId,
          message: trimmed,
          destination: destination.trim() || undefined,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await resp.json()) as {
        reply?: string;
        sources?: Array<{ title: string; url?: string; provider: string; suggestions?: string }>;
        sessionId?: number | null;
        error?: string;
      };
      if (!resp.ok || !data.reply) throw new Error(data.error || 'Chat request failed.');
      if (data.sessionId) setActiveSessionId(data.sessionId);

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply!, sources: data.sources ?? [] },
      ]);

      if (user) {
        authFetch('/api/chat/sessions')
          .then((r) => (r.ok ? r.json() : { sessions: [] }))
          .then((d: { sessions?: ChatSessionItem[] }) => setSessions(d.sessions ?? []))
          .catch(() => undefined);
      }
    } catch (err: unknown) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to reach AI assistant.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Sessions Sidebar */}
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-3">
        <button
          type="button"
          onClick={startNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>New Conversation</span>
        </button>

        <div className="mt-4 text-xs font-semibold text-slate-400">Saved History</div>
        {!user ? (
          <p className="mt-2 text-xs text-slate-500">Sign in to save chat sessions across visits.</p>
        ) : sessions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No previous consultations yet.</p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => selectSession(s)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                  activeSessionId === s.id
                    ? 'bg-blue-50 font-semibold text-blue-800'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{s.title}</span>
              </button>
            ))}
          </div>
        )}
      </aside>

      {/* Main Chat Panel */}
      <section className="chat-work flex h-[680px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:col-span-9">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">VOYANTA AI Travel Assistant</h1>
            <p className="text-xs text-slate-500">
              Retrieves real local places, weather forecasts, and your trip history
            </p>
          </div>
          <LocationInput
            type="text"
            value={destination}
            onValue={setDestination}
            placeholder="Target city (e.g. Munnar)"
            className="w-56 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
        </div>

        <div
          ref={feed}
          role="log"
          aria-label="Travel conversation"
          className="chat-feed flex-1 space-y-4 overflow-y-auto p-5"
        >
          {messages.length <= 1 && (
            <div className="hello">
              <Sparkles size={24} />
              <h2>Where shall we go?</h2>
              <p>English &middot; Malayalam &middot; Manglish</p>
            </div>
          )}
          {messages.map((m, idx) => (
            <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[82%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-blue-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {m.content}
              </div>
              {m.sources && m.sources.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-3 px-1 text-xs text-slate-500">
                  {m.sources.map((s, sIdx) =>
                    s.suggestions ? (
                      <iframe
                        key={sIdx}
                        className="w-full h-24 border-0"
                        title="Google Search suggestions"
                        sandbox="allow-popups allow-popups-to-escape-sandbox"
                        referrerPolicy="no-referrer"
                        srcDoc={s.suggestions}
                      />
                    ) : s.url ? (
                      <a
                        key={sIdx}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        <span>{s.title}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span key={sIdx}>{s.provider}</span>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              <span>Checking available travel information...</span>
            </div>
          )}
        </div>

        <div className="chat-starters flex flex-wrap gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-2.5">
          {STARTER_QUESTIONS.map((q, i) => (
            <button
              key={q}
              title={q}
              type="button"
              onClick={() => sendMessage(q)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:border-blue-300 hover:text-blue-700"
            >
              {
                [
                  'Family stays in Munnar',
                  'Sunset in Varkala',
                  'Alappuzha on a budget',
                  'Thrissur to Munnar',
                ][i]
              }
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2.5 border-t border-slate-200 p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about destinations, hotels, restaurants, local dishes, best visiting times, or routes..."
            className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
};

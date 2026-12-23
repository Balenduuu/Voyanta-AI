import { LocationInput } from '../components/LocationInput';
import React, { useState } from 'react';
import { ExternalLink, Loader2, MessageSquare, Maximize2, Send, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  sources?: Array<{ title: string; url?: string; provider: string; suggestions?: string }>;
}

const SUGGESTED_PROMPTS = [
  'Best time of day to visit Munnar landmarks?',
  'Which local dishes should I try in Kochi?',
  'Plan a 3-day trip from Thrissur to Munnar in INR',
];

export const FloatingChatbot: React.FC = () => {
  const { currentPath, navigate } = useAuth();
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState('');
  const [input, setInput] = useState('');
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const feed = React.useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      content:
        'Hello! I am the VOYANTA AI Travel Assistant. Ask me about verified hotels, restaurants, local dishes, best visiting times with live weather, or itinerary estimates for any destination.',
    },
  ]);
  React.useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  if (currentPath.startsWith('/chatbot')) {
    return null;
  }

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const nextHistory = [...messages, { role: 'user' as const, content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const resp = await authFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          message: trimmed,
          destination: destination.trim() || undefined,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await resp.json()) as {
        reply?: string;
        sources?: Array<{ title: string; url?: string; provider: string; suggestions?: string }>;
        sessionId?: number | null;
        error?: string;
      };
      if (!resp.ok || !data.reply) {
        throw new Error(data.error || 'Unable to get assistant response.');
      }
      if (data.sessionId) setSessionId(data.sessionId);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply!, sources: data.sources ?? [] },
      ]);
    } catch (err: unknown) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Connection error. Please try again.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="chat-float fixed bottom-5 right-5 z-[900]">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Open VOYANTA Assistant"
          className="flex size-12 justify-center items-center gap-2.5 rounded-full bg-slate-900 text-sm font-semibold text-white shadow-lg transition-all hover:bg-blue-700"
        >
          <MessageSquare className="h-4 w-4" />
          <span className="sr-only">VOYANTA Assistant</span>
        </button>
      ) : (
        <div className="flex h-[520px] max-h-[calc(100dvh-3rem)] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
            <div>
              <div className="font-display text-sm font-bold">VOYANTA AI Assistant</div>
              <div className="text-[11px] text-slate-300">Grounded in OpenStreetMap &amp; Open-Meteo</div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate('/chatbot');
                }}
                title="Open full chat workspace"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="border-b border-slate-100 bg-slate-50 px-3 py-2">
            <LocationInput
              type="text"
              value={destination}
              onValue={setDestination}
              placeholder="Optional destination focus (e.g., Munnar, Paris)"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div
            ref={feed}
            role="log"
            aria-label="Travel conversation"
            className="chat-feed flex-1 space-y-3 overflow-y-auto p-3 text-xs leading-relaxed"
          >
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[88%] whitespace-pre-wrap rounded-xl px-3 py-2.5 ${
                    m.role === 'user'
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  {m.content}
                </div>
                {m.sources && m.sources.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-2 px-1 text-[10px] text-slate-500">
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
                          className="inline-flex items-center gap-0.5 text-blue-700 hover:underline"
                        >
                          <span>{s.provider}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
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
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                <span>Checking live places &amp; weather...</span>
              </div>
            )}
          </div>

          {messages.length <= 2 && (
            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-3 py-2">
              {SUGGESTED_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendMessage(q)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-slate-200 p-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask VOYANTA AI..."
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

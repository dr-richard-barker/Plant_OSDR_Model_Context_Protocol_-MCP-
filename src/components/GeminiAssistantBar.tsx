import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Crosshair, Loader2, Send, Sparkles, Trash2, X } from 'lucide-react';
import {
  AiQueryResult,
  ChatPersonaRole,
  ChatThreadMessage,
  SpokeGraphData,
} from '../types/graph';

interface GeminiAssistantBarProps {
  isOpen: boolean;
  graph: SpokeGraphData;
  activeResult: AiQueryResult | null;
  onResult: (result: AiQueryResult) => void;
  onClearResult: () => void;
  onSelectEdgeById: (id: string) => void;
  onSelectNodeById: (id: string) => void;
  onClose: () => void;
}

const PERSONA_ROLES: Array<{ id: ChatPersonaRole; label: string; description: string }> = [
  {
    id: 'analyst',
    label: 'Multi-Omics Analyst',
    description: 'Differential expression, PO tissues, and PECO spaceflight stress signatures',
  },
  {
    id: 'pathway',
    label: 'KEGG & Orthology Curator',
    description: 'Cross-species TAIR10/crop orthologs and KEGG signaling/metabolic pathways',
  },
  {
    id: 'designer',
    label: 'OSDR Experimental Designer',
    description: 'Flight hardware comparisons, assay gaps, and follow-up OSDR studies',
  },
];

const EXAMPLE_QUESTIONS = [
  'Which studies show upregulated root genes under spaceflight?',
  'Which tomato genes in OSD-313 are orthologs of Arabidopsis spaceflight-regulated genes?',
  'Which genes are downregulated in root tissue across OSD-120 and OSD-37?',
];

export const GeminiAssistantBar: React.FC<GeminiAssistantBarProps> = ({
  isOpen,
  graph,
  activeResult,
  onResult,
  onClearResult,
  onSelectEdgeById,
  onSelectNodeById,
  onClose,
}) => {
  const [question, setQuestion] = useState('');
  const [personaRole, setPersonaRole] = useState<ChatPersonaRole>('analyst');
  const [messages, setMessages] = useState<ChatThreadMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (messages.length > 0 || loading) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, loading]);

  if (!isOpen) return null;

  const submitQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMessage: ChatThreadMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp,
    };

    const priorHistory = messages.map((m) => ({ sender: m.sender, text: m.text }));
    setMessages((prev) => [...prev, userMessage]);
    setQuestion('');
    setLoading(true);
    setError(null);

    try {
      const compactGraph = {
        nodes: graph.nodes.map((n) => ({
          id: n.id,
          label: n.label,
          layer: n.layer,
          curie: n.curie,
          name: n.name,
          symbol: n.symbol,
          organism: n.organism,
          hardware: n.hardware,
        })),
        edges: graph.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          relation: e.relation,
          log2fc: e.log2fc,
          adj_p: e.adj_p,
          anatomy: e.anatomy,
          anatomy_curie: e.anatomy_curie,
          contrast: e.contrast,
          orthology_source: e.orthology_source,
          sequence_identity: e.sequence_identity,
        })),
      };

      const response = await fetch('/api/gemini/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          graph: compactGraph,
          role: personaRole,
          history: priorHistory,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || `Request failed with status ${response.status}`);
      }

      const aiData = data as AiQueryResult;
      const assistantMessage: ChatThreadMessage = {
        id: `assistant-${Date.now()}`,
        sender: 'assistant',
        text: aiData.summary,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        personaRole,
        result: aiData,
      };

      setMessages((prev) => [...prev, assistantMessage]);
      onResult(aiData);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to complete Gemini graph query.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuery(question);
  };

  const handleClearThread = () => {
    setMessages([]);
    setError(null);
    onClearResult();
  };

  const activePersonaObj = PERSONA_ROLES.find((p) => p.id === personaRole) ?? PERSONA_ROLES[0];

  return (
    <section
      aria-label="Gemini Multi-Turn Graph Assistant"
      className="bg-white dark:bg-[#1e293b] border-b border-slate-200 dark:border-slate-700/80 px-4 py-3 shrink-0"
    >
      <div className="flex flex-col gap-2.5 max-w-[1600px] mx-auto">
        {/* Assistant Header: Role Selector & Thread Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Gemini Graph Chat
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>Role:</span>
              <select
                value={personaRole}
                onChange={(e) => setPersonaRole(e.target.value as ChatPersonaRole)}
                className="bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500 cursor-pointer"
              >
                {PERSONA_ROLES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="hidden lg:inline text-slate-500 dark:text-slate-400 truncate">
              {activePersonaObj.description}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeResult && (
              <button
                type="button"
                onClick={onClearResult}
                className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white border border-slate-300 dark:border-slate-700 rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                Clear Highlight
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearThread}
                className="flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 border border-slate-300 dark:border-slate-700 rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                Clear Chat ({messages.length})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer"
              title="Collapse AI Assistant"
              aria-label="Collapse AI Assistant"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Multi-Turn Conversation Thread */}
        {messages.length > 0 && (
          <div className="max-h-60 overflow-y-auto bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/90 rounded-md p-3 space-y-3">
            {messages.map((msg) => {
              if (msg.sender === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-2xl bg-sky-600 dark:bg-sky-500/20 border border-sky-600 dark:border-sky-500/40 text-white dark:text-sky-100 rounded-md px-3.5 py-2 text-xs">
                      <div className="flex items-center justify-between gap-4 text-[10.5px] opacity-80 mb-0.5">
                        <span className="font-medium">You</span>
                        <span className="font-mono tabular-nums">{msg.timestamp}</span>
                      </div>
                      <p className="leading-relaxed">{msg.text}</p>
                    </div>
                  </div>
                );
              }

              const roleLabel =
                PERSONA_ROLES.find((p) => p.id === msg.personaRole)?.label ?? 'Gemini Assistant';
              const res = msg.result;

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="w-full max-w-4xl bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-md p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-sky-600 dark:text-sky-400">
                          {roleLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{msg.timestamp}</span>
                        {res && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {res.highlightedNodeIds.length} nodes / {res.highlightedEdgeIds.length}{' '}
                              edges
                            </span>
                          </>
                        )}
                      </div>
                      {res && res.highlightedNodeIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onResult(res)}
                          className="flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                        >
                          <Crosshair className="w-3 h-3" />
                          Highlight Subgraph
                        </button>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {msg.text}
                    </p>

                    {res && res.matchingFindings.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700/70 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                        {res.matchingFindings.map((finding, idx) => (
                          <button
                            key={`${msg.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              if (finding.edgeId) {
                                onSelectEdgeById(finding.edgeId);
                              } else if (finding.nodeIds.length > 0) {
                                onSelectNodeById(finding.nodeIds[0]);
                              }
                            }}
                            className="text-left px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0f172a] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition-colors cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-[11px] text-slate-900 dark:text-slate-100 truncate">
                                {finding.title}
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                {finding.relation} · {finding.detail}
                              </div>
                            </div>
                            <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                <Loader2 className="w-3.5 h-3.5 text-sky-500 animate-spin" />
                <span>Gemini is analyzing the knowledge graph and conversation context…</span>
              </div>
            )}
            <div ref={threadEndRef} />
          </div>
        )}

        {/* Error Display */}
        {error && (
          <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 rounded-md px-3.5 py-2 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-rose-600 dark:text-rose-300 hover:text-rose-900 dark:hover:text-white cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Multi-Turn Prompt Input */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                messages.length === 0
                  ? 'Ask a question about the knowledge graph, e.g. Which studies show upregulated root genes under spaceflight?'
                  : 'Ask a follow-up question, e.g. Which of those genes are conserved in tomato OSD-313?'
              }
              className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400 transition-colors"
              disabled={loading}
            />
          </div>
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="flex items-center gap-1.5 px-4 py-2 bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white dark:text-slate-950 font-semibold text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Sending
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                Send
              </>
            )}
          </button>
        </form>

        {/* Suggested Starter Queries (shown before first message) */}
        {messages.length === 0 && !loading && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="text-slate-500">Try asking:</span>
            {EXAMPLE_QUESTIONS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => submitQuery(sample)}
                className="text-left text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-300 underline decoration-slate-300 dark:decoration-slate-600 hover:decoration-sky-500 dark:hover:decoration-sky-400 underline-offset-4 transition-colors cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

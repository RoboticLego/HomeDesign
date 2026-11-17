import React, { useEffect, useRef, useState } from 'react';
import { FileText, Loader2, Mic, Paperclip, Send, Square, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { uploadFile } from '../../lib/upload';

interface Note {
  id: string;
  body: string;
  created_at: string;
  author_name: string;
  author_role: string;
  mine: boolean;
  fileUrl: string | null;
  file_type: string | null;
  file_name: string | null;
  audioUrl: string | null;
  audio_seconds: string | null;
  transcript: string | null;
  transcript_status: 'pending' | 'processing' | 'done' | 'failed' | null;
}

interface Props {
  briefId: string;
  /** Retailer side: which designer's thread. Designers leave it out (their own thread). */
  designerId?: string;
  title?: string;
  emptyText?: string;
}

const MAX_RECORD_S = 300;

function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
}

const time = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Private chat between a retailer and one designer about a brief: text, files and voice notes. */
export const ProjectChat: React.FC<Props> = ({ briefId, designerId, title = 'Messages', emptyText = 'No messages yet.' }) => {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [audio, setAudio] = useState<{ blob: Blob; seconds: number; url: string } | null>(null);
  const [recording, setRecording] = useState<{ started: number; elapsed: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const qs = designerId ? `?designerId=${designerId}` : '';

  const load = () =>
    api<Note[]>(`/briefs/${briefId}/notes${qs}`)
      .then((n) => {
        setNotes(n);
        // Opening a thread marks it read; let the top-bar badge refresh now.
        window.dispatchEvent(new Event('shopdesign:notes-read'));
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    setNotes(null);
    load();
    // Poll faster while a transcript is on its way.
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [briefId, designerId]);

  useEffect(() => {
    if (!notes?.some((n) => n.transcript_status === 'pending' || n.transcript_status === 'processing')) return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [notes]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [notes?.length]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => {
      const elapsed = (Date.now() - recording.started) / 1000;
      setRecording((r) => (r ? { ...r, elapsed } : r));
      if (elapsed >= MAX_RECORD_S) recorder.current?.stop();
    }, 250);
    return () => clearInterval(t);
  }, [recording?.started]);

  const startRecording = async () => {
    setError(null);
    const mimeType = pickMime();
    if (!mimeType || !navigator.mediaDevices?.getUserMedia) return setError('This browser cannot record audio.');
    try {
      // Recording only starts when the person presses the mic; the browser asks for permission first.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      const started = Date.now();
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
        setRecording(null);
        if (blob.size > 0) setAudio({ blob, seconds: Math.round((Date.now() - started) / 100) / 10, url: URL.createObjectURL(blob) });
      };
      rec.start(1000);
      recorder.current = rec;
      setRecording({ started, elapsed: 0 });
    } catch {
      setError('Microphone access was blocked. Allow it in your browser settings to record voice notes.');
    }
  };

  const clearDraft = () => {
    if (audio) URL.revokeObjectURL(audio.url);
    setAudio(null);
    setFile(null);
    setText('');
  };

  const send = async () => {
    if (!text.trim() && !file && !audio) return;
    setSending(true);
    setError(null);
    try {
      const scope = { briefId };
      const fileId = file ? (await uploadFile('attachment', scope, file, file.name)).id : undefined;
      const audioFileId = audio ? (await uploadFile('voice', scope, audio.blob)).id : undefined;
      await api(`/briefs/${briefId}/notes`, {
        designerId,
        body: text.trim(),
        fileId,
        audioFileId,
        audioSeconds: audio ? Math.max(0.1, audio.seconds) : undefined,
      });
      clearDraft();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl flex flex-col" aria-label={title}>
      <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">{title}</h2>
      <div ref={listRef} className="flex-1 max-h-[28rem] min-h-40 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
        {notes === null ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : notes.length === 0 ? (
          <p className="text-sm text-slate-500">{emptyText}</p>
        ) : (
          notes.map((n) => (
            <div key={n.id} className={`flex ${n.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${n.mine ? 'bg-blue-600 text-white rounded-br-md' : 'bg-slate-100 text-slate-900 rounded-bl-md'}`}>
                {!n.mine && <p className="text-xs font-medium text-slate-500 mb-0.5">{n.author_name}</p>}
                {n.body && <p className="whitespace-pre-wrap break-words">{n.body}</p>}
                {n.fileUrl && (n.file_type?.startsWith('image/') ? (
                  <a href={n.fileUrl} target="_blank" rel="noopener noreferrer" className="block mt-2">
                    <img src={n.fileUrl} alt={n.file_name ?? 'Attached image'} className="max-h-48 rounded-lg border border-black/10" />
                  </a>
                ) : (
                  <a href={n.fileUrl} target="_blank" rel="noopener noreferrer" className={`mt-2 inline-flex items-center gap-1.5 underline ${n.mine ? 'text-white' : 'text-blue-700'}`}>
                    <FileText className="w-4 h-4" aria-hidden /> {n.file_name ?? 'Attachment'}
                  </a>
                ))}
                {n.audioUrl && (
                  <div className="mt-1.5 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <audio controls preload="none" src={n.audioUrl} className="w-56 max-w-full h-9" aria-label={`Voice note${n.audio_seconds ? `, ${mmss(Number(n.audio_seconds))}` : ''}`} />
                      {/* Browser recordings often lack a duration header, so show the length we stored. */}
                      {n.audio_seconds && <span className={`text-xs tabular-nums ${n.mine ? 'text-blue-100' : 'text-slate-500'}`}>{mmss(Number(n.audio_seconds))}</span>}
                    </div>
                    {n.transcript_status === 'done' && n.transcript && (
                      <p className={`text-xs italic ${n.mine ? 'text-blue-100' : 'text-slate-600'}`}>“{n.transcript}”</p>
                    )}
                    {(n.transcript_status === 'pending' || n.transcript_status === 'processing') && (
                      <p className={`text-xs inline-flex items-center gap-1 ${n.mine ? 'text-blue-100' : 'text-slate-500'}`}><Loader2 className="w-3 h-3 animate-spin" aria-hidden /> Transcribing…</p>
                    )}
                    {n.transcript_status === 'failed' && <p className={`text-xs ${n.mine ? 'text-blue-100' : 'text-slate-500'}`}>Transcript unavailable</p>}
                  </div>
                )}
                <p className={`mt-1 text-[11px] ${n.mine ? 'text-blue-100' : 'text-slate-400'}`}>{time(n.created_at)}</p>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="border-t border-slate-200 p-3 space-y-2">
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        {(file || audio) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {file && (
              <span className="inline-flex items-center gap-1.5 px-2 py-1 bg-slate-100 rounded-md">
                <Paperclip className="w-3.5 h-3.5" aria-hidden /> {file.name}
                <button type="button" aria-label="Remove attachment" onClick={() => setFile(null)}><X className="w-3.5 h-3.5" /></button>
              </span>
            )}
            {audio && (
              <span className="inline-flex items-center gap-2 px-2 py-1 bg-slate-100 rounded-md">
                <audio controls src={audio.url} className="h-8 w-48" aria-label="Your recording" />
                <button type="button" aria-label="Discard recording" onClick={() => { URL.revokeObjectURL(audio.url); setAudio(null); }}><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            )}
          </div>
        )}
        {recording ? (
          <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-red-50 text-sm text-red-800" role="status">
            <span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden /> Recording {mmss(recording.elapsed)} / {mmss(MAX_RECORD_S)}</span>
            <button type="button" onClick={() => recorder.current?.stop()} className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-red-200 rounded-md">
              <Square className="w-3 h-3" aria-hidden /> Stop
            </button>
          </div>
        ) : (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <label className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer rounded-md focus-within:ring-2 focus-within:ring-blue-600" title="Attach an image or PDF">
              <Paperclip className="w-5 h-5" aria-hidden />
              <span className="sr-only">Attach an image or PDF</span>
              <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
            </label>
            <button type="button" onClick={startRecording} className="p-2 text-slate-500 hover:text-slate-900 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600" aria-label="Record a voice note" title="Record a voice note">
              <Mic className="w-5 h-5" aria-hidden />
            </button>
            <textarea
              aria-label="Message"
              rows={1}
              maxLength={5000}
              placeholder="Write a message…"
              className="flex-1 min-w-0 resize-none px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 max-h-32"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button
              type="submit"
              disabled={sending || (!text.trim() && !file && !audio)}
              className="p-2.5 text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded-lg"
              aria-label="Send"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Send className="w-4 h-4" aria-hidden />}
            </button>
          </form>
        )}
      </div>
    </section>
  );
};

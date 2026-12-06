import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Download,
  FileText,
  Forward,
  Image as ImageIcon,
  Mic,
  MoreVertical,
  Paperclip,
  RefreshCw,
  Reply,
  Send,
  ShieldCheck,
  Smile,
  Sparkles,
  Square,
  Sticker,
  Timer,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { api, downloadAuthorizedMedia } from '../lib/api';
import { computeSafetyFingerprint } from '../lib/crypto';
import {
  formatPhotoFileSize,
  formatPhotoFormatLabel,
  inspectPhotoFile,
  isSupportedPhotoFile,
  optimizePhotoForStandard,
  type InspectedPhoto,
  type PreparedStandardPhoto,
} from '../lib/imageProcessor';
import {
  DISAPPEARING_OPTIONS,
  EMOJI_PALETTE,
  STICKER_PACK,
  type MediaQuality,
  type MessageItem,
  type PublicUser,
  type SelfUser,
} from '../types';
import { formatShortTime } from './HomeScreen';
import { SecureMedia, UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface ChatScreenProps {
  currentUser: SelfUser;
  conversationId: string;
  peer: PublicUser;
  disappearingSeconds: number;
  messages: MessageItem[];
  isPeerTyping: boolean;
  friends: PublicUser[];
  onBack: () => void;
  onSendMessage: (payload: {
    type: MessageItem['type'];
    content?: string;
    mediaUrl?: string | null;
    mediaName?: string | null;
    mediaMime?: string | null;
    mediaSize?: number | null;
    mediaQuality?: MediaQuality | null;
    mediaWidth?: number | null;
    mediaHeight?: number | null;
    replyToId?: string | null;
    forwardedFrom?: string | null;
  }) => Promise<void>;
  onDeleteMessage: (messageId: string, scope: 'me' | 'everyone') => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  onDisappearingChange: (seconds: number) => Promise<void>;
  onForwardMessage: (targetFriendId: string, msg: MessageItem) => Promise<void>;
  onBlockPeer: (peerId: string) => Promise<void>;
  onViewPeerProfile?: (peerId: string) => void;
}

export function ChatScreen({
  currentUser,
  conversationId,
  peer,
  disappearingSeconds,
  messages,
  isPeerTyping,
  friends,
  onBack,
  onSendMessage,
  onDeleteMessage,
  onTypingChange,
  onDisappearingChange,
  onForwardMessage,
  onBlockPeer,
  onViewPeerProfile,
}: ChatScreenProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState('');
  const [lightboxData, setLightboxData] = useState<{ message: MessageItem; objectUrl: string } | null>(null);
  const [downloadingOriginal, setDownloadingOriginal] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<MessageItem | null>(null);
  const [actionMsg, setActionMsg] = useState<MessageItem | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [attachmentProgress, setAttachmentProgress] = useState<number | null>(null);
  const [failedAttachment, setFailedAttachment] = useState<{
    file: File | Blob;
    fileName: string;
    mimeType: string;
    replyToId: string | null;
    forcedType?: MessageItem['type'];
  } | null>(null);

  // Photo preview + HD / Standard quality composer state
  const [pendingPhoto, setPendingPhoto] = useState<InspectedPhoto | null>(null);
  const [photoQuality, setPhotoQuality] = useState<MediaQuality>('standard');
  const [standardEstimate, setStandardEstimate] = useState<PreparedStandardPhoto | null>(null);
  const [estimatingStandard, setEstimatingStandard] = useState(false);
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState<number | null>(null);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const photoUploadAbortRef = useRef<(() => void) | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const messageRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [jumpNotice, setJumpNotice] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, conversationId]);

  useEffect(() => {
    setReplyTo(null);
    setActionMsg(null);
    setShowEmoji(false);
    setShowStickers(false);
    setShowTimerMenu(false);
    setShowMoreMenu(false);
    setUploadError(null);
    setFailedAttachment(null);
    setAttachmentProgress(null);
    setDownloadError(null);
    setHighlightedMsgId(null);
    setJumpNotice(null);
  }, [conversationId]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const activateReplyTo = (msg: MessageItem) => {
    if (msg.deletedForAll) return;
    setReplyTo(msg);
    window.setTimeout(() => {
      textInputRef.current?.focus();
    }, 40);
  };

  const jumpToMessage = (targetId: string) => {
    const el = messageRowRefs.current.get(targetId);
    if (!el) {
      setJumpNotice('Original message is no longer available in this chat view.');
      window.setTimeout(() => setJumpNotice(null), 2400);
      return;
    }
    setJumpNotice(null);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === targetId ? null : prev));
    }, 1800);
  };

  useEffect(() => {
    if (!pendingPhoto) {
      setStandardEstimate(null);
      setEstimatingStandard(false);
      return;
    }
    let active = true;
    setEstimatingStandard(true);
    setStandardEstimate(null);
    optimizePhotoForStandard(pendingPhoto)
      .then((res) => {
        if (active) setStandardEstimate(res);
      })
      .catch(() => {
        if (active) setStandardEstimate(null);
      })
      .finally(() => {
        if (active) setEstimatingStandard(false);
      });
    return () => {
      active = false;
      URL.revokeObjectURL(pendingPhoto.previewUrl);
    };
  }, [pendingPhoto]);

  useEffect(() => {
    if (!showVerifyModal) return;
    computeSafetyFingerprint(currentUser.publicKeyJwk, peer.publicKeyJwk, currentUser.id, peer.id).then(
      setSafetyNumber
    );
  }, [showVerifyModal, currentUser.publicKeyJwk, peer.publicKeyJwk, currentUser.id, peer.id]);

  const handleTextChange = (val: string) => {
    setText(val);
    onTypingChange(val.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      onTypingChange(false);
    }, 2000);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    setUploadError(null);
    try {
      await onSendMessage({
        type: 'text',
        content: clean,
        replyToId: replyTo?.id ?? null,
      });
      setText('');
      setReplyTo(null);
      setShowEmoji(false);
      onTypingChange(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    setShowStickers(false);
    setSending(true);
    try {
      await onSendMessage({
        type: 'sticker',
        content: stickerId,
        replyToId: replyTo?.id ?? null,
      });
      setReplyTo(null);
    } finally {
      setSending(false);
    }
  };

  const openPhotoPreviewComposer = async (file: File) => {
    setUploadError(null);
    setPhotoUploadError(null);
    setPhotoUploadProgress(null);
    try {
      const inspected = await inspectPhotoFile(file);
      setPhotoQuality('standard');
      setPhotoCaption('');
      setPendingPhoto(inspected);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to open selected photo.');
    }
  };

  const closePhotoPreviewComposer = () => {
    if (photoUploading) {
      photoUploadAbortRef.current?.();
      photoUploadAbortRef.current = null;
      setPhotoUploading(false);
    }
    setPhotoUploadProgress(null);
    setPhotoUploadError(null);
    setPhotoCaption('');
    setPendingPhoto(null);
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto || photoUploading) return;
    setPhotoUploading(true);
    setPhotoUploadError(null);
    setPhotoUploadProgress(0);
    try {
      let uploadBlob: Blob | File = pendingPhoto.file;
      let uploadName = pendingPhoto.fileName;
      let uploadMime = pendingPhoto.mimeType;
      let uploadWidth = pendingPhoto.width;
      let uploadHeight = pendingPhoto.height;

      if (photoQuality === 'standard') {
        const prepared = standardEstimate ?? (await optimizePhotoForStandard(pendingPhoto));
        uploadBlob = prepared.blob;
        uploadName = prepared.fileName;
        uploadMime = prepared.mimeType;
        uploadWidth = prepared.width;
        uploadHeight = prepared.height;
      }

      const uploaded = await api.uploadMediaWithProgress(uploadBlob, {
        fileName: uploadName,
        mimeType: uploadMime,
        quality: photoQuality,
        width: uploadWidth,
        height: uploadHeight,
        onProgress: (pct) => setPhotoUploadProgress(pct),
        onAbortHandle: (abortFn) => {
          photoUploadAbortRef.current = abortFn;
        },
      });

      await onSendMessage({
        type: 'image',
        content: photoCaption.trim(),
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.mediaName,
        mediaMime: uploaded.mediaMime,
        mediaSize: uploaded.mediaSize,
        mediaQuality: uploaded.mediaQuality,
        mediaWidth: uploaded.mediaWidth,
        mediaHeight: uploaded.mediaHeight,
        replyToId: replyTo?.id ?? null,
      });

      photoUploadAbortRef.current = null;
      setReplyTo(null);
      setPhotoUploading(false);
      setPhotoUploadProgress(null);
      setPhotoCaption('');
      setPendingPhoto(null);
    } catch (err) {
      photoUploadAbortRef.current = null;
      setPhotoUploading(false);
      setPhotoUploadProgress(null);
      setPhotoUploadError(err instanceof Error ? err.message : 'Photo upload failed. Please retry.');
    }
  };

  const uploadNonPhotoAttachment = async (payload: {
    file: File | Blob;
    fileName: string;
    mimeType: string;
    replyToId: string | null;
    forcedType?: MessageItem['type'];
  }) => {
    setUploadError(null);
    setFailedAttachment(null);
    setSending(true);
    setAttachmentProgress(0);
    try {
      const uploaded = await api.uploadMediaWithProgress(payload.file, {
        fileName: payload.fileName,
        mimeType: payload.mimeType,
        onProgress: (pct) => setAttachmentProgress(pct),
      });
      await onSendMessage({
        type: payload.forcedType ?? uploaded.category,
        content: '',
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.mediaName,
        mediaMime: uploaded.mediaMime,
        mediaSize: uploaded.mediaSize,
        mediaQuality: uploaded.mediaQuality,
        mediaWidth: uploaded.mediaWidth,
        mediaHeight: uploaded.mediaHeight,
        replyToId: payload.replyToId,
      });
      setReplyTo(null);
    } catch (err) {
      setFailedAttachment(payload);
      setUploadError(err instanceof Error ? err.message : 'Attachment upload failed.');
    } finally {
      setSending(false);
      setAttachmentProgress(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (isSupportedPhotoFile(file) || (file.type.startsWith('image/') && file.type !== 'image/gif')) {
      await openPhotoPreviewComposer(file);
      return;
    }

    await uploadNonPhotoAttachment({
      file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      replyToId: replyTo?.id ?? null,
    });
  };

  const startVoiceRecording = async () => {
    setUploadError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setUploadError('Microphone access is needed to record voice messages.');
    }
  };

  const cancelVoiceRecording = () => {
    if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
      };
      rec.stop();
    }
    audioChunksRef.current = [];
    setRecording(false);
    setRecordSeconds(0);
  };

  const sendVoiceRecording = () => {
    if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    const rec = mediaRecorderRef.current;
    if (!rec) return;

    rec.onstop = async () => {
      rec.stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(audioChunksRef.current, { type: rec.mimeType || 'audio/webm' });
      audioChunksRef.current = [];
      setRecording(false);
      setRecordSeconds(0);
      if (blob.size === 0) return;

      const fileName = `voice-${Date.now()}.webm`;
      const mimeType = blob.type || 'audio/webm';
      await uploadNonPhotoAttachment({
        file: blob,
        fileName,
        mimeType,
        replyToId: replyTo?.id ?? null,
        forcedType: 'voice',
      });
    };

    if (rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const peerStatusText = isPeerTyping
    ? 'Typing…'
    : peer.isOnline
    ? 'Online'
    : peer.lastSeenAt
    ? `Last seen ${formatShortTime(peer.lastSeenAt)}`
    : 'Status private';

  return (
    <div className="flex flex-col h-full bg-[#07070A] relative">
      {/* Chat Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3 sm:px-5 h-16 bg-[#0B0B10]/95 backdrop-blur-md border-b border-white/[0.07] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="lg:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onViewPeerProfile?.(peer.id)}
            className="flex items-center gap-2.5 min-w-0 text-left rounded-xl py-1 px-1.5 -mx-1.5 hover:bg-white/[0.04] transition-colors"
          >
            <UserAvatar src={peer.avatarUrl} name={peer.displayName} size="sm" isOnline={peer.isOnline} showPresence />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                <span className="truncate">{peer.displayName}</span>
                {peer.isVerified && <VerifiedBadge size="xs" />}
                {peer.isFounder && <FounderBadge compact />}
              </div>
              <div
                className={`text-xs truncate ${
                  isPeerTyping ? 'text-violet-400 font-medium' : peer.isOnline ? 'text-emerald-400' : 'text-zinc-400'
                }`}
              >
                {peerStatusText}
                {disappearingSeconds > 0 ? ` · Auto-clear ${DISAPPEARING_OPTIONS.find((d) => d.seconds === disappearingSeconds)?.label ?? ''}` : ''}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            type="button"
            onClick={() => {
              setShowTimerMenu((v) => !v);
              setShowMoreMenu(false);
            }}
            aria-label="Disappearing messages timer"
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
              disappearingSeconds > 0
                ? 'text-violet-300 bg-violet-600/20'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Timer className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowVerifyModal(true)}
            aria-label="Verify security protocol"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <ShieldCheck className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowMoreMenu((v) => !v);
              setShowTimerMenu(false);
            }}
            aria-label="Conversation options"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {showTimerMenu && (
            <div className="absolute right-12 top-14 w-52 rounded-2xl bg-[#14141D] border border-white/10 shadow-2xl p-2 z-30">
              <div className="px-3 py-1.5 text-xs font-semibold text-zinc-400">Disappearing Messages</div>
              {DISAPPEARING_OPTIONS.map((opt) => (
                <button
                  key={opt.seconds}
                  type="button"
                  onClick={async () => {
                    setShowTimerMenu(false);
                    await onDisappearingChange(opt.seconds);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between ${
                    disappearingSeconds === opt.seconds
                      ? 'bg-violet-600/25 text-white font-semibold'
                      : 'text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{opt.label}</span>
                  {disappearingSeconds === opt.seconds && <Check className="w-3.5 h-3.5 text-violet-300" />}
                </button>
              ))}
            </div>
          )}

          {showMoreMenu && (
            <div className="absolute right-0 top-14 w-48 rounded-2xl bg-[#14141D] border border-white/10 shadow-2xl p-2 z-30">
              <button
                type="button"
                onClick={async () => {
                  setShowMoreMenu(false);
                  await onBlockPeer(peer.id);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
              >
                <Ban className="w-4 h-4" />
                Block {peer.displayName}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6 py-4 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-2">
            <UserAvatar src={peer.avatarUrl} name={peer.displayName} size="lg" />
            <div className="text-base font-semibold text-white pt-2">{peer.displayName}</div>
            <div className="text-xs text-zinc-400 max-w-xs leading-relaxed">
              You and @{peer.username} are connected on CHATX. Send a message, photo, voice note, or sticker to begin.
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.senderId === currentUser.id;
            const isHighlighted = highlightedMsgId === msg.id;
            const stickerData =
              msg.type === 'sticker' ? STICKER_PACK.find((s) => s.id === msg.content) ?? STICKER_PACK[0] : null;

            return (
              <SwipeableMessageRow
                key={msg.id}
                disabled={msg.deletedForAll}
                isHighlighted={isHighlighted}
                rowRef={(el) => {
                  if (el) messageRowRefs.current.set(msg.id, el);
                  else messageRowRefs.current.delete(msg.id);
                }}
                onSwipeReply={() => activateReplyTo(msg)}
              >
                <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} group`}>
                  <div className={`flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%] ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                    {/* Message Bubble */}
                    <div
                      onClick={() => !msg.deletedForAll && setActionMsg(actionMsg?.id === msg.id ? null : msg)}
                      className={`cursor-pointer transition-colors ${
                        msg.type === 'sticker' && !msg.deletedForAll
                          ? 'p-1'
                          : isOwn
                          ? 'rounded-2xl rounded-tr-md bg-violet-600 text-white px-3.5 py-2.5'
                          : 'rounded-2xl rounded-tl-md bg-[#14141D] border border-white/[0.08] text-zinc-100 px-3.5 py-2.5'
                      }`}
                    >
                      {msg.deletedForAll ? (
                        <span className="text-xs italic text-zinc-300/80">Message deleted</span>
                      ) : (
                        <div className="space-y-1.5">
                          {msg.forwardedFrom && (
                            <div className="text-[11px] text-white/70 flex items-center gap-1">
                              <Forward className="w-3 h-3" />
                              Forwarded
                            </div>
                          )}

                          {msg.replyPreview && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                jumpToMessage(msg.replyPreview!.id);
                              }}
                              className={`w-full text-left rounded-xl px-2.5 py-1.5 text-xs border-l-2 transition-colors ${
                                isOwn
                                  ? 'bg-black/25 hover:bg-black/35 border-white/80'
                                  : 'bg-black/35 hover:bg-black/50 border-violet-400'
                              }`}
                            >
                              <div className="font-semibold text-violet-200 text-[11px] truncate">
                                {msg.replyPreview.senderId === currentUser.id ? 'You' : peer.displayName}
                              </div>
                              <div className="text-white/80 truncate max-w-[240px] flex items-center gap-1.5 mt-0.5">
                                <ReplyTypeIcon type={msg.replyPreview.type} deletedForAll={msg.replyPreview.deletedForAll} />
                                <span className="truncate">{formatReplySnippet(msg.replyPreview)}</span>
                              </div>
                            </button>
                          )}

                          {msg.type === 'sticker' && stickerData ? (
                            <div
                              className={`w-28 h-28 rounded-3xl bg-gradient-to-br ${stickerData.accent} flex flex-col items-center justify-center shadow-lg border border-white/15`}
                            >
                              <span className="text-4xl">{stickerData.glyph}</span>
                              <span className="text-[11px] font-semibold text-white mt-1">{stickerData.label}</span>
                            </div>
                          ) : null}

                          {msg.mediaUrl && (msg.type === 'image' || msg.type === 'video' || msg.type === 'voice' || msg.type === 'file') ? (
                            <SecureMedia
                              mediaUrl={msg.mediaUrl}
                              mediaName={msg.mediaName}
                              mediaSize={msg.mediaSize}
                              mediaQuality={msg.mediaQuality}
                              mediaWidth={msg.mediaWidth}
                              mediaHeight={msg.mediaHeight}
                              kind={msg.type}
                              isOwn={isOwn}
                              onImageClick={(url) => {
                                setDownloadError(null);
                                setLightboxData({ message: msg, objectUrl: url });
                              }}
                            />
                          ) : null}

                          {(msg.type === 'text' || msg.type === 'image') && msg.content && (
                            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words pt-0.5">{msg.content}</p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Quick Hover Actions (Desktop) */}
                    {!msg.deletedForAll && (
                      <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => activateReplyTo(msg)}
                          aria-label="Reply"
                          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setForwardMsg(msg)}
                          aria-label="Forward"
                          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
                        >
                          <Forward className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActionMsg(msg)}
                          aria-label="Delete"
                          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-red-300 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Metadata row */}
                  <div className="flex items-center gap-1.5 mt-1 px-1 text-[11px] text-zinc-500 tabular-nums">
                    <span>{formatShortTime(msg.createdAt)}</span>
                    {msg.expiresAt && !msg.deletedForAll && <span>· Ephemeral</span>}
                    {isOwn && !msg.deletedForAll && (
                      <span className="inline-flex items-center text-violet-400" title={msg.readAt ? 'Read' : 'Sent'}>
                        {msg.readAt ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-zinc-500" />}
                      </span>
                    )}
                  </div>
                </div>
              </SwipeableMessageRow>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Jump to original unavailable notice */}
      {jumpNotice && (
        <div className="mx-4 mb-2 rounded-xl bg-[#14141D] border border-white/10 px-3.5 py-2 text-xs text-zinc-300 flex items-center justify-between gap-2">
          <span>{jumpNotice}</span>
          <button type="button" onClick={() => setJumpNotice(null)} className="text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Non-photo attachment upload progress */}
      {attachmentProgress !== null && (
        <div className="mx-4 mb-2 rounded-xl bg-[#14141D] border border-violet-500/30 px-3.5 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-200">
            <span>Uploading attachment…</span>
            <span className="tabular-nums font-medium text-violet-300">{attachmentProgress}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-violet-500 transition-all duration-150"
              style={{ width: `${attachmentProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Upload / Mic error toast with Retry */}
      {uploadError && (
        <div className="mx-4 mb-2 rounded-xl bg-red-500/15 border border-red-500/30 px-3.5 py-2 text-xs text-red-200 flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1">{uploadError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {failedAttachment && (
              <button
                type="button"
                onClick={() => uploadNonPhotoAttachment(failedAttachment)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/25 hover:bg-red-500/35 text-white font-semibold transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setFailedAttachment(null);
              }}
              className="text-red-200 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Reply Banner */}
      {replyTo && (
        <div className="mx-3 sm:mx-5 mb-2 rounded-2xl bg-[#14141D] border border-violet-500/35 border-l-4 border-l-violet-500 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-violet-600/20 text-violet-300 flex items-center justify-center shrink-0">
              <Reply className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-violet-300 truncate">
                Replying to {replyTo.senderId === currentUser.id ? 'yourself' : peer.displayName}
              </div>
              <div className="text-xs text-zinc-300 truncate flex items-center gap-1.5 mt-0.5">
                <ReplyTypeIcon type={replyTo.type} deletedForAll={replyTo.deletedForAll} />
                <span className="truncate">{formatReplySnippet(replyTo)}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Emoji / Sticker Popovers */}
      {showEmoji && (
        <div className="mx-3 sm:mx-5 mb-2 rounded-2xl bg-[#14141D] border border-white/10 p-3 grid grid-cols-8 gap-1.5 max-w-sm">
          {EMOJI_PALETTE.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => handleTextChange(text + em)}
              className="h-10 rounded-xl hover:bg-white/[0.08] text-xl flex items-center justify-center"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {showStickers && (
        <div className="mx-3 sm:mx-5 mb-2 rounded-2xl bg-[#14141D] border border-white/10 p-3 grid grid-cols-3 sm:grid-cols-6 gap-2">
          {STICKER_PACK.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => handleSendSticker(st.id)}
              className={`rounded-2xl bg-gradient-to-br ${st.accent} p-2.5 flex flex-col items-center justify-center hover:scale-[1.03] transition-transform`}
            >
              <span className="text-2xl">{st.glyph}</span>
              <span className="text-[11px] font-semibold text-white mt-0.5">{st.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Composer Bar */}
      <div className="sticky bottom-0 z-20 px-3 sm:px-5 py-3 bg-[#0B0B10]/95 backdrop-blur-md border-t border-white/[0.07] shrink-0">
        {recording ? (
          <div className="flex items-center justify-between gap-3 h-11 px-3 rounded-2xl bg-violet-600/20 border border-violet-500/35">
            <div className="flex items-center gap-2.5 text-sm font-medium text-white tabular-nums">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              Recording voice · {Math.floor(recordSeconds / 60)}:{(recordSeconds % 60).toString().padStart(2, '0')}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelVoiceRecording}
                className="h-9 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={sendVoiceRecording}
                className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Send Voice
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendText} className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setShowEmoji((v) => !v);
                setShowStickers(false);
              }}
              aria-label="Emoji picker"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
            >
              <Smile className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowStickers((v) => !v);
                setShowEmoji(false);
              }}
              aria-label="Sticker picker"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
            >
              <Sticker className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image, video, or document"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
            >
              <Paperclip className="w-5 h-5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf,text/plain,application/zip,.docx,.xlsx"
              onChange={handleFileUpload}
              className="hidden"
            />

            <input
              ref={textInputRef}
              type="text"
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items ?? []);
                const imageItem = items.find((it) => it.kind === 'file' && it.type.startsWith('image/'));
                const pastedFile = imageItem?.getAsFile();
                if (pastedFile && isSupportedPhotoFile(pastedFile)) {
                  e.preventDefault();
                  openPhotoPreviewComposer(pastedFile);
                }
              }}
              placeholder={`Message ${peer.displayName}…`}
              className="flex-1 min-w-0 h-11 rounded-2xl bg-[#14141D] border border-white/10 px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
            />

            {text.trim().length === 0 ? (
              <button
                type="button"
                onClick={startVoiceRecording}
                aria-label="Record voice message"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-violet-600 text-zinc-200 hover:text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Mic className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={sending}
                aria-label="Send message"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>

      {/* Message Action Sheet (Mobile + Delete Scope) */}
      {actionMsg && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#14141D] border border-white/10 p-5 space-y-2">
            <div className="text-xs font-semibold text-zinc-400 mb-2">Message Actions</div>
            <button
              type="button"
              onClick={() => {
                const msg = actionMsg;
                setActionMsg(null);
                activateReplyTo(msg);
              }}
              className="w-full h-11 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] px-4 text-sm text-white flex items-center gap-3"
            >
              <Reply className="w-4 h-4 text-violet-400" />
              Reply
            </button>
            <button
              type="button"
              onClick={() => {
                setForwardMsg(actionMsg);
                setActionMsg(null);
              }}
              className="w-full h-11 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] px-4 text-sm text-white flex items-center gap-3"
            >
              <Forward className="w-4 h-4 text-violet-400" />
              Forward to Friend
            </button>
            <button
              type="button"
              onClick={async () => {
                const id = actionMsg.id;
                setActionMsg(null);
                await onDeleteMessage(id, 'me');
              }}
              className="w-full h-11 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] px-4 text-sm text-zinc-200 flex items-center gap-3"
            >
              <Trash2 className="w-4 h-4 text-zinc-400" />
              Delete for Me
            </button>
            {actionMsg.senderId === currentUser.id && (
              <button
                type="button"
                onClick={async () => {
                  const id = actionMsg.id;
                  setActionMsg(null);
                  await onDeleteMessage(id, 'everyone');
                }}
                className="w-full h-11 rounded-xl bg-red-500/15 hover:bg-red-500/25 px-4 text-sm text-red-200 flex items-center gap-3"
              >
                <Trash2 className="w-4 h-4" />
                Delete for Everyone
              </button>
            )}
            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="w-full h-11 rounded-xl bg-transparent text-zinc-400 hover:text-white text-sm font-medium mt-1"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Forward Message Picker Modal */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#14141D] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Forward to Friend</h3>
              <button
                type="button"
                onClick={() => setForwardMsg(null)}
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
              {friends
                .filter((f) => f.id !== peer.id)
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={async () => {
                      const target = f.id;
                      const m = forwardMsg;
                      setForwardMsg(null);
                      await onForwardMessage(target, m);
                    }}
                    className="w-full flex items-center gap-3 py-3 px-2 rounded-xl hover:bg-white/[0.05] text-left"
                  >
                    <UserAvatar src={f.avatarUrl} name={f.displayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white truncate">{f.displayName}</div>
                      <div className="text-xs text-zinc-400 truncate">@{f.username}</div>
                    </div>
                    <Send className="w-4 h-4 text-violet-400" />
                  </button>
                ))}
              {friends.filter((f) => f.id !== peer.id).length === 0 && (
                <div className="py-6 text-center text-xs text-zinc-400">No other approved friends to forward to.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Security Verification Modal */}
      {showVerifyModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#14141D] border border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-base font-bold text-white">
                <ShieldCheck className="w-5 h-5 text-violet-400" />
                Verification Protocol
              </div>
              <button
                type="button"
                onClick={() => setShowVerifyModal(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Compare this SHA-256 session safety fingerprint derived from your and {peer.displayName}&apos;s WebCrypto
              ECDH P-256 public keys. Server-relayed messages remain access-controlled to approved friends only.
            </p>
            <div className="rounded-2xl bg-[#07070A] border border-white/10 p-4 font-mono text-xs text-violet-200 leading-relaxed tracking-wider text-center select-all">
              {safetyNumber || 'Computing fingerprint…'}
            </div>
            <div className="text-[11px] text-zinc-500 text-center">
              Your ID: {currentUser.chatxId} · Peer ID: {peer.chatxId}
            </div>
          </div>
        </div>
      )}

      {/* Photo Preview & Quality Selector Modal */}
      {pendingPhoto && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#101016] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">Send Photo to {peer.displayName}</div>
                  <div className="text-[11px] text-zinc-400 truncate tabular-nums">
                    {formatPhotoFormatLabel(pendingPhoto.mimeType)} · {pendingPhoto.width} × {pendingPhoto.height} px ·{' '}
                    {formatPhotoFileSize(pendingPhoto.sizeBytes)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={closePhotoPreviewComposer}
                aria-label="Cancel photo upload"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Photo Preview */}
              <div className="relative rounded-2xl bg-[#07070A] border border-white/[0.08] flex items-center justify-center overflow-hidden max-h-[40vh]">
                <img
                  src={pendingPhoto.previewUrl}
                  alt={pendingPhoto.fileName}
                  className="max-h-[40vh] w-auto max-w-full object-contain"
                />
                {photoQuality === 'hd' && (
                  <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-md bg-black/80 backdrop-blur-md border border-violet-400/50 px-2 py-0.5 text-[11px] font-bold tracking-wider uppercase text-violet-200">
                    <Sparkles className="w-3 h-3 text-violet-300" />
                    HD · Original Quality
                  </span>
                )}
              </div>

              {/* Quality Toggle: Standard vs HD / Original */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-400">Photo Quality</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={photoUploading}
                    onClick={() => {
                      setPhotoQuality('standard');
                      setPhotoUploadError(null);
                    }}
                    className={`rounded-2xl p-3 text-left border transition-all ${
                      photoQuality === 'standard'
                        ? 'bg-violet-600/20 border-violet-500 text-white'
                        : 'bg-[#14141D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                    } disabled:opacity-60`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Standard Quality</span>
                      {photoQuality === 'standard' && <Check className="w-4 h-4 text-violet-300 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-1 leading-snug">
                      {estimatingStandard
                        ? 'Optimizing preview…'
                        : standardEstimate
                        ? `${standardEstimate.width}×${standardEstimate.height} · ${formatPhotoFileSize(
                            standardEstimate.sizeBytes
                          )}`
                        : 'Fast send, clear optimized size'}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={photoUploading}
                    onClick={() => {
                      setPhotoQuality('hd');
                      setPhotoUploadError(null);
                    }}
                    className={`rounded-2xl p-3 text-left border transition-all ${
                      photoQuality === 'hd'
                        ? 'bg-violet-600/20 border-violet-500 text-white'
                        : 'bg-[#14141D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                    } disabled:opacity-60`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        HD / Original
                        <span className="rounded px-1 py-0.5 bg-violet-500/30 border border-violet-400/40 text-[9px] font-bold text-violet-200">
                          HD
                        </span>
                      </span>
                      {photoQuality === 'hd' && <Check className="w-4 h-4 text-violet-300 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-1 leading-snug tabular-nums">
                      {pendingPhoto.width}×{pendingPhoto.height} · {formatPhotoFileSize(pendingPhoto.sizeBytes)}
                    </div>
                  </button>
                </div>
              </div>

              {/* Upload progress */}
              {photoUploading && photoUploadProgress !== null && (
                <div className="rounded-2xl bg-[#14141D] border border-violet-500/30 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-200">
                    <span>
                      Uploading {photoQuality === 'hd' ? 'original HD' : 'optimized'} photo…
                    </span>
                    <span className="tabular-nums font-semibold text-violet-300">{photoUploadProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-violet-500 transition-all duration-150"
                      style={{ width: `${photoUploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Upload failure with Retry */}
              {photoUploadError && (
                <div className="rounded-2xl bg-red-500/15 border border-red-500/30 p-3 text-xs text-red-200 flex items-center justify-between gap-3">
                  <span className="flex-1">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={handleSendPendingPhoto}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/25 hover:bg-red-500/40 text-white font-semibold shrink-0 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
              )}

              {/* Optional Caption + Send Action */}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={photoCaption}
                  disabled={photoUploading}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendPendingPhoto();
                    }
                  }}
                  placeholder="Add a caption (optional)…"
                  maxLength={1000}
                  className="flex-1 min-w-0 h-11 rounded-2xl bg-[#14141D] border border-white/10 px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 disabled:opacity-60"
                />
                {photoUploading ? (
                  <button
                    type="button"
                    onClick={closePhotoPreviewComposer}
                    className="h-11 px-4 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white shrink-0"
                  >
                    Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendPendingPhoto}
                    className="h-11 px-5 rounded-2xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white flex items-center gap-2 shrink-0 transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    {photoUploadError ? 'Retry' : 'Send'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox with Quality Metadata & Original Download */}
      {lightboxData && (
        <div
          onClick={() => setLightboxData(null)}
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col justify-between p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 max-w-5xl w-full mx-auto bg-[#101016]/90 border border-white/10 rounded-2xl px-4 py-2.5"
          >
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <span className="text-xs sm:text-sm font-semibold text-white truncate max-w-[200px] sm:max-w-xs">
                {lightboxData.message.mediaName || 'Photo'}
              </span>
              {lightboxData.message.mediaQuality === 'hd' ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-violet-600/30 border border-violet-400/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-200">
                  HD · Original
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md bg-white/[0.07] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                  Standard
                </span>
              )}
              <span className="text-[11px] text-zinc-400 tabular-nums">
                {formatPhotoFormatLabel(lightboxData.message.mediaMime)}
                {lightboxData.message.mediaWidth && lightboxData.message.mediaHeight
                  ? ` · ${lightboxData.message.mediaWidth}×${lightboxData.message.mediaHeight}`
                  : ''}
                {lightboxData.message.mediaSize ? ` · ${formatPhotoFileSize(lightboxData.message.mediaSize)}` : ''}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {lightboxData.message.mediaUrl && (
                <button
                  type="button"
                  disabled={downloadingOriginal}
                  onClick={async () => {
                    if (!lightboxData.message.mediaUrl || downloadingOriginal) return;
                    setDownloadingOriginal(true);
                    setDownloadError(null);
                    try {
                      await downloadAuthorizedMedia(
                        lightboxData.message.mediaUrl,
                        lightboxData.message.mediaName
                      );
                    } catch (err) {
                      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
                    } finally {
                      setDownloadingOriginal(false);
                    }
                  }}
                  className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingOriginal
                    ? 'Saving…'
                    : lightboxData.message.mediaQuality === 'hd'
                    ? 'Download Original'
                    : 'Download'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setLightboxData(null)}
                aria-label="Close image preview"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {downloadError && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-md mx-auto mt-2 rounded-xl bg-red-500/20 border border-red-500/40 px-3.5 py-2 text-xs text-red-200"
            >
              {downloadError}
            </div>
          )}

          <div className="flex-1 flex items-center justify-center min-h-0 py-4">
            <img
              src={lightboxData.objectUrl}
              alt={lightboxData.message.mediaName || 'Full screen preview'}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[82vh] rounded-2xl object-contain shadow-2xl"
            />
          </div>

          {lightboxData.message.content ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-2xl mx-auto text-center text-xs sm:text-sm text-zinc-200 bg-[#101016]/85 border border-white/10 rounded-xl px-4 py-2"
            >
              {lightboxData.message.content}
            </div>
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

const SWIPE_REPLY_THRESHOLD = 56;
const SWIPE_MAX_OFFSET = 84;

function formatReplySnippet(item: {
  type: MessageItem['type'];
  content: string;
  mediaName?: string | null;
  mediaQuality?: MediaQuality | null;
  deletedForAll?: boolean;
}): string {
  if (item.deletedForAll) return 'Message deleted';
  switch (item.type) {
    case 'image': {
      const label = item.mediaQuality === 'hd' ? 'HD Photo' : 'Photo';
      return item.content ? `${label} · ${item.content}` : label;
    }
    case 'video':
      return item.mediaName ? `Video · ${item.mediaName}` : 'Video';
    case 'voice':
      return 'Voice message';
    case 'file':
      return item.mediaName ? `Document · ${item.mediaName}` : 'Document';
    case 'sticker': {
      const st = STICKER_PACK.find((s) => s.id === item.content);
      return st ? `Sticker · ${st.label}` : 'Sticker';
    }
    default:
      return item.content || 'Message';
  }
}

function ReplyTypeIcon({ type, deletedForAll }: { type: MessageItem['type']; deletedForAll?: boolean }) {
  if (deletedForAll) return null;
  switch (type) {
    case 'image':
      return <ImageIcon className="w-3 h-3 shrink-0 opacity-80" />;
    case 'video':
      return <Video className="w-3 h-3 shrink-0 opacity-80" />;
    case 'voice':
      return <Mic className="w-3 h-3 shrink-0 opacity-80" />;
    case 'file':
      return <FileText className="w-3 h-3 shrink-0 opacity-80" />;
    case 'sticker':
      return <Sticker className="w-3 h-3 shrink-0 opacity-80" />;
    default:
      return null;
  }
}

function SwipeableMessageRow({
  disabled,
  isHighlighted,
  rowRef,
  onSwipeReply,
  children,
}: {
  disabled: boolean;
  isHighlighted: boolean;
  rowRef: (el: HTMLDivElement | null) => void;
  onSwipeReply: () => void;
  children: ReactNode;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [thresholdReached, setThresholdReached] = useState(false);

  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lock: 'none' | 'horizontal' | 'vertical';
    thresholdCrossed: boolean;
    source: 'touch' | 'mouse' | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lock: 'none',
    thresholdCrossed: false,
    source: null,
  });

  const justSwipedRef = useRef(false);
  const swipeResetTimerRef = useRef<number | null>(null);
  const mouseCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (swipeResetTimerRef.current) window.clearTimeout(swipeResetTimerRef.current);
      mouseCleanupRef.current?.();
    };
  }, []);

  const beginGesture = (x: number, y: number, source: 'touch' | 'mouse') => {
    if (disabled) return;
    gestureRef.current = {
      active: true,
      startX: x,
      startY: y,
      lock: 'none',
      thresholdCrossed: false,
      source,
    };
  };

  const updateGesture = (x: number, y: number) => {
    const g = gestureRef.current;
    if (!g.active || disabled) return;

    const dx = x - g.startX;
    const dy = y - g.startY;

    if (g.lock === 'none') {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx) * 0.85 || dx < 0) {
        g.lock = 'vertical';
        return;
      }
      g.lock = 'horizontal';
      setDragging(true);
      if (g.source === 'mouse') {
        window.getSelection()?.removeAllRanges();
      }
    }

    if (g.lock !== 'horizontal') return;

    const raw = Math.max(0, dx);
    const damped =
      raw <= SWIPE_REPLY_THRESHOLD ? raw : SWIPE_REPLY_THRESHOLD + (raw - SWIPE_REPLY_THRESHOLD) * 0.35;
    const clamped = Math.min(SWIPE_MAX_OFFSET, damped);

    if (raw >= SWIPE_REPLY_THRESHOLD && !g.thresholdCrossed) {
      g.thresholdCrossed = true;
      setThresholdReached(true);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
    } else if (raw < SWIPE_REPLY_THRESHOLD - 8 && g.thresholdCrossed) {
      g.thresholdCrossed = false;
      setThresholdReached(false);
    }

    setOffsetX(clamped);
  };

  const finishGesture = (cancelled = false) => {
    const g = gestureRef.current;
    if (!g.active) return;

    const wasHorizontal = g.lock === 'horizontal';
    const shouldReply = wasHorizontal && g.thresholdCrossed && !cancelled;

    gestureRef.current = {
      active: false,
      startX: 0,
      startY: 0,
      lock: 'none',
      thresholdCrossed: false,
      source: null,
    };

    setDragging(false);
    setOffsetX(0);
    setThresholdReached(false);

    if (wasHorizontal) {
      justSwipedRef.current = true;
      if (swipeResetTimerRef.current) window.clearTimeout(swipeResetTimerRef.current);
      swipeResetTimerRef.current = window.setTimeout(() => {
        justSwipedRef.current = false;
      }, 260);
    }

    if (shouldReply) {
      onSwipeReply();
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, audio, video, a')) return;

    mouseCleanupRef.current?.();
    beginGesture(e.clientX, e.clientY, 'mouse');

    const onMouseMove = (ev: MouseEvent) => {
      updateGesture(ev.clientX, ev.clientY);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      mouseCleanupRef.current = null;
    };
    const onMouseUp = () => {
      cleanup();
      finishGesture(false);
    };

    mouseCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const progress = Math.min(1, offsetX / SWIPE_REPLY_THRESHOLD);

  return (
    <div
      ref={rowRef}
      style={{ touchAction: 'pan-y' }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) return;
        const t = e.touches[0];
        beginGesture(t.clientX, t.clientY, 'touch');
      }}
      onTouchMove={(e) => {
        if (e.touches.length !== 1 || gestureRef.current.source !== 'touch') return;
        const t = e.touches[0];
        updateGesture(t.clientX, t.clientY);
      }}
      onTouchEnd={() => {
        if (gestureRef.current.source === 'touch') finishGesture(false);
      }}
      onTouchCancel={() => {
        if (gestureRef.current.source === 'touch') finishGesture(true);
      }}
      onMouseDown={handleMouseDown}
      onClickCapture={(e) => {
        if (justSwipedRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      className={`relative rounded-2xl transition-all duration-300 ${
        isHighlighted
          ? 'bg-violet-500/20 ring-2 ring-violet-400/80 shadow-[0_0_24px_-6px_rgba(139,92,246,0.6)] py-1 -mx-1.5 px-1.5'
          : ''
      }`}
    >
      {/* Floating Reply Indicator revealed when swiping right */}
      <div
        aria-hidden="true"
        style={{
          opacity: progress,
          transform: `translateY(-50%) scale(${thresholdReached ? 1.12 : 0.65 + progress * 0.35})`,
        }}
        className={`pointer-events-none absolute left-1.5 top-1/2 z-10 w-9 h-9 rounded-full border flex items-center justify-center transition-colors duration-150 ${
          thresholdReached
            ? 'bg-violet-600 border-violet-400 text-white shadow-[0_0_18px_rgba(124,58,237,0.65)]'
            : 'bg-[#171724] border-white/15 text-zinc-300'
        }`}
      >
        <Reply className="w-4 h-4" />
      </div>

      {/* Sliding Message Container */}
      <div
        style={{
          transform: offsetX > 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="will-change-transform"
      >
        {children}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase';

interface UseWebRTCOptions {
  roomId: string | null;
  role: 'host' | 'guest';
}

export function useWebRTC({ roomId, role }: UseWebRTCOptions) {
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('new');

  const sendSignal = useCallback((payload: unknown) => {
    console.log(`[WebRTC] Enviando sinal (${role}):`, payload);
    channelRef.current?.send({ type: 'broadcast', event: 'webrtc-signal', payload });
  }, [role]);

  const start = useCallback(async () => {
    if (!roomId) return;

    try {
      console.log(`[WebRTC] Iniciando mídia local (${role})...`);
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      setLocalStream(stream);

      console.log(`[WebRTC] Criando RTCPeerConnection (${role})...`);
      const peer = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      });
      peerRef.current = peer;

      stream.getTracks().forEach((t) => peer.addTrack(t, stream));

      peer.onicecandidate = (e) => {
        if (e.candidate) {
          sendSignal({ type: 'ice', candidate: e.candidate, from: role });
        }
      };

      peer.ontrack = (e) => {
        console.log(`[WebRTC] Stream remoto recebido (${role})!`);
        setRemoteStream(e.streams[0]);
      };

      peer.onconnectionstatechange = () => {
        console.log(`[WebRTC] Estado da conexão mudou para: ${peer.connectionState}`);
        setConnectionState(peer.connectionState);
      };

      console.log(`[WebRTC] Conectando ao canal Realtime: webrtc:${roomId}`);
      const channel = supabase.channel(`webrtc:${roomId}`, {
        config: { broadcast: { self: false } },
      });
      channelRef.current = channel;

      channel
        .on('broadcast', { event: 'webrtc-signal' }, async ({ payload }) => {
          console.log(`[WebRTC] Sinal recebido (${role}):`, payload);
          if (payload.from === role) return;

          try {
            if (payload.type === 'offer' && role === 'guest') {
              console.log(`[WebRTC] Guest recebeu offer. Criando answer...`);
              await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              const answer = await peer.createAnswer();
              await peer.setLocalDescription(answer);
              sendSignal({ type: 'answer', sdp: answer, from: role });
            } else if (payload.type === 'answer' && role === 'host') {
              console.log(`[WebRTC] Host recebeu answer.`);
              await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            } else if (payload.type === 'ice') {
              console.log(`[WebRTC] Adicionando ICE candidate...`);
              await peer.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch((err) => {
                console.warn('[WebRTC] Erro ao adicionar ICE candidate (normal se vier antes da offer):', err);
              });
            } else if (payload.type === 'ready' && role === 'host') {
              console.log(`[WebRTC] Guest está pronto! Criando offer...`);
              const offer = await peer.createOffer();
              await peer.setLocalDescription(offer);
              sendSignal({ type: 'offer', sdp: offer, from: role });
            }
          } catch (err) {
            console.error('[WebRTC] Erro processando sinal:', err);
          }
        })
        .subscribe(async (status) => {
          console.log(`[WebRTC] Canal Realtime status (${role}):`, status);
          if (status === 'SUBSCRIBED' && role === 'guest') {
            console.log(`[WebRTC] Guest assinou. Avisando Host (ready)...`);
            sendSignal({ type: 'ready', from: role });
          }
        });

    } catch (err) {
      console.error('[WebRTC] Falha ao iniciar:', err);
      throw err;
    }
  }, [roomId, role, sendSignal]);

  const stop = useCallback(() => {
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    if (channelRef.current) supabase.removeChannel(channelRef.current);
    channelRef.current = null;
    setConnectionState('closed');
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { start, stop, localStream, remoteStream, connectionState };
}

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
    channelRef.current?.send({ type: 'broadcast', event: 'webrtc-signal', payload });
  }, []);

  const start = useCallback(async () => {
    if (!roomId) return;

    // 1. Captura mídia local
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStreamRef.current = stream;
    setLocalStream(stream);

    // 2. Cria peer
    const peer = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    peerRef.current = peer;
    stream.getTracks().forEach((t) => peer.addTrack(t, stream));

    peer.onicecandidate = (e) => {
      if (e.candidate) sendSignal({ type: 'ice', candidate: e.candidate, from: role });
    };
    peer.ontrack = (e) => setRemoteStream(e.streams[0]);
    peer.onconnectionstatechange = () => setConnectionState(peer.connectionState);

    // 3. Canal Realtime
    const channel = supabase.channel(`webrtc:${roomId}`, {
      config: { broadcast: { self: false } },
    });
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'webrtc-signal' }, async ({ payload }) => {
        if (payload.from === role) return;

        if (payload.type === 'offer' && role === 'guest') {
          await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          sendSignal({ type: 'answer', sdp: answer, from: role });
        } else if (payload.type === 'answer' && role === 'host') {
          await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        } else if (payload.type === 'ice') {
          await peer.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else if (payload.type === 'ready' && role === 'host') {
          // O guest entrou — envia a oferta
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          sendSignal({ type: 'offer', sdp: offer, from: role });
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && role === 'guest') {
          // Avisa o host que o guest chegou
          sendSignal({ type: 'ready', from: role });
        }
      });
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
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { start, stop, localStream, remoteStream, connectionState };
}

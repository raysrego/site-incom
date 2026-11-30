import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, CameraOff, Copy, Loader2, Mic, MicOff, PhoneOff, ShieldCheck, UserRound, Video } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { useWebRTC } from '../hooks/useWebRTC';
import type { Appointment } from '../lib/database.types';

interface AppointmentRoom extends Appointment {
  // Adicionamos o email opcional para fazer a checagem do médico
  doctors: { name: string; specialty: string; email?: string | null } | null;
}

const TelemedicinePage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const [appointment, setAppointment] = useState<AppointmentRoom | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [started, setStarted] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  // A MÁGICA ACONTECE AQUI: 
  // Comparamos o e-mail do usuário logado com o e-mail do médico.
  // Se for igual, ele é o host. Se for diferente (paciente genérico), é guest.
  const isHost = 
    appointment?.doctors?.email && user?.email 
      ? appointment.doctors.email === user.email 
      : false;
      
  const role: 'host' | 'guest' = isHost ? 'host' : 'guest';

  const rtc = useWebRTC({ roomId: appointment?.meeting_room_id ?? null, role });

  useEffect(() => {
    if (!authLoading && !user) navigate('/acesso', { replace: true });
  }, [authLoading, navigate, user]);

  useEffect(() => {
    if (!id || !user) return;
    
    // Chama a RPC para buscar os dados sem bloquear no RLS
    supabase
      .rpc('get_telemedicine_appointment', { p_appointment_id: id })
      .maybeSingle()
      .then(({ data, error: queryError }) => {
        if (queryError || !data) {
          console.error('telemedicine appointment load failed', queryError);
          setError('Não foi possível abrir esta consulta. Verifique se o link está correto.');
          return;
        }
        
        // Adapta o retorno da RPC
        const adaptedData: AppointmentRoom = {
          id: data.id,
          patient_name: data.patient_name,
          patient_phone: data.patient_phone,
          patient_insurance: data.patient_insurance,
          appointment_date: data.appointment_date,
          start_time: data.start_time,
          end_time: data.end_time,
          appointment_type: data.appointment_type,
          meeting_room_id: data.meeting_room_id,
          doctor_id: data.doctor_id,
          doctors: data.doctor_name ? {
            name: data.doctor_name,
            specialty: data.doctor_specialty,
            email: data.doctor_email // Puxando o e-mail da RPC
          } : null,
          status: 'confirmed', 
          created_at: '',
          patient_birth_date: '',
          patient_email: '',
          patient_notes: null,
        } as AppointmentRoom;
        
        setAppointment(adaptedData);
      });
  }, [id, user]);

  // Anexa as mídias locais e remotas aos elementos de vídeo
  useEffect(() => {
    if (localVideoRef.current && rtc.localStream) {
      localVideoRef.current.srcObject = rtc.localStream;
    }
  }, [rtc.localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && rtc.remoteStream) {
      remoteVideoRef.current.srcObject = rtc.remoteStream;
    }
  }, [rtc.remoteStream]);

  const handleStart = async () => {
    if (isStarting || started) return;
    setIsStarting(true);
    try {
      await rtc.start();
      setCameraOn(true);
      setMicOn(true);
      setStarted(true);
    } catch (e) {
      console.error('start rtc failed', e);
      setError('A câmera e o microfone precisam ser liberados no navegador para iniciar a consulta.');
    } finally {
      setIsStarting(false);
    }
  };

  const toggleCamera = () => {
    const videoTrack = rtc.localStream?.getVideoTracks()[0];
    if (!videoTrack) return;
    videoTrack.enabled = !videoTrack.enabled;
    setCameraOn(videoTrack.enabled);
  };

  const toggleMic = () => {
    const audioTrack = rtc.localStream?.getAudioTracks()[0];
    if (!audioTrack) return;
    audioTrack.enabled = !audioTrack.enabled;
    setMicOn(audioTrack.enabled);
  };

  const copyRoom = async () => {
    if (!appointment?.meeting_room_id) return;
    await navigator.clipboard.writeText(appointment.meeting_room_id);
    setIsCopied(true);
    window.setTimeout(() => setIsCopied(false), 1800);
  };

  const handleLeave = () => {
    rtc.stop();
    // Se for médico, volta pro admin. Se for paciente, volta pra home.
    navigate(isHost ? '/admin' : '/');
  };

  if (authLoading || !appointment) {
    return <div className="min-h-screen bg-[#061724] flex items-center justify-center text-white/60">Abrindo sala segura...</div>;
  }

  return (
    <main className="min-h-screen bg-[#061724] text-white p-4 sm:p-6">
      <div className="max-w-7xl mx-auto">
        <header className="flex items-center justify-between gap-4 mb-8">
          <Link to={isHost ? "/admin" : "/"} className="inline-flex items-center gap-2 text-white/65 hover:text-white text-sm">
            <ArrowLeft size={17} /> Voltar
          </Link>
          <div className="inline-flex items-center gap-2 text-xs text-white/60">
            <ShieldCheck size={16} className="text-[#66c4a6]" /> Sala protegida da Incom
          </div>
        </header>

        <div className="flex flex-col lg:flex-row justify-between gap-5 mb-7">
          <div>
            <p className="text-sm uppercase tracking-[0.16em] text-[#66c4a6]">Teleconsulta</p>
            <h1 className="text-3xl font-semibold mt-2">{appointment.patient_name}</h1>
            <p className="text-white/55 mt-2">
              {appointment.doctors?.name} · {appointment.doctors?.specialty}
            </p>
            <p className="text-xs text-white/40 mt-1">
              Conexão: {rtc.connectionState} · Você é: {role === 'host' ? 'Médico (Host)' : 'Paciente (Guest)'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
              <span className="text-white/45">Código da sala</span>
              <span className="ml-3 font-mono text-[#a9e2d0]">
                {appointment.meeting_room_id?.slice(0, 10) ?? 'gerando'}
              </span>
            </div>
            <button onClick={copyRoom} className="p-3 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10" title="Copiar código">
              <Copy size={17} />
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-[1fr_320px] gap-5">
          <section className="relative aspect-video rounded-2xl overflow-hidden bg-[#102b3d] border border-white/10">
            {/* Vídeo remoto */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`h-full w-full object-cover ${rtc.remoteStream ? 'block' : 'hidden'}`}
            />

            {/* Placeholder */}
            {!rtc.remoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <div className="h-20 w-20 rounded-full bg-white/10 flex items-center justify-center">
                  <UserRound size={30} className="text-white/55" />
                </div>
                <p className="mt-5 font-semibold">Aguardando o outro participante</p>
                <p className="mt-2 text-sm text-white/45">
                  {started ? 'Conectando à sala...' : 'Inicie a consulta para conectar.'}
                </p>
              </div>
            )}

            {/* PiP do vídeo local */}
            <div className="absolute bottom-4 right-4 w-40 sm:w-52 aspect-video rounded-xl overflow-hidden bg-black border border-white/20 shadow-lg">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-cover ${cameraOn ? 'block' : 'hidden'}`}
              />
              {!cameraOn && (
                <div className="absolute inset-0 flex items-center justify-center text-white/40">
                  <CameraOff size={22} />
                </div>
              )}
            </div>

            <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-black/30 px-3 py-1.5 text-xs text-white/75 backdrop-blur-sm">
              <span className={`h-2 w-2 rounded-full ${cameraOn ? 'bg-emerald-400' : 'bg-white/30'}`} /> Você
            </div>
          </section>

          <aside className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/45">Resumo do atendimento</p>
            <div className="mt-5 space-y-4 text-sm">
              <div>
                <p className="text-white/45">Data e horário</p>
                <p className="mt-1 font-semibold">
                  {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' }).format(new Date(`${appointment.appointment_date}T12:00:00`))}
                </p>
                <p className="mt-1 text-[#a9e2d0]">
                  {appointment.start_time.slice(0, 5)} – {appointment.end_time.slice(0, 5)}
                </p>
              </div>
              <div>
                <p className="text-white/45">Telefone</p>
                <p className="mt-1">{appointment.patient_phone}</p>
              </div>
              <div>
                <p className="text-white/45">Convênio</p>
                <p className="mt-1">{appointment.patient_insurance}</p>
              </div>
            </div>
            <div className="mt-8 pt-5 border-t border-white/10">
              <p className="text-xs leading-5 text-white/45">
                Conexão P2P WebRTC via Supabase Realtime. Em produção, considere usar um TURN server
                (ex.: coturn) para redes restritivas.
              </p>
            </div>
          </aside>
        </div>

        {error && (
          <div className="mt-5 rounded-xl bg-red-500/10 border border-red-400/20 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}

        {isCopied && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-white text-[#102b3d] px-4 py-2 text-sm shadow-xl">
            Código copiado
          </div>
        )}

        <div className="mt-8 flex justify-center gap-3">
          {!started ? (
            <button
              onClick={handleStart}
              disabled={isStarting}
              className="h-12 px-6 rounded-full bg-[#087b63] hover:bg-[#096b57] flex items-center gap-2 font-semibold text-sm disabled:opacity-70 transition-colors"
            >
              {isStarting ? <Loader2 size={18} className="animate-spin" /> : <Video size={18} />}
              {isStarting ? 'Conectando...' : 'Iniciar consulta'}
            </button>
          ) : (
            <>
              <button
                onClick={toggleMic}
                className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                  micOn ? 'bg-white/10 hover:bg-white/15' : 'bg-red-500 text-white'
                }`}
                title={micOn ? 'Desligar microfone' : 'Ligar microfone'}
              >
                {micOn ? <Mic size={19} /> : <MicOff size={19} />}
              </button>
              <button
                onClick={toggleCamera}
                className={`h-12 w-12 rounded-full flex items-center justify-center transition-colors ${
                  cameraOn ? 'bg-[#087b63] hover:bg-[#096b57]' : 'bg-white/10 hover:bg-white/15'
                }`}
                title={cameraOn ? 'Desligar câmera' : 'Ligar câmera'}
              >
                {cameraOn ? <Camera size={19} /> : <CameraOff size={19} />}
              </button>
              <button
                onClick={handleLeave}
                className="h-12 px-5 rounded-full bg-red-500 hover:bg-red-600 flex items-center gap-2 font-semibold text-sm transition-colors"
              >
                <PhoneOff size={18} /> Encerrar
              </button>
            </>
          )}
        </div>
      </div>
    </main>
  );
};

export default TelemedicinePage;

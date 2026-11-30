import { useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Video, ShieldCheck, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

const TelemedicineAuthPage = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  
  // O 'email' e o 'token' (que na verdade é o hashed_token) vêm da Edge Function
  const email = searchParams.get('email');
  const tokenHash = searchParams.get('token');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    if (!email || !tokenHash) {
      setError('Link inválido ou incompleto. Solicite um novo link à clínica.');
      return;
    }

    setLoading(true);
    setError(null);

    // Valida o token_hash no Supabase. 
    // O type 'email' é o padrão atual para login via link mágico no verifyOtp.
    const { error: authError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'email',
    });

    if (authError) {
      console.error('Auth error:', authError);
      // Se o erro for de token expirado ou inválido, avisamos o paciente
      if (authError.message.includes('expired') || authError.message.includes('invalid')) {
        setError('Este link já expirou ou foi utilizado. Peça à clínica para gerar um novo link.');
      } else {
        setError('Não foi possível autenticar. Tente novamente em instantes.');
      }
      setLoading(false);
      return;
    }

    // Se autenticou com sucesso, o AuthContext vai detectar a sessão.
    // Redirecionamos para a sala de vídeo.
    navigate(`/telemedicine/${id}`, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#061724] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl p-8 sm:p-12 max-w-md w-full text-center shadow-2xl">
        <div className="h-20 w-20 bg-[#e9f4f0] text-[#087b63] rounded-full flex items-center justify-center mx-auto mb-6">
          <Video size={36} />
        </div>
        
        <h1 className="text-2xl font-semibold text-[#102b3d] mb-3">Sala de Espera</h1>
        <p className="text-slate-500 mb-8 leading-relaxed">
          Você está a um passo da sua teleconsulta com a equipe Incom. 
          Clique no botão abaixo para entrar na sala de forma segura.
        </p>

        {error && (
          <div className="mb-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 border border-red-100 text-left">
            {error}
          </div>
        )}

        <button
          onClick={handleJoin}
          disabled={loading || !email || !tokenHash}
          className="w-full btn btn-primary py-4 rounded-xl text-lg flex items-center justify-center gap-2 disabled:opacity-70"
        >
          {loading ? <Loader2 className="animate-spin" size={22} /> : 'Entrar na Teleconsulta'}
        </button>

        <div className="mt-8 flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck size={16} className="text-[#087b63]" /> Ambiente seguro e criptografado
        </div>
      </div>
    </div>
  );
};

export default TelemedicineAuthPage;

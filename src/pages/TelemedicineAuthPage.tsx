import { useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { Video, ShieldCheck, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

const TelemedicineAuthPage = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  
  const email = searchParams.get('email');
  const token = searchParams.get('token');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    if (!email || !token) {
      setError('Link inválido. Verifique se copiou a URL completa.');
      return;
    }

    setLoading(true);
    setError(null);

    // Valida o token no Supabase. Isso vai disparar o onAuthStateChange no seu AuthContext.
    const { error: authError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'magiclink',
    });

    if (authError) {
      console.error('Auth error:', authError);
      setError('Este link expirou ou já foi utilizado. Solicite um novo link à clínica.');
      setLoading(false);
      return;
    }

    // Se autenticou com sucesso, redireciona para a sala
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
          Clique no botão abaixo para entrar na sala seguro.
        </p>

        {error && (
          <div className="mb-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 border border-red-100">
            {error}
          </div>
        )}

        <button
          onClick={handleJoin}
          disabled={loading || !email || !token}
          className="w-full btn btn-primary py-4 rounded-xl text-lg flex items-center justify-center gap-2"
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

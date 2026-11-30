import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

Deno.serve(async (req) => {
  // Preflight CORS
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  try {
    const { appointmentId } = await req.json();
    if (!appointmentId) {
      return new Response(JSON.stringify({ error: 'Missing appointmentId' }), { status: 400, headers: corsHeaders });
    }

    // 1. Busca o agendamento
    const { data: appt, error } = await supabaseAdmin
      .from('appointments')
      .select('id, appointment_type, patient_email, patient_name, meeting_room_id, appointment_date, start_time, doctors(name, specialty)')
      .eq('id', appointmentId)
      .maybeSingle();

    if (error || !appt) {
      return new Response(JSON.stringify({ error: 'Appointment not found' }), { status: 404, headers: corsHeaders });
    }
    if (appt.appointment_type !== 'online') {
      return new Response(JSON.stringify({ error: 'Not an online appointment' }), { status: 400, headers: corsHeaders });
    }

    // 2. Gera meeting_room_id se não existir
    let roomId = appt.meeting_room_id;
    if (!roomId) {
      roomId = crypto.randomUUID();
      const { error: updErr } = await supabaseAdmin
        .from('appointments')
        .update({ meeting_room_id: roomId })
        .eq('id', appointmentId);
      if (updErr) {
        return new Response(JSON.stringify({ error: 'Failed to save room id' }), { status: 500, headers: corsHeaders });
      }
    }

    // 3. Define o e-mail (real ou genérico para WhatsApp)
    const targetEmail = appt.patient_email || `paciente-${roomId}@incom-telemedicina.com.br`;

    // 4. CRUCIAL: Garante que o usuário existe no Auth para o link ser do tipo 'magiclink'
    // Se não existir, cria silenciosamente com a senha aleatória e e-mail confirmado.
    const { error: createUserError } = await supabaseAdmin.auth.admin.createUser({
      email: targetEmail,
      email_confirm: true,
    });

    // Ignora o erro se o usuário já existir (código 'email_exists' ou mensagem contendo 'already registered')
    if (createUserError && createUserError.message !== 'User already registered' && !createUserError.message.includes('already registered')) {
      console.warn('Aviso ao tentar criar usuário genérico:', createUserError.message);
    }

    // 5. Gera o Magic Link (agora sim será um link de LOGIN)
    const appUrl = Deno.env.get('APP_URL') ?? 'https://site-incom.vercel.app';
    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail,
      options: { redirectTo: `${appUrl}/telemedicine/${appointmentId}` },
    });

    if (linkErr || !linkData) {
      console.error('generateLink failed', linkErr);
      return new Response(JSON.stringify({ error: 'Failed to generate link' }), { status: 500, headers: corsHeaders });
    }

    const magicLink = linkData.properties.action_link;

    // 6. Tenta enviar e-mail (apenas se o paciente tiver e-mail real e a chave Resend existir)
    let emailOk = false;
    if (appt.patient_email) {
      try {
        const resendKey = Deno.env.get('RESEND_API_KEY');
        if (resendKey) {
          const emailRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'Incom <contato@incom-slz.com.br>',
              to: appt.patient_email,
              subject: 'Sua teleconsulta na Incom — link de acesso',
              html: `
                <p>Olá, ${appt.patient_name.split(' ')[0]}.</p>
                <p>Sua teleconsulta com <strong>${appt.doctors?.name}</strong> está marcada para <strong>${appt.appointment_date} às ${appt.start_time.slice(0, 5)}</strong>.</p>
                <p><a href="${magicLink}" style="background:#087b63;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;">Entrar na sala</a></p>
              `,
            }),
          });
          if (emailRes.ok) emailOk = true;
          else console.error('email send failed', await emailRes.text());
        }
      } catch (e) {
        console.error('email send exception', e);
      }
    }

    // 7. Retorna o sucesso com o link e a flag indicando se o paciente tem e-mail real
    return new Response(
      JSON.stringify({ ok: true, roomId, magicLink, emailOk, hasEmail: !!appt.patient_email }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('send-telemedicine-link unhandled error', error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

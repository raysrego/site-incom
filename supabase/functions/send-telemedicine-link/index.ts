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
  // Preflight — deve vir antes de qualquer outra coisa
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  try {
    const { appointmentId } = await req.json();
    if (!appointmentId) {
      return new Response('Missing appointmentId', {
        status: 400,
        headers: corsHeaders,
      });
    }

    // 1. Busca o agendamento
    const { data: appt, error } = await supabaseAdmin
      .from('appointments')
      .select(
        'id, appointment_type, patient_email, patient_name, meeting_room_id, appointment_date, start_time, doctor_id, doctors(name, specialty)',
      )
      .eq('id', appointmentId)
      .maybeSingle();

    if (error || !appt) {
      return new Response('Appointment not found', {
        status: 404,
        headers: corsHeaders,
      });
    }
    if (appt.appointment_type !== 'online') {
      return new Response('Not an online appointment', {
        status: 400,
        headers: corsHeaders,
      });
    }
    if (!appt.patient_email) {
      return new Response('Missing patient email', {
        status: 400,
        headers: corsHeaders,
      });
    }

    // 2. Gera meeting_room_id se ainda não existir
    let roomId = appt.meeting_room_id;
    if (!roomId) {
      roomId = crypto.randomUUID();
      const { error: updErr } = await supabaseAdmin
        .from('appointments')
        .update({ meeting_room_id: roomId })
        .eq('id', appointmentId);
      if (updErr) {
        return new Response('Failed to save room id', {
          status: 500,
          headers: corsHeaders,
        });
      }
    }

    // 3. Gera magic link (cria usuário se não existir)
    const appUrl = Deno.env.get('APP_URL') ?? 'https://site-incom.vercel.app';
    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: appt.patient_email,
      options: {
        redirectTo: `${appUrl}/telemedicine/${appointmentId}`,
      },
    });

    if (linkErr || !linkData) {
      console.error('generateLink failed', linkErr);
      return new Response('Failed to generate link', {
        status: 500,
        headers: corsHeaders,
      });
    }

    const magicLink = linkData.properties.action_link;

    // 4. Envia e-mail (falha não bloqueia o retorno do link)
    let emailOk = true;
    try {
      const resendKey = Deno.env.get('RESEND_API_KEY');
      if (!resendKey) {
        console.warn('RESEND_API_KEY ausente — e-mail não enviado');
        emailOk = false;
      } else {
        const emailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: 'Incom <contato@incom-slz.com.br>',
            to: appt.patient_email,
            subject: 'Sua teleconsulta na Incom — link de acesso',
            html: `
              <p>Olá, ${appt.patient_name.split(' ')[0]}.</p>
              <p>Sua teleconsulta com <strong>${appt.doctors?.name}</strong>
                 (${appt.doctors?.specialty}) está marcada para
                 <strong>${appt.appointment_date} às ${appt.start_time.slice(0, 5)}</strong>.</p>
              <p>
                <a href="${magicLink}"
                   style="background:#087b63;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;">
                  Entrar na sala de teleconsulta
                </a>
              </p>
              <p>O link é pessoal e expira em 1 hora. Se precisar de um novo, entre em contato com a clínica.</p>
            `,
          }),
        });
        if (!emailRes.ok) {
          emailOk = false;
          console.error('email send failed', await emailRes.text());
        }
      }
    } catch (e) {
      emailOk = false;
      console.error('email send exception', e);
    }

    // 5. Retorna o link para a recepção copiar se necessário
    return new Response(
      JSON.stringify({ ok: true, roomId, magicLink, emailOk }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    console.error('send-telemedicine-link unhandled error', error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
